'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public', 'style.css'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');

function startServer(port, dataDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, CHINCHON_ACCOUNTS_FILE: path.join(dataDir, 'accounts.json'), MAIL_TRANSPORT: 'console', NODE_ENV: 'test' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const onData = (b) => {
      out += b.toString();
      if (out.includes('listening') || out.includes('http://')) {
        child.stdout.off('data', onData);
        resolve(child);
      }
    };
    child.stdout.on('data', onData);
    child.on('error', reject);
    setTimeout(() => resolve(child), 1200);
  });
}

function reqJson(port, method, reqPath, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
      },
    }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || '{}') }); }
        catch { resolve({ status: res.statusCode, body: buf }); }
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('welcome input hints @user or email in EN and accent-free ES', () => {
  assert.match(HTML, /id="lobby-name"[^>]*placeholder="@user or email"/);
  assert.match(APP, /yourName:\s*'@user or email'/);
  assert.match(APP, /yourName:\s*'@usuario o correo'/);
  assert.match(APP, /authEmailExists:\s*'That email already exists — please sign in\.'/);
  assert.match(APP, /authUserExists:\s*'User exists — please select another one\.'/);
  assert.match(APP, /authEmailExists:\s*'Ese correo ya existe — por favor inicia sesion\.'/);
  assert.match(APP, /authUserExists:\s*'Ese usuario ya existe — por favor elige otro\.'/);
});

test('10-second logo-drawing matchmaking transition (5s x 2) is wired for Guest Play and Quick Play', () => {
  assert.match(HTML, /id="guest-transition" class="guest-transition hidden"/);
  assert.match(HTML, /id="guest-transition-logo" class="guest-transition-svg"/);
  assert.match(CSS, /@keyframes chinchonLogoDraw/);
  assert.match(CSS, /animation:\s*chinchonLogoDraw 5s ease-in-out[^;]*2 forwards;/);
  assert.match(CSS, /animation:\s*chinchonTransitionBar 10s linear 1 forwards;/);
  assert.match(APP, /const MATCHMAKING_MIN_MS = 5000;/);
  assert.match(APP, /const MATCHMAKING_MAX_MS = 10000;/);
  assert.match(APP, /function formatGuestAtName\(/);
  assert.match(APP, /if \(raw\.startsWith\('@'\)\) \{\s*startGuestDirectTable\(raw\);/);
  assert.match(APP, /multiplayerOnly:\s*true/);
});

test('HTTP: /api/auth/signup-check validates new vs existing emails and @handles', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-signup-check-'));
  const port = 4390 + Math.floor(Math.random() * 400);
  // Seed one existing account directly in accounts.json before starting server
  const accountsFile = path.join(tmp, 'accounts.json');
  fs.writeFileSync(accountsFile, JSON.stringify({
    version: 1,
    accounts: {
      'acc-1': { id: 'acc-1', email: 'taken@example.com', name: 'Carlos', handle: 'carlos', xp: 0, createdAt: Date.now() },
    },
    sessions: {},
  }));
  const child = await startServer(port, tmp);
  try {
    const newEmail = await reqJson(port, 'POST', '/api/auth/signup-check', { input: 'fresh@example.com' });
    assert.strictEqual(newEmail.status, 200);
    assert.strictEqual(newEmail.body.ok, true);
    assert.strictEqual(newEmail.body.kind, 'email');
    assert.strictEqual(newEmail.body.email, 'fresh@example.com');

    const dupEmail = await reqJson(port, 'POST', '/api/auth/signup-check', { input: 'taken@example.com' });
    assert.strictEqual(dupEmail.status, 409);
    assert.strictEqual(dupEmail.body.ok, false);
    assert.strictEqual(dupEmail.body.error, 'email-exists');

    const dupUser = await reqJson(port, 'POST', '/api/auth/signup-check', { input: '@carlos' });
    assert.strictEqual(dupUser.status, 409);
    assert.strictEqual(dupUser.body.ok, false);
    assert.strictEqual(dupUser.body.error, 'user-exists');

    const freshUser = await reqJson(port, 'POST', '/api/auth/signup-check', { input: '@marisol' });
    assert.strictEqual(freshUser.status, 200);
    assert.strictEqual(freshUser.body.ok, true);
    assert.strictEqual(freshUser.body.kind, 'handle');
    assert.strictEqual(freshUser.body.name, 'marisol');
  } finally {
    child.kill('SIGTERM');
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('HTTP: /api/lobby/quick-play with multiplayerOnly waits when empty, matches when a room is open', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-mp-wait-'));
  const port = 4800 + Math.floor(Math.random() * 400);
  const child = await startServer(port, tmp);
  try {
    const enter1 = await reqJson(port, 'POST', '/api/lobby/enter', { name: 'GuestAlpha' });
    assert.strictEqual(enter1.status, 200);
    const token1 = enter1.body.token;

    // No human table waiting -> multiplayerOnly returns waiting: true without bot fallback
    const waitRes = await reqJson(port, 'POST', '/api/lobby/quick-play', { token: token1, name: 'Alpha', multiplayerOnly: true });
    assert.strictEqual(waitRes.status, 200);
    assert.strictEqual(waitRes.body.ok, true);
    assert.strictEqual(waitRes.body.waiting, true);
    assert.strictEqual(waitRes.body.code, undefined);

    // Host opens a multiplayer room
    const enter2 = await reqJson(port, 'POST', '/api/lobby/enter', { name: 'HostBeta' });
    const hostRoom = await reqJson(port, 'POST', '/api/room/new', { mode: 'multi', name: 'Beta', lobbyToken: enter2.body.token });
    assert.strictEqual(hostRoom.status, 200);

    // Now multiplayerOnly seats player 1 into that multiplayer room!
    const matchRes = await reqJson(port, 'POST', '/api/lobby/quick-play', { token: token1, name: 'Alpha', multiplayerOnly: true });
    assert.strictEqual(matchRes.status, 200);
    assert.strictEqual(matchRes.body.ok, true);
    assert.strictEqual(matchRes.body.multiplayer, true);
    assert.strictEqual(matchRes.body.code, hostRoom.body.code);
  } finally {
    child.kill('SIGTERM');
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
