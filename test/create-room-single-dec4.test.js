'use strict';
// R48 (Dec 4, 2026, Dannel): one "Create room" button replaces public/private.
// A Create room room is humans only, joined by code or link, always private
// visibility, with the R40 60s countdown. A lone host cannot start it (Play solo
// is the only bot path). Dec 13, 2026: the old tutorial (learning) room is gone.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { createServer, rooms } = require('../server');

const PUB = path.join(__dirname, '..', 'public');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');

let server; let base;
function api(method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const u = new URL(base + p);
    const req = http.request({ method, hostname: u.hostname, port: u.port, path: u.pathname + u.search, headers: data ? { 'Content-Type': 'application/json' } : {} }, (res) => {
      let buf = ''; res.on('data', (c) => (buf += c));
      res.on('end', () => { let json = null; try { json = JSON.parse(buf); } catch { /* ignore */ } resolve({ status: res.statusCode, json }); });
    });
    req.on('error', reject); if (data) req.write(data); req.end();
  });
}
test.before(async () => { server = createServer(); await new Promise((r) => server.listen(0, r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(async () => { await new Promise((r) => server.close(r)); });

function table(lang) {
  const start = APP.indexOf(`  ${lang}: {`);
  const body = APP.slice(start, APP.indexOf('\n  },', start));
  return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
}

test('the Create pane has exactly one Create room button and no public/private choice', () => {
  const pane = HTML.slice(HTML.indexOf('id="create-pane"'), HTML.indexOf('id="solo-pane"'));
  assert.strictEqual((pane.match(/<button[^>]*class="primary"/g) || []).length, 1);
  assert.ok(pane.includes('id="btn-create-room"'));
  assert.ok(pane.includes('data-i18n="createRoom"'));
  assert.doesNotMatch(HTML, /btn-create-public|btn-create-private|private-dialogue|pd-bots-count/);
  assert.doesNotMatch(APP, /createPublic|createPrivate|btn-create-public|btn-create-private/);
  assert.strictEqual(table('en').get('createRoom'), 'Create room');
  assert.strictEqual(table('es').get('createRoom'), 'Crear sala');
});

test('a room is always private, whatever visibility the client sends', async () => {
  for (const visibility of ['public', 'private', undefined, 'whatever']) {
    const r = await api('POST', '/api/room/new', { mode: 'multi', name: 'Hosty', visibility });
    assert.strictEqual(r.json.visibility, 'private');
    assert.strictEqual(rooms.get(r.json.code).visibility, 'private');
    assert.ok(r.json.pending, 'the 60s countdown (R40) is running');
    assert.ok(r.json.pending.secondsLeft <= 60 && r.json.pending.secondsLeft >= 58);
  }
});

test('a lone host cannot start a Create room game: 400, no bots, still waiting', async () => {
  const r = (await api('POST', '/api/room/new', { mode: 'multi', name: 'Lonely' })).json;
  const start = await api('POST', '/api/room/start', { code: r.code, seat: r.seatId });
  assert.strictEqual(start.status, 400);
  assert.match(start.json.error, /2 or more players/);
  const room = rooms.get(r.code);
  assert.strictEqual(room.started, false);
  assert.strictEqual(room.players.length, 1);
  assert.ok(room.players.every((p) => !p.isBot));
});

test('two humans can start, and still get no bots', async () => {
  const r = (await api('POST', '/api/room/new', { mode: 'multi', name: 'Anita' })).json;
  await api('POST', '/api/room/join', { code: r.code, name: 'Berto' });
  const start = await api('POST', '/api/room/start', { code: r.code, seat: r.seatId });
  assert.strictEqual(start.status, 200);
  const room = rooms.get(r.code);
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.players.length, 2);
  assert.ok(room.players.every((p) => !p.isBot));
});

test('countdown running out with a lone host adds one bot and starts (R65)', async () => {
  const r = (await api('POST', '/api/room/new', { mode: 'multi', name: 'Waiter', countdownMs: 30 })).json;
  await new Promise((res) => setTimeout(res, 80));
  const st = await api('GET', `/api/state?code=${r.code}&seat=${r.seatId}`);
  assert.strictEqual(st.status, 200);
  assert.ok(!st.json.gone, 'no return-to-lobby gone flag');
  assert.strictEqual(st.json.started, true);
  const room = rooms.get(r.code);
  assert.ok(room, 'the room stays open');
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.players.filter((p) => p.isBot).length, 1);
  assert.strictEqual(room.players.find((p) => p.isBot).name, 'Wanape.Bot');
});

test('Play solo: one human and one family bot (Dec 14, 2026), started at once', async () => {
  const r = (await api('POST', '/api/room/new', { mode: 'solo', name: 'Soloist' })).json;
  const room = rooms.get(r.code);
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.players.filter((p) => p.isBot).length, 1);
});

test('a learning/tutorial flag no longer makes a practice room: a lone host cannot start', async () => {
  const r = (await api('POST', '/api/room/new', { mode: 'multi', name: 'Learner', learning: true, tutorial: true })).json;
  const start = await api('POST', '/api/room/start', { code: r.code, seat: r.seatId });
  assert.strictEqual(start.status, 400, 'R48: a lone host needs a second human');
  assert.strictEqual(rooms.get(r.code).players.filter((p) => p.isBot).length, 0, 'no bots added');
  assert.strictEqual(rooms.get(r.code).tutorial, undefined, 'no tutorial room');
});

test('the client shows Start to a host only with two or more humans', () => {
  assert.match(APP, /const show = res\.isHost && \(humans >= 2 \|\| !!res\.shuffledPlay\);/);
  assert.doesNotMatch(APP, /const isPrivate = res\.visibility === 'private'/);
});
