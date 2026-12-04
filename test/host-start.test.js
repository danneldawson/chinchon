'use strict';

// Bug (Oct 4, 2026): in a room the player CREATES, the host's "Start game"
// button did nothing: its click handler was only wired in the join flow
// (btn-join), so the match only began when the 60s countdown ran out.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

function body(startMarker) {
  const i = app.indexOf(startMarker);
  assert.ok(i !== -1, `missing ${startMarker}`);
  // Up to the next top-level declaration.
  const rest = app.slice(i + startMarker.length);
  const j = rest.search(/\n(?:async function |function |\$\(')/);
  return rest.slice(0, j === -1 ? undefined : j);
}

test('the host Start game button exists in the waiting view', () => {
  assert.match(html, /id="btn-host-start"/);
});

test('one wireHostStart() helper owns the Start game click handler', () => {
  const fn = body('function wireHostStart()');
  assert.match(fn, /\$\('btn-host-start'\)/);
  assert.match(fn, /\.onclick\s*=/);
  assert.match(fn, /\/api\/room\/start/);
  assert.match(fn, /disabled = false/, 're-enables a button left disabled by a previous room');
  // Nobody else assigns the handler (no duplicate copies drifting apart).
  const assigns = app.match(/btn-host-start'\)[\s\S]{0,40}?\.onclick\s*=|startBtn\.onclick\s*=/g) || [];
  assert.strictEqual(assigns.length, 1);
});

test('createRoom (host path) AND the join flow both wire the Start button', () => {
  assert.match(body('async function createRoom('), /wireHostStart\(\)/, 'createRoom must wire Start game');
  // The Join room button and the room link (Oct 18) share joinByCode().
  assert.match(body("$('btn-join').onclick = () => {"), /joinByCode\(code\)/, 'Join room must go through joinByCode');
  assert.match(body('async function joinByCode('), /wireHostStart\(\)/, 'join flow must wire Start game');
});

// R48 (Dec 4, 2026): Start needs two humans. The client shows Start to a lone
// host only in a tutorial (learning) room, keyed on res.learning, and the server
// agrees: a lone multi host gets a 400 and no bots.
test('pre-start /api/state carries what the host Start rule needs (R48)', async () => {
  const http = require('http');
  const { createServer } = require('../server');
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, p, b) => new Promise((resolve, reject) => {
    const d = b ? JSON.stringify(b) : null; const u = new URL(base + p);
    const req = http.request({ method, hostname: u.hostname, port: u.port, path: u.pathname + u.search, headers: d ? { 'Content-Type': 'application/json' } : {} }, (res) => {
      let buf = ''; res.on('data', (c) => (buf += c)); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(buf) }));
    });
    req.on('error', reject); if (d) req.write(d); req.end();
  });
  const showStart = (v) => v.isHost && (v.lobby.filter((p) => !p.isBot).length >= 2 || (!!v.learning && v.lobby.filter((p) => !p.isBot).length >= 1));
  try {
    const r = (await call('POST', '/api/room/new', { mode: 'multi', name: 'Host', visibility: 'public', bots: 0 })).json;
    const v = (await call('GET', `/api/state?code=${r.code}&seat=${r.seatId}`)).json;
    assert.strictEqual(v.started, false);
    assert.strictEqual(v.isHost, true);
    assert.strictEqual(v.visibility, 'private');
    assert.strictEqual(v.learning, false);
    assert.strictEqual(showStart(v), false, 'a lone host sees no Start button');
    const lone = await call('POST', '/api/room/start', { code: r.code, seat: r.seatId });
    assert.strictEqual(lone.status, 400, 'a lone host cannot start');
    const still = (await call('GET', `/api/state?code=${r.code}&seat=${r.seatId}`)).json;
    assert.strictEqual(still.started, false);
    assert.ok(still.lobby.every((p) => !p.isBot), 'no bots were added');
    await call('POST', '/api/room/join', { code: r.code, name: 'Guest' });
    const v2 = (await call('GET', `/api/state?code=${r.code}&seat=${r.seatId}`)).json;
    assert.strictEqual(showStart(v2), true, 'two humans: Start shows');
    assert.strictEqual((await call('POST', '/api/room/start', { code: r.code, seat: r.seatId })).status, 200);
  } finally { await new Promise((r) => server.close(r)); }
});

// Bug found while verifying the Start fix (Oct 4, 2026): leave a match with
// "Leave match", start another game in the same tab, and the first poll of the
// new game saw the OLD room's session token, treated it as a takeover and
// showed the "displaced" screen (state.code = null) as the match began.
test('a session token from a previous seat never displaces you from the next game', () => {
  const pollFn = body('async function poll()');
  const guard = pollFn.indexOf('state.sessionSeat !== state.seatId');
  const compare = pollFn.indexOf('res.sessionToken !== state.sessionToken');
  assert.ok(guard !== -1 && compare !== -1 && guard < compare, 'poll() must drop a token that belongs to another seat before comparing');
  // Every place that takes a new seat resets the token.
  const seatAssigns = app.match(/state\.seatId = res\.seatId;\n\s*state\.sessionToken = null;/g) || [];
  assert.strictEqual(seatAssigns.length, (app.match(/state\.seatId = res\.seatId;/g) || []).length);
  // Leaving a match forgets the token too.
  assert.match(body("$('btn-leave-match').onclick = async () => {"), /state\.sessionToken = null/);
});
