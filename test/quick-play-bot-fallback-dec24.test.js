'use strict';

// Dec 24, 2026 (Dannel): Quick Play joins a waiting live player when one is
// available. With no live human waiting, it starts a bot game straight away.

process.env.CHINCHON_COINS = process.env.CHINCHON_COINS || 'off';

const test = require('node:test');
const assert = require('node:assert');
const { createServer, rooms } = require('../server');

let server;
let base;

function api(method, p, body) {
  return fetch(base + p, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
}

async function enter(name) {
  const r = await api('POST', '/api/lobby/enter', { name });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  return r.json;
}

test.before(async () => {
  rooms.clear();
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { await new Promise((r) => server.close(r)); });
test.beforeEach(() => { rooms.clear(); });

test('Quick Play joins a waiting live player', async () => {
  const host = await enter('Livehost');
  const created = await api('POST', '/api/room/new', { mode: 'multi', name: 'Livehost', lobbyToken: host.token });
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  rooms.get(created.json.code).players[0].lastSeen = Date.now();

  const seeker = await enter('Livejoin');
  const join = await api('POST', '/api/lobby/quick-play', { token: seeker.token, name: 'Livejoin' });
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.strictEqual(join.json.ok, true);
  assert.strictEqual(join.json.code, created.json.code);
  assert.notStrictEqual(join.json.botFallback, true);
  const room = rooms.get(created.json.code);
  assert.strictEqual(room.started, false);
  assert.strictEqual(room.players.filter((p) => !p.isBot).length, 2);
  assert.ok(room.players.some((p) => p.name === 'Livejoin' && !p.isBot));
  assert.ok(!room.players.some((p) => p.isBot));
});

test('Quick Play starts a bot game when no live player is waiting', async () => {
  const seeker = await enter('Botfall');
  const join = await api('POST', '/api/lobby/quick-play', { token: seeker.token, name: 'Botfall' });
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.strictEqual(join.json.ok, true);
  assert.strictEqual(join.json.botFallback, true);
  assert.strictEqual(join.json.started, true);
  assert.ok(join.json.seatId);
  const room = rooms.get(join.json.code);
  assert.ok(room);
  assert.strictEqual(room.mode, 'solo');
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.players.filter((p) => !p.isBot).length, 1);
  assert.ok(room.players.some((p) => p.isBot));
  assert.strictEqual(room.players.find((p) => !p.isBot).name, 'Botfall');
});
