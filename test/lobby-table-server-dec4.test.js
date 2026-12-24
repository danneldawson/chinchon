'use strict';
// R49 (Dec 4, 2026, Dannel): the "Up for a game" table over HTTP. R50 (Dec 13, 2026)
// made it four tables; these R49 checks run against the 7-seat table (the default
// table) and still hold. The four-table and auto-start checks are in lobby-tables-dec13.test.js. One tap to put
// your lobby name on the table, one tap to leave; first name is host; Start
// needs 2+ names, seats everyone in one multi room, deals at once and clears
// the table so a new group can sign up straight away.

process.env.CHINCHON_COINS = 'off'; // R54: these rooms and tables seat 3+ guests; the live host limit has its own tests (live-host-dec13)
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createServer, rooms, _internals } = require('../server');
const { lobbyRef, accounts, mailer } = _internals;

function api(base, method, p, body, cookie) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const url = new URL(base + p);
    const headers = {};
    if (data) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const req = http.request({ method, hostname: url.hostname, port: url.port, path: url.pathname + url.search, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString()); } catch { /* not json */ }
        resolve({ status: res.statusCode, json, setCookie: res.headers['set-cookie'] || [] });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
async function withServer(fn) {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  reset();
  try { return await fn(`http://127.0.0.1:${server.address().port}`); } finally { await new Promise((r) => server.close(r)); }
}
function reset() {
  rooms.clear();
  lobbyRef.members.clear();
  lobbyRef.board.tables.forEach((t) => { t.entries = []; });
  lobbyRef.placed.clear();
}
const enter = async (base, name, cookie) => (await api(base, 'POST', '/api/lobby/enter', { name, build: 'x' }, cookie)).json; // { token, name }
const lastCode = (email) => [...mailer.outbox].reverse().find((m) => m.to === email).code;
async function signUp(base, email, name) {
  await api(base, 'POST', '/api/auth/request', { email });
  const v = await api(base, 'POST', '/api/auth/verify', { email, code: lastCode(email) });
  const cookie = v.setCookie[0].split(';')[0];
  await api(base, 'POST', '/api/auth/name', { name, confirm: true, dateOfBirth: '1990-01-15' }, cookie);
  return cookie;
}
const tableOf = async (base, token) => (await api(base, 'GET', `/api/lobby/state?token=${token}`)).json.tables.find((t) => t.id === 7);
const tap = (base, token, cookie) => api(base, 'POST', '/api/lobby/table/join', { token }, cookie);
const untap = (base, token) => api(base, 'POST', '/api/lobby/table/leave', { token });
const start = (base, token, extra) => api(base, 'POST', '/api/lobby/table/start', { token, ...(extra || {}) });

test('the lobby state carries an empty table to begin with', () => withServer(async (base) => {
  const a = await enter(base, 'Anita');
  const t = await tableOf(base, a.token);
  assert.deepStrictEqual(t, { id: 7, names: [], count: 0, max: 7, min: 2, full: false, youOn: false, youHost: false });
}));

test('one tap puts the existing lobby name on the table; one tap takes it off', () => withServer(async (base) => {
  const a = await enter(base, 'Anita');
  const r = await tap(base, a.token);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.json.tables.find((t) => t.id === 7).names, [{ name: 'Anita', isHost: true, isYou: true, guest: true }] /* R59: a guest carries the flag */);
  assert.strictEqual((await tap(base, a.token)).json.tables.find((t) => t.id === 7).count, 1, 'a second tap never doubles the name');
  const off = await untap(base, a.token);
  assert.strictEqual(off.json.tables.find((t) => t.id === 7).count, 0);
  assert.strictEqual(off.json.tables.find((t) => t.id === 7).youOn, false);
}));

test('a guest with no lobby name yet cannot sit down (403), and nothing is added', () => withServer(async (base) => {
  assert.strictEqual((await tap(base, 'no-such-token')).status, 403);
  assert.strictEqual((await tap(base, undefined)).status, 403);
  assert.strictEqual(lobbyRef.board.tables.reduce((n, t) => n + t.entries.length, 0), 0);
}));

test('everyone in the lobby sees the same live list; the first name is the host', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto'); const c = await enter(base, 'Carla');
  await tap(base, b.token); await tap(base, a.token);
  const seenByC = await tableOf(base, c.token);
  assert.deepStrictEqual(seenByC.names.map((n) => [n.name, n.isHost]), [['Berto', true], ['Anita', false]]);
  assert.strictEqual(seenByC.youOn, false);
  const seenByA = await tableOf(base, a.token);
  assert.strictEqual(seenByA.youOn, true);
  assert.strictEqual(seenByA.youHost, false);
  assert.strictEqual((await tableOf(base, b.token)).youHost, true);
}));

test('cap 7: the seventh tap fills the table, which deals by itself (R50) instead of leaving a full table', () => withServer(async (base) => {
  const people = [];
  for (let i = 0; i < 8; i++) people.push(await enter(base, 'Player' + i));
  for (let i = 0; i < 6; i++) assert.strictEqual((await tap(base, people[i].token)).status, 200);
  const seventh = await tap(base, people[6].token);
  assert.strictEqual(seventh.status, 200);
  assert.ok(seventh.json.started && seventh.json.started.code, 'the seventh tap deals the game');
  assert.strictEqual(rooms.get(seventh.json.started.code).players.length, 7);
  // The table is empty again, so the eighth player simply sits down at it.
  const t = await tableOf(base, people[7].token);
  assert.strictEqual(t.count, 0);
  assert.strictEqual(t.full, false);
  assert.strictEqual((await tap(base, people[7].token)).status, 200);
}));

test('Start needs the host and at least 2 names: a lone host gets 400 and nothing is created', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto');
  await tap(base, a.token);
  const lone = await start(base, a.token);
  assert.strictEqual(lone.status, 400);
  assert.strictEqual(lone.json.code, 'too-few');
  assert.strictEqual(rooms.size, 0);
  assert.strictEqual((await tableOf(base, a.token)).count, 1, 'the table is untouched');
  await tap(base, b.token);
  const notHost = await start(base, b.token);
  assert.strictEqual(notHost.status, 403);
  assert.strictEqual(notHost.json.code, 'not-host');
  assert.strictEqual(rooms.size, 0);
  assert.strictEqual((await start(base, 'nobody')).status, 403);
}));

test('Start seats everyone in ONE humans-only room, host first, dealt at once', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto'); const c = await enter(base, 'Carla');
  await tap(base, a.token); await tap(base, b.token); await tap(base, c.token);
  const s = await start(base, a.token);
  assert.strictEqual(s.status, 200);
  assert.strictEqual(rooms.size, 1);
  const room = rooms.get(s.json.code);
  assert.deepStrictEqual(room.players.map((p) => p.name), ['Anita', 'Berto', 'Carla']);
  assert.ok(room.players.every((p) => !p.isBot), 'no bots');
  assert.strictEqual(room.hostId, room.players[0].id, 'the first name is the host');
  assert.strictEqual(room.visibility, 'private');
  assert.strictEqual(room.mode, 'multi');
  assert.strictEqual(room.started, true, 'dealt straight away: no waiting room, no countdown');
  assert.strictEqual(room.pending, null);
  assert.strictEqual(room.state.hands[0].length, 7);
  assert.strictEqual(room.state.hands[2].length, 7);
  assert.strictEqual(s.json.seatId, room.players[0].id);
  // The host's own state view is a live game.
  const v = (await api(base, 'GET', `/api/state?code=${s.json.code}&seat=${s.json.seatId}`)).json;
  assert.strictEqual(v.started, true);
  assert.strictEqual(v.yourHand.length, 7);
}));

test('the table clears straight away so a new group can sign up for another game', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto');
  const c = await enter(base, 'Carla'); const d = await enter(base, 'Diego');
  await tap(base, a.token); await tap(base, b.token);
  assert.strictEqual((await start(base, a.token)).status, 200);
  const after = await tableOf(base, c.token);
  assert.strictEqual(after.count, 0, 'cleared');
  // A second group forms at once.
  assert.strictEqual((await tap(base, c.token)).status, 200);
  assert.strictEqual((await tap(base, d.token)).status, 200);
  const second = await start(base, c.token);
  assert.strictEqual(second.status, 200);
  assert.strictEqual(rooms.size, 2);
  assert.strictEqual(new Set(rooms.keys()).size, 2, 'two separate rooms');
}));

test('the other players collect their room on their next lobby poll, exactly once', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto'); const c = await enter(base, 'Carla');
  await tap(base, a.token); await tap(base, b.token); await tap(base, c.token);
  const s = await start(base, a.token);
  const pb = (await api(base, 'GET', `/api/lobby/state?token=${b.token}`)).json;
  const room = rooms.get(s.json.code);
  assert.deepStrictEqual(pb.placed, { code: s.json.code, seatId: room.players[1].id });
  assert.strictEqual((await api(base, 'GET', `/api/lobby/state?token=${b.token}`)).json.placed, undefined, 'collected once');
  const pc = (await api(base, 'GET', `/api/lobby/state?token=${c.token}`)).json;
  assert.strictEqual(pc.placed.seatId, room.players[2].id);
  // The host got the room in the Start response, not through placed.
  assert.strictEqual((await api(base, 'GET', `/api/lobby/state?token=${a.token}`)).json.placed, undefined);
}));

test('when the host leaves, the next name becomes host and can start', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto'); const c = await enter(base, 'Carla');
  await tap(base, a.token); await tap(base, b.token); await tap(base, c.token);
  await untap(base, a.token);
  const t = await tableOf(base, b.token);
  assert.deepStrictEqual(t.names.map((n) => [n.name, n.isHost]), [['Berto', true], ['Carla', false]]);
  assert.strictEqual(t.youHost, true);
  assert.strictEqual((await start(base, a.token)).status, 403, 'the old host is off the table');
  const s = await start(base, b.token);
  assert.strictEqual(s.status, 200);
  assert.deepStrictEqual(rooms.get(s.json.code).players.map((p) => p.name), ['Berto', 'Carla']);
}));

test('someone who leaves the list is not seated', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto'); const c = await enter(base, 'Carla');
  await tap(base, a.token); await tap(base, b.token); await tap(base, c.token);
  await untap(base, b.token);
  const s = await start(base, a.token);
  assert.deepStrictEqual(rooms.get(s.json.code).players.map((p) => p.name), ['Anita', 'Carla']);
}));

test('a stale name (no lobby poll for 30s) drops off; a stale host hands the table on', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto'); const c = await enter(base, 'Carla');
  await tap(base, a.token); await tap(base, b.token); await tap(base, c.token);
  lobbyRef.members.get(a.token).lastSeen = Date.now() - 31000; // the host closed the tab
  const t = await tableOf(base, b.token);
  assert.deepStrictEqual(t.names.map((n) => n.name), ['Berto', 'Carla']);
  assert.strictEqual(t.youHost, true);
  // The lobby sweeper removing a member also removes the name.
  lobbyRef.members.delete(c.token);
  assert.strictEqual((await tableOf(base, b.token)).count, 1);
}));

test('Start leaves out a name that went stale, and then needs 2 again', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto');
  await tap(base, a.token); await tap(base, b.token);
  lobbyRef.members.get(b.token).lastSeen = Date.now() - 31000;
  const s = await start(base, a.token);
  assert.strictEqual(s.status, 400, 'only the host is left, so no start');
  assert.strictEqual(rooms.size, 0);
}));

test('a player already in a room cannot sit down, and is dropped if they join one while on the table', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto');
  const made = (await api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Anita', lobbyToken: a.token })).json;
  const r = await tap(base, a.token);
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.json.code, 'in-room');
  // Berto is on the table, then joins that room by code: he comes off the table.
  await tap(base, b.token);
  assert.strictEqual((await tableOf(base, b.token)).youOn, true);
  await api(base, 'POST', '/api/room/join', { code: made.code, name: 'Berto', lobbyToken: b.token });
  assert.strictEqual((await tableOf(base, b.token)).youOn, false);
}));

test('leaving the lobby takes the name off the table', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto');
  await tap(base, a.token); await tap(base, b.token);
  await api(base, 'POST', '/api/lobby/leave', { token: a.token });
  assert.deepStrictEqual((await tableOf(base, b.token)).names.map((n) => n.name), ['Berto']);
}));

test('guest and signed-in names sit side by side; the account is carried to the seat for XP', () => withServer(async (base) => {
  const cookie = await signUp(base, 'tabla@example.com', 'Tabla');
  const acc = await enter(base, 'ignored', cookie);
  assert.strictEqual(acc.name, 'Tabla', 'a signed-in player is always their account name');
  const guest = await enter(base, 'Gus');
  await tap(base, acc.token, cookie); await tap(base, guest.token);
  const s = await start(base, acc.token);
  assert.strictEqual(s.status, 200);
  const room = rooms.get(s.json.code);
  assert.deepStrictEqual(room.players.map((p) => p.name), ['Tabla', 'Gus']);
  assert.ok(room.players[0].accountId, 'the account rides along for XP');
  assert.strictEqual(room.players[1].accountId, null, 'the guest has none');
  assert.strictEqual(room.players[0].accountId, accounts.accountForToken(cookie.split('=')[1]) && accounts.accountForToken(cookie.split('=')[1]).id);
}));

test('a table game is a normal game: a new room appears in /api/activity as private multi', () => withServer(async (base) => {
  const a = await enter(base, 'Anita'); const b = await enter(base, 'Berto');
  await tap(base, a.token); await tap(base, b.token);
  const s = await start(base, a.token);
  const act = (await api(base, 'GET', '/api/activity')).json;
  assert.strictEqual(act.activeRooms, 1);
  assert.strictEqual(act.rooms[0].visibility, 'private');
  assert.strictEqual(act.rooms[0].code, null);
  assert.ok(!JSON.stringify(act).includes(s.json.code));
}));

test('Create room and the table do not interfere: Create room still waits for humans', () => withServer(async (base) => {
  const a = await enter(base, 'Anita');
  const made = await api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Anita', lobbyToken: a.token });
  assert.ok(made.json.pending);
  assert.strictEqual(rooms.get(made.json.code).started, false);
  assert.strictEqual(lobbyRef.board.tables.reduce((n, t) => n + t.entries.length, 0), 0);
}));
