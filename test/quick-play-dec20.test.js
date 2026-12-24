'use strict';

// Dec 20, 2026 (Dannel): Quick Play fills an open seat at a hosted table.
// Guests and yearly All-access members use the same path. Full, solo, paused
// and already-started tables are skipped. An empty lobby returns a friendly
// EN/ES message.

process.env.CHINCHON_COINS = process.env.CHINCHON_COINS || 'off';

const test = require('node:test');
const assert = require('node:assert');
const { createServer, rooms } = require('../server');
const QP = require('../src/quick-play');

let server;
let base;

function api(method, p, body, cookie) {
  return fetch(base + p, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
}

async function enter(name) {
  const r = await api('POST', '/api/lobby/enter', { name });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  return r.json;
}

async function hostTable(name) {
  const who = await enter(name);
  const created = await api('POST', '/api/room/new', { mode: 'multi', name, lobbyToken: who.token });
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  const room = rooms.get(created.json.code);
  room.players[0].lastSeen = Date.now();
  return { who, created: created.json, room };
}

test.before(async () => {
  rooms.clear();
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { await new Promise((r) => server.close(r)); });
test.beforeEach(() => { rooms.clear(); });

test('picker: closest to full wins, then the oldest waiting table', () => {
  const now = Date.now();
  const mk = (code, seats, createdAt, extra = {}) => ({
    code, mode: 'multi', started: false, visibility: 'private', openHosted: true,
    hostId: 'h' + code, createdAt, maxPlayers: 4,
    pending: { until: now + 60000, hold: false, type: 'fresh' },
    players: Array.from({ length: seats }, (_, i) => ({ id: i === 0 ? 'h' + code : 'p' + code + i, isBot: false, lastSeen: now })),
    banned: [],
    ...extra,
  });
  const olderLoose = mk('AAAA', 1, now - 9000);
  const newerTight = mk('BBBB', 3, now - 1000);
  assert.strictEqual(QP.pickQuickPlayRoom([olderLoose, newerTight]).code, 'BBBB');
  const olderTight = mk('CCCC', 3, now - 8000);
  assert.strictEqual(QP.pickQuickPlayRoom([newerTight, olderTight]).code, 'CCCC');
});

test('guest joins an open hosted table via Quick Play', async () => {
  const hosted = await hostTable('Hosty');
  const guest = await enter('Guestia');
  const r = await api('POST', '/api/lobby/quick-play', { token: guest.token, name: 'Guestia' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.ok, true);
  assert.strictEqual(r.json.code, hosted.created.code);
  assert.ok(r.json.seatId);
  const room = rooms.get(hosted.created.code);
  assert.strictEqual(room.players.length, 2);
  assert.ok(room.players.some((p) => p.name === 'Guestia' && !p.isBot));
  assert.strictEqual(room.started, false);
});

test('full tables, solo games, paused solo games, and started tables are skipped', async () => {
  const full = await hostTable('Fuller');
  full.room.maxPlayers = 2;
  const filler = await enter('FillMe');
  const joined = await api('POST', '/api/room/join', { code: full.created.code, name: 'FillMe', lobbyToken: filler.token });
  assert.strictEqual(joined.status, 200);
  assert.strictEqual(full.room.players.length, 2);

  const soloHost = await enter('Soloist');
  const solo = await api('POST', '/api/room/new', { mode: 'solo', name: 'Soloist', lobbyToken: soloHost.token });
  assert.ok(solo.json.code);

  const pauseHost = await enter('Pausey');
  const paused = await api('POST', '/api/room/new', { mode: 'solo', name: 'Pausey', lobbyToken: pauseHost.token });
  const pause = await api('POST', '/api/room/pause', { code: paused.json.code, seat: paused.json.seatId });
  assert.strictEqual(pause.status, 200, JSON.stringify(pause.json));

  const started = await hostTable('Starter');
  const mate = await enter('Mateo');
  await api('POST', '/api/room/join', { code: started.created.code, name: 'Mateo', lobbyToken: mate.token });
  const go = await api('POST', '/api/room/start', { code: started.created.code, seat: started.created.seatId });
  assert.strictEqual(go.status, 200);

  const closed = await hostTable('Hidden');
  closed.room.openHosted = false;

  const seeker = await enter('Seeker');
  const r = await api('POST', '/api/lobby/quick-play', { token: seeker.token, name: 'Seeker' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.ok, true);
  assert.strictEqual(r.json.botFallback, true);
  const botRoom = rooms.get(r.json.code);
  assert.strictEqual(botRoom.mode, 'solo');
  assert.strictEqual(botRoom.started, true);
  assert.ok(botRoom.players.some((p) => p.isBot));
});

test('no open hosted table starts a bot game straight away', async () => {
  const seeker = await enter('Lonely');
  const r = await api('POST', '/api/lobby/quick-play', { token: seeker.token, name: 'Lonely' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.ok, true);
  assert.strictEqual(r.json.botFallback, true);
  assert.strictEqual(r.json.started, true);
  const room = rooms.get(r.json.code);
  assert.strictEqual(room.mode, 'solo');
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.players.filter((p) => !p.isBot).length, 1);
  assert.ok(room.players.some((p) => p.isBot));
});

test('Quick Play prefers the hosted table closest to full', async () => {
  const loose = await hostTable('LooseH');
  const tight = await hostTable('TightH');
  tight.room.maxPlayers = 4;
  const extra = await enter('ExtraP');
  await api('POST', '/api/room/join', { code: tight.created.code, name: 'ExtraP', lobbyToken: extra.token });
  tight.room.players.forEach((p) => { p.lastSeen = Date.now(); });
  const guest = await enter('Picker');
  const r = await api('POST', '/api/lobby/quick-play', { token: guest.token, name: 'Picker' });
  assert.strictEqual(r.json.code, tight.created.code);
  assert.notStrictEqual(r.json.code, loose.created.code);
});
