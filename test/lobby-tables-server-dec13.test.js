'use strict';
// R50 (Dec 13, 2026, Dannel): four lobby tables over HTTP. Tables of 7, 6, 5 and
// 2 (R54 made the last one a free 2-seat table); one seat per player; a full table deals by itself; and the lobby poll gets
// a tiny "nothing changed" reply (the Railway load fix).

process.env.CHINCHON_COINS = 'off'; // R54: these rooms and tables seat 3+ guests; the live host limit has its own tests (live-host-dec13)
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createServer, rooms, _internals } = require('../server');
const { lobbyRef, mailer } = _internals;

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
        const raw = Buffer.concat(chunks).toString();
        let json = null;
        try { json = JSON.parse(raw); } catch { /* not json */ }
        resolve({ status: res.statusCode, json, bytes: Buffer.byteLength(raw), setCookie: res.headers['set-cookie'] || [] });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
function reset() {
  rooms.clear();
  lobbyRef.members.clear();
  lobbyRef.chat = [];
  lobbyRef.board.tables.forEach((t) => { t.entries = []; });
  lobbyRef.placed.clear();
  lobbyRef.idleRemoved.clear();
}
async function withServer(fn) {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  reset();
  try { return await fn('http://127.0.0.1:' + server.address().port); } finally { await new Promise((r) => server.close(r)); reset(); }
}
const enter = async (base, name, cookie) => (await api(base, 'POST', '/api/lobby/enter', { name, build: 'x' }, cookie)).json;
const people = async (base, n, prefix = 'Pl') => { const out = []; for (let i = 0; i < n; i++) out.push(await enter(base, prefix + String.fromCharCode(97 + (i % 26)) + Math.floor(i / 26) + 'x')); return out; };
const state = async (base, token, v) => api(base, 'GET', '/api/lobby/state?token=' + token + (v ? '&v=' + v : ''));
const sit = (base, token, table, extra, cookie) => api(base, 'POST', '/api/lobby/table/join', { token, table, ...(extra || {}) }, cookie);
const stand = (base, token) => api(base, 'POST', '/api/lobby/table/leave', { token });
const start = (base, token) => api(base, 'POST', '/api/lobby/table/start', { token });
const counts = (st) => st.json.tables.map((t) => t.count);

test('the lobby state lists six tables (Dec 15): 2, 3, 4, 7, 6 and 5, empty to begin with', () => withServer(async (base) => {
  const [a] = await people(base, 1);
  const st = await state(base, a.token);
  assert.deepStrictEqual(st.json.tables.map((t) => [t.id, t.max, t.count, t.full]), [[2, 2, 0, false], [3, 3, 0, false], [4, 4, 0, false], [7, 7, 0, false], [6, 6, 0, false], [5, 5, 0, false]]);
  assert.strictEqual(st.json.youTable, null);
}));

test('a player sits at one table at a time; tapping another table moves them', () => withServer(async (base) => {
  const [a, b] = await people(base, 2);
  const r1 = await sit(base, a.token, 6);
  assert.strictEqual(r1.status, 200);
  assert.strictEqual(r1.json.youTable, 6);
  assert.strictEqual(r1.json.moved, false);
  await sit(base, b.token, 6);
  const r2 = await sit(base, a.token, 2);
  assert.strictEqual(r2.json.moved, true);
  assert.strictEqual(r2.json.youTable, 2);
  assert.deepStrictEqual(counts(r2), [1, 0, 0, 0, 1, 0], 'one seat freed at the 6-table, one taken at the 2-table');
  // The name is not doubled by tapping the same table again.
  assert.deepStrictEqual(counts(await sit(base, a.token, 2)), [1, 0, 0, 0, 1, 0]);
  // Standing up takes you off whichever table you are at.
  const off = await stand(base, a.token);
  assert.deepStrictEqual(counts(off), [0, 0, 0, 0, 1, 0]);
  assert.strictEqual(off.json.youTable, null);
  assert.strictEqual(rooms.size, 0, 'nothing started');
}));

test('no table named: the 7-table (R49 behaviour); a made-up table is refused and moves nobody', () => withServer(async (base) => {
  const [a] = await people(base, 1);
  assert.strictEqual((await sit(base, a.token, undefined)).json.youTable, 7);
  const bad = await sit(base, a.token, 9);
  assert.strictEqual(bad.status, 400);
  assert.strictEqual((await state(base, a.token)).json.youTable, 7);
  assert.strictEqual((await sit(base, 'nobody', 7)).status, 403);
}));

for (const cap of [7, 6, 5, 2]) { // R54: the free table of 2 deals itself on its 2nd seat, same rules
  test('table of ' + cap + ': the last seat deals the game by itself, humans only, host first, and the table clears', () => withServer(async (base) => {
    const ps = await people(base, cap + 1);
    for (let i = 0; i < cap - 1; i++) assert.strictEqual((await sit(base, ps[i].token, cap)).json.started, undefined);
    assert.strictEqual(rooms.size, 0, 'not before the last seat');
    const last = await sit(base, ps[cap - 1].token, cap);
    assert.strictEqual(last.status, 200);
    assert.ok(last.json.started && last.json.started.code, 'the tap that filled it gets the room straight away');
    assert.strictEqual(last.json.started.players, cap);
    assert.strictEqual(rooms.size, 1);
    const room = rooms.get(last.json.started.code);
    assert.strictEqual(room.players.length, cap);
    assert.ok(room.players.every((p) => !p.isBot), 'humans only (R48)');
    assert.strictEqual(room.hostId, room.players[0].id, 'the first name is the host');
    assert.strictEqual(room.visibility, 'private');
    assert.strictEqual(room.started, true, 'dealt at once: no waiting room, no countdown');
    assert.strictEqual(room.state.hands[0].length, 7);
    assert.strictEqual(last.json.started.seatId, room.players[cap - 1].id, 'the filler is seated last');
    assert.strictEqual(last.json.tables.find((t) => t.id === cap).count, 0, 'the table is empty again');
    // A new group can form at once on the same table.
    assert.strictEqual((await sit(base, ps[cap].token, cap)).json.tables.find((t) => t.id === cap).count, 1);
  }));
}

test('everyone else collects their seat from their next lobby poll, exactly once; the filler is not also placed', () => withServer(async (base) => {
  const ps = await people(base, 5);
  for (const p of ps.slice(0, 4)) await sit(base, p.token, 5);
  const done = await sit(base, ps[4].token, 5);
  const code = done.json.started.code;
  const room = rooms.get(code);
  for (let i = 0; i < 4; i++) {
    const st = (await state(base, ps[i].token)).json;
    assert.deepStrictEqual(st.placed, { code, seatId: room.players[i].id }, 'player ' + i);
    assert.strictEqual((await state(base, ps[i].token)).json.placed, undefined, 'once only');
  }
  assert.strictEqual((await state(base, ps[4].token)).json.placed, undefined, 'the filler already has the room');
}));

test('moving into the last seat of another table deals it, and leaves the old table a seat short', () => withServer(async (base) => {
  const ps = await people(base, 3);
  await sit(base, ps[0].token, 7);                // the mover starts at the 7-table
  await sit(base, ps[2].token, 7);                // someone else stays there
  await sit(base, ps[1].token, 2);
  const r = await sit(base, ps[0].token, 2);      // the mover takes the 2nd seat of the 2-table
  assert.ok(r.json.started);
  assert.strictEqual(rooms.get(r.json.started.code).players.length, 2);
  assert.deepStrictEqual(counts(r), [0, 0, 0, 1, 0, 0], 'only the person who stayed is left at the 7-table');
}));

test('race: seven taps at once on the 5-table start exactly ONE game of 5; the other two simply wait', () => withServer(async (base) => {
  const ps = await people(base, 7);
  const results = await Promise.all(ps.map((p) => sit(base, p.token, 5)));
  assert.ok(results.every((r) => r.status === 200), 'nobody is told off');
  assert.strictEqual(results.filter((r) => r.json.started).length, 1, 'one start');
  assert.strictEqual(rooms.size, 1);
  assert.strictEqual([...rooms.values()][0].players.length, 5);
  const t5 = lobbyRef.board.tables.find((t) => t.cap === 5);
  assert.strictEqual(t5.entries.length, 2, 'the other two are seated at the table, waiting');
  const seatedInRoom = new Set([...rooms.values()][0].players.map((p) => p.lobbyToken));
  assert.ok(t5.entries.every((e) => !seatedInRoom.has(e.token)), 'nobody is in a room AND on the table');
}));

test('race: five taps at once on the free 2-table make two games of 2; the fifth waits (R54)', () => withServer(async (base) => {
  const ps = await people(base, 5);
  const results = await Promise.all(ps.map((p) => sit(base, p.token, 2)));
  assert.ok(results.every((r) => r.status === 200));
  assert.strictEqual(results.filter((r) => r.json.started).length, 2);
  assert.strictEqual(rooms.size, 2);
  for (const room of rooms.values()) {
    assert.strictEqual(room.players.length, 2);
    assert.strictEqual(room.started, true, 'dealt at once');
  }
  assert.strictEqual(lobbyRef.board.tables.find((t) => t.cap === 2).entries.length, 1);
}));

test('race: fourteen taps at once on the 7-table make two games of 7 and nobody is lost', () => withServer(async (base) => {
  const ps = await people(base, 14);
  const results = await Promise.all(ps.map((p) => sit(base, p.token, 7)));
  assert.strictEqual(results.filter((r) => r.json.started).length, 2);
  assert.strictEqual(rooms.size, 2);
  const seated = [...rooms.values()].flatMap((r) => r.players.map((p) => p.lobbyToken));
  assert.strictEqual(new Set(seated).size, 14, 'every player is in exactly one game');
}));

test('manual Start still works on any table (host, 2+ names) and clears only that table', () => withServer(async (base) => {
  const ps = await people(base, 4);
  await sit(base, ps[0].token, 6); await sit(base, ps[1].token, 6); await sit(base, ps[2].token, 6);
  await sit(base, ps[3].token, 5);
  assert.strictEqual((await start(base, ps[1].token)).status, 403, 'only the host');
  const s = await start(base, ps[0].token);
  assert.strictEqual(s.status, 200);
  assert.strictEqual(rooms.get(s.json.code).players.length, 3);
  assert.deepStrictEqual(counts(await state(base, ps[3].token)), [0, 0, 0, 0, 0, 1], 'the 5-table is untouched');
  const lone = await start(base, ps[3].token);
  assert.strictEqual(lone.status, 400);
  assert.strictEqual(lone.json.code, 'too-few');
}));

test('a player already in a room cannot sit at any table', () => withServer(async (base) => {
  const [a] = await people(base, 1);
  await api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Anita', lobbyToken: a.token });
  for (const cap of [7, 2]) {
    const r = await sit(base, a.token, cap);
    assert.strictEqual(r.status, 409);
    assert.strictEqual(r.json.code, 'in-room');
  }
}));

test('a signed-in player keeps their account on the seat when a table auto-starts (XP rides along)', () => withServer(async (base) => {
  await api(base, 'POST', '/api/auth/request', { email: 'mesa4@example.com' });
  const code = [...mailer.outbox].reverse().find((m) => m.to === 'mesa4@example.com').code;
  const v = await api(base, 'POST', '/api/auth/verify', { email: 'mesa4@example.com', code });
  const cookie = v.setCookie[0].split(';')[0];
  await api(base, 'POST', '/api/auth/name', { name: 'Mesacuatro', confirm: true, dateOfBirth: '1990-01-15' }, cookie);
  const acc = await enter(base, 'ignored', cookie);
  const others = await people(base, 1);
  await sit(base, acc.token, 2, null, cookie);
  const done = await sit(base, others[0].token, 2);
  const room = rooms.get(done.json.started.code);
  assert.strictEqual(room.players[0].name, 'Mesacuatro');
  assert.ok(room.players[0].accountId, 'the account rides along');
  assert.strictEqual(room.players[1].accountId, null);
}));

test('a stale seated name (no poll for 30s) drops off its table', () => withServer(async (base) => {
  const ps = await people(base, 2);
  await sit(base, ps[0].token, 5); await sit(base, ps[1].token, 5);
  lobbyRef.members.get(ps[0].token).lastSeen = Date.now() - 31000;
  assert.deepStrictEqual(counts(await state(base, ps[1].token)), [0, 0, 0, 0, 0, 1]);
}));

// ---- the Railway load fix -------------------------------------------------

test('a poll that finds nothing new gets a tiny "same" reply; any change brings the full state back', () => withServer(async (base) => {
  const ps = await people(base, 3);
  const full = await state(base, ps[0].token);
  assert.ok(full.json.v, 'the full reply carries a fingerprint');
  const same = await state(base, ps[0].token, full.json.v);
  assert.deepStrictEqual(Object.keys(same.json).sort(), ['build', 'same', 'v']);
  assert.strictEqual(same.json.same, true);
  assert.ok(same.bytes < 120, 'tiny: ' + same.bytes + ' bytes vs ' + full.bytes);
  assert.ok(same.bytes * 4 < full.bytes);
  // Someone sits down: a full reply again, with a new fingerprint.
  await sit(base, ps[1].token, 6);
  const after = await state(base, ps[0].token, full.json.v);
  assert.strictEqual(after.json.same, undefined);
  assert.notStrictEqual(after.json.v, full.json.v);
  assert.deepStrictEqual(counts(after), [0, 0, 0, 0, 1, 0]);
  // A chat line, a new arrival and a leaver each change it too.
  let v = after.json.v;
  await api(base, 'POST', '/api/lobby/chat', { token: ps[2].token, text: 'hola' });
  let r = await state(base, ps[0].token, v);
  assert.strictEqual(r.json.same, undefined, 'chat');
  assert.ok(r.json.chat.some((m) => m.text === 'hola'));
  v = r.json.v;
  await enter(base, 'Newcomer');
  r = await state(base, ps[0].token, v);
  assert.strictEqual(r.json.same, undefined, 'a new member');
  assert.strictEqual(r.json.total, 4);
  v = r.json.v;
  await api(base, 'POST', '/api/lobby/leave', { token: ps[2].token });
  r = await state(base, ps[0].token, v);
  assert.strictEqual(r.json.same, undefined, 'a leaver');
  assert.strictEqual(r.json.total, 3);
}));

test('the short reply never hides a hand-off, an idle removal or an unknown player', () => withServer(async (base) => {
  const ps = await people(base, 2);
  await sit(base, ps[0].token, 2);
  const v = (await state(base, ps[0].token)).json.v;
  await sit(base, ps[1].token, 2); // fills the 2-table: ps[0] is now placed
  const r = await state(base, ps[0].token, v);
  assert.strictEqual(r.json.same, undefined);
  assert.ok(r.json.placed && r.json.placed.code, 'the hand-off arrives');
  // An unknown token (e.g. after a server restart) always gets the full reply so the page can re-enter.
  const unknown = await state(base, 'no-such-token', v);
  assert.strictEqual(unknown.json.same, undefined);
  assert.strictEqual(unknown.json.youIn, false);
  // An idle-removed token is told so.
  lobbyRef.idleRemoved.set('gone-token', Date.now());
  const idle = await state(base, 'gone-token', v);
  assert.strictEqual(idle.json.removed, 'idle');
}));

test('a "same" poll still counts as a lobby visit (it keeps a seated name from going stale)', () => withServer(async (base) => {
  const [a] = await people(base, 1);
  await sit(base, a.token, 7);
  const v = (await state(base, a.token)).json.v;
  lobbyRef.members.get(a.token).lastSeen = Date.now() - 20000;
  await state(base, a.token, v);
  assert.ok(Date.now() - lobbyRef.members.get(a.token).lastSeen < 2000);
}));

test('the names list is capped at 60; the total still counts everyone and you are always listed', () => withServer(async (base) => {
  const ps = await people(base, 75);
  const st = await state(base, ps[74].token);
  assert.strictEqual(st.json.members.length, 60);
  assert.strictEqual(st.json.total, 75);
  assert.strictEqual(st.json.youIn, true);
  assert.ok(st.json.members.some((m) => m.name === lobbyRef.members.get(ps[74].token).name), 'your own name is in the list');
  const small = await state(base, ps[0].token);
  assert.strictEqual(small.json.members.length, 60);
}));
