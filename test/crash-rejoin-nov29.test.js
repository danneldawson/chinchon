'use strict';
// Crash rejoin (Nov 29, 2026, Dannel approved):
//  1. Same device: the page finds its saved seat and takes it back, same hand,
//     mid-game, no prompts. Never a spectator.
//  2. Another device: room code + the same name gets a DROPPED seat back; a
//     live seat is refused (EN/ES), so nobody can grab a player's cards.
//  3. A dropped player on turn is waited on ~60s, then a stand-in bot plays
//     for them (same engine, same rulings) until they come back.
process.env.CHINCHON_COINS = 'off'; // R54: these rooms and tables seat 3+ guests; the live host limit has its own tests (live-host-dec13)
const { test } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createServer, rooms, _internals } = require('../server');

function req(port, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ method, host: '127.0.0.1', port, path: p, headers: { 'Content-Type': 'application/json' } }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => resolve({ status: res.statusCode, body: buf ? JSON.parse(buf) : null }));
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}
const state = (port, code, seat) => req(port, 'GET', `/api/state?code=${code}&seat=${seat}`).then((r) => r.body);
async function passTurn(port, code, seat) {
  await req(port, 'POST', '/api/draw', { code, seat, from: 'stock' });
  const v = await state(port, code, seat);
  await req(port, 'POST', '/api/discard', { code, seat, cardId: v.yourHand[0].id, close: false });
}

let server, port;
async function setup() { server = createServer(); await new Promise((r) => server.listen(0, r)); port = server.address().port; }
function teardown() { return new Promise((r) => server.close(r)); }

// Three humans (H, Ana, P3) with lobby tokens; game started; everyone polled.
async function newGame() {
  const tok = async (name) => (await req(port, 'POST', '/api/lobby/enter', { name })).body.token;
  const tH = await tok('Hosty'); const tA = await tok('Ana'); const t3 = await tok('Pepe');
  const created = (await req(port, 'POST', '/api/room/new', { mode: 'multi', name: 'Hosty', lobbyToken: tH })).body;
  const code = created.code;
  const ana = (await req(port, 'POST', '/api/room/join', { code, name: 'Ana', lobbyToken: tA })).body.seatId;
  const pepe = (await req(port, 'POST', '/api/room/join', { code, name: 'Pepe', lobbyToken: t3 })).body.seatId;
  await req(port, 'POST', '/api/room/start', { code, seat: created.seatId });
  const seats = [created.seatId, ana, pepe];
  for (const s of seats) await state(port, code, s);
  return { code, seats, tokens: [tH, tA, t3], room: rooms.get(code) };
}
const ids = (hand) => hand.map((c) => c.id).sort().join(',');
function cardCount(room) {
  const st = room.state;
  return st.stock.length + st.discard.length + st.hands.reduce((n, h) => n + h.length, 0);
}

test('same device: saved seat + token reclaims mid-game with the same hand, not a spectator', async () => {
  await setup();
  try {
    const { code, seats, room } = await newGame();
    await passTurn(port, code, seats[0]); // mid-game: Ana (seat 1) is on turn
    const before = await state(port, code, seats[1]);
    const token = before.sessionToken;
    const hand = ids(before.yourHand);
    room.players[1].lastSeen = Date.now() - 5000; // crashed 5s ago: still "live"
    const r = await req(port, 'POST', '/api/room/reclaim', { code: code.toLowerCase(), seatId: seats[1], token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.seatId, seats[1]);
    assert.equal(r.body.token, token, 'same device keeps its token (no self-displace)');
    assert.equal(r.body.started, true);
    assert.equal(r.body.gameOver, false);
    const after = await state(port, code, seats[1]);
    assert.equal(ids(after.yourHand), hand, 'same hand');
    assert.equal(after.isYourTurn, true, 'still their turn');
    assert.equal(after.spectator, false, 'never a spectator');
    assert.ok(!room.players[1].spectator);
  } finally { await teardown(); }
});

test('same device: the lobby identity alone also reclaims (old saved seats had no token)', async () => {
  await setup();
  try {
    const { code, seats, tokens } = await newGame();
    const r = await req(port, 'POST', '/api/room/reclaim', { code, lobbyToken: tokens[2] });
    assert.equal(r.status, 200);
    assert.equal(r.body.seatId, seats[2]);
    assert.equal(r.body.via, 'lobby');
  } finally { await teardown(); }
});

test('other device: room code + same name takes back a dropped seat and its hand', async () => {
  await setup();
  try {
    const { code, seats, room } = await newGame();
    const oldView = await state(port, code, seats[1]);
    const hand = ids(oldView.yourHand);
    room.players[1].lastSeen = Date.now() - _internals.DROPPED_MS - 1000;
    // Join box on a new phone: no lobby token, name typed with odd case/spaces.
    const j = await req(port, 'POST', '/api/room/join', { code, name: '  aNA ' });
    assert.equal(j.status, 200, JSON.stringify(j.body));
    assert.equal(j.body.seatId, seats[1]);
    assert.equal(j.body.rejoined, true);
    assert.notEqual(j.body.token, oldView.sessionToken, 'token rotated so the old tab is displaced');
    const v = await state(port, code, seats[1]);
    assert.equal(ids(v.yourHand), hand);
    assert.equal(v.spectator, false);
    assert.equal(room.players.filter((p) => !p.isBot).length, 3, 'no duplicate seat');
    // The same check answers on the reclaim route too.
    room.players[1].lastSeen = Date.now() - _internals.DROPPED_MS - 1000;
    const r = await req(port, 'POST', '/api/room/reclaim', { code, name: 'ana' });
    assert.equal(r.status, 200);
    assert.equal(r.body.via, 'name');
  } finally { await teardown(); }
});

test('other device: a live seat is refused with an EN/ES message (no accents)', async () => {
  await setup();
  try {
    const { code, seats, room } = await newGame();
    const before = room.players[1].sessionToken;
    const j = await req(port, 'POST', '/api/room/join', { code, name: 'ANA' });
    assert.equal(j.status, 409);
    assert.equal(j.body.code, 'seat-live');
    assert.ok(j.body.message.en && j.body.message.es);
    assert.doesNotMatch(j.body.message.es, /[áéíóúÁÉÍÓÚ]/, 'Spanish UI text has no accents');
    const r = await req(port, 'POST', '/api/room/reclaim', { code, name: 'Ana' });
    assert.equal(r.status, 409);
    assert.equal(room.players[1].sessionToken, before, 'the live player keeps the seat');
    assert.equal(room.players.filter((p) => !p.isBot).length, 3);
    // Unknown name in a started room: still "game already started".
    const x = await req(port, 'POST', '/api/room/join', { code, name: 'Zed' });
    assert.equal(x.status, 400);
    void seats;
  } finally { await teardown(); }
});

test('stand-in: waits ~60s (injected clock), then plays the turn legally for the dropped seat', async () => {
  await setup();
  try {
    const { code, seats, room } = await newGame();
    await passTurn(port, code, seats[0]); // Ana on turn
    const T = Date.now();
    room.players[1].lastSeen = T;
    const total = cardCount(room);
    const seq0 = room.stepSeq || 0;
    _internals.evaluateWaiting(room, T + _internals.STANDIN_WAIT_MS - 1000);
    assert.equal(room.state.turn, 1, 'still waiting at 59s');
    assert.ok(!room.players[1].standIn);
    // The others kept polling on the injected clock.
    room.players[0].lastSeen = room.players[2].lastSeen = T + _internals.STANDIN_WAIT_MS;
    _internals.evaluateWaiting(room, T + _internals.STANDIN_WAIT_MS + 1000);
    assert.equal(room.players[1].standIn, true);
    assert.ok(room.state.turn !== 1 || room.state.phase !== 'draw', 'the stand-in played');
    assert.equal(cardCount(room), total, 'every card still in play exactly once');
    const mine = (room.steps || []).filter((x) => x.seq > seq0 && x.seat === 1).map((x) => x.type);
    assert.equal(mine[0], 'draw', 'the stand-in drew');
    assert.ok(mine.length >= 2, 'and discarded (or closed): ' + mine.join(','));
    assert.equal(room.state.hands[1].length, 7);
    assert.ok(!room.state.falseClose || room.state.falseClose.seat !== 1, 'never a false close');
    assert.equal(room.match.players[1].out, false, 'not eliminated');
    assert.ok(!room.players[1].spectator, 'not a spectator');
    // Others see it on the seat.
    const v = await state(port, code, seats[0]);
    const opp = v.opponents.find((o) => o.seat === 1);
    assert.equal(opp.standIn, true);
    assert.equal(v.scoreboard[1].standIn, true);
  } finally { await teardown(); }
});

test('stand-in keeps playing each turn until the owner returns; return restores control at once', async () => {
  await setup();
  try {
    const { code, seats, room } = await newGame();
    room.players[1].lastSeen = Date.now() - 61000;
    await passTurn(port, code, seats[0]); // runBotTurns does not cover yet (not flagged)
    await state(port, code, seats[0]); // poll: flags Ana and plays her turn
    assert.equal(room.players[1].standIn, true);
    if (room.state.phase === 'draw' && room.state.turn === 2) await passTurn(port, code, seats[2]);
    // Pepe's discard hands the turn on: the stand-in plays Ana's turn straight away.
    if (room.state.phase === 'draw') {
      assert.notEqual(room.state.turn, 1, 'Ana never blocks while covered');
    }
    // Ana comes back mid stand-in.
    const back = await state(port, code, seats[1]);
    assert.equal(room.players[1].standIn, false, 'control is back');
    assert.equal(back.scoreboard[1].standIn, false);
    // Drive the turn round to Ana and make sure she, not a bot, must act.
    let guard = 0;
    while (room.state.phase === 'draw' && room.state.turn !== 1 && guard++ < 6) {
      await passTurn(port, code, seats[room.state.turn]);
      await state(port, code, seats[1]);
    }
    if (room.state.phase === 'draw') {
      assert.equal(room.state.turn, 1);
      const v = await state(port, code, seats[1]);
      assert.equal(v.isYourTurn, true);
      const before = room.state.hands[1].length;
      await state(port, code, seats[0]);
      assert.equal(room.state.turn, 1, 'no stand-in while she is here');
      assert.equal(room.state.hands[1].length, before);
    }
  } finally { await teardown(); }
});

test('cautious stand-in on 100 holds a leftover close (skill, not a score limit)', async () => {
  await setup();
  try {
    const { code, seats, room } = await newGame();
    await passTurn(port, code, seats[0]); // Ana on turn, draw phase
    const c = (r, s, d = 1) => room.state.stock.concat(room.state.discard, ...room.state.hands).find((x) => x.rank === r && x.suit === s && x.deckId === d);
    // Give Ana a 3+3+leftover-1 hand plus a 10 to throw, in the discard phase.
    const want = [c(5, 'Copas'), c(5, 'Espadas'), c(5, 'Bastos'), c(12, 'Copas'), c(12, 'Espadas'), c(12, 'Bastos'), c(1, 'Copas'), c(10, 'Oros')];
    const wantIds = new Set(want.map((x) => x.id));
    const st = room.state;
    const pool = st.stock.concat(st.discard, ...st.hands).filter((x) => !wantIds.has(x.id));
    // Rebuild every location so each card stays in play exactly once.
    const sizes = st.hands.map((h) => h.length);
    st.hands = st.hands.map((h, i) => (i === 1 ? want.slice() : pool.splice(0, sizes[i])));
    st.discard = pool.splice(0, Math.max(1, st.discard.length));
    st.stock = pool;
    st.phase = 'discard';
    room.match.players[1].total = 100;
    room.players[1].lastSeen = Date.now() - 61000;
    await state(port, code, seats[0]);
    assert.equal(room.players[1].standIn, true);
    // R47: a leftover close on 100 is legal, but the stand-in is cautious, so
    // it only dumps a Chinchon or a clean -10 and holds this leftover of 1.
    assert.notEqual(room.state.phase, 'layoff', 'cautious stand-in holds a leftover close');
    assert.ok(!room.state.falseClose, 'and no false close either');
    assert.equal(room.match.players[1].total, 100);
  } finally { await teardown(); }
});

test('stand-in finishes a committed close if the closer dropped while arranging', async () => {
  await setup();
  try {
    const { code, seats, room } = await newGame();
    await passTurn(port, code, seats[0]);
    const st = room.state;
    const c = (r, s, d = 1) => st.stock.concat(st.discard, ...st.hands).find((x) => x.rank === r && x.suit === s && x.deckId === d);
    const want = [c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas'), c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'), c(10, 'Bastos')];
    const wantIds = new Set(want.map((x) => x.id));
    const pool = st.stock.concat(st.discard, ...st.hands).filter((x) => !wantIds.has(x.id));
    const sizes = st.hands.map((h) => h.length);
    st.hands = st.hands.map((h, i) => (i === 1 ? want.slice() : pool.splice(0, sizes[i])));
    st.discard = pool.splice(0, 1);
    st.stock = pool;
    st.phase = 'discard';
    const r = await req(port, 'POST', '/api/discard', { code, seat: seats[1], cardId: want[7].id, close: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(room.state.phase, 'arrange');
    room.players[1].lastSeen = Date.now() - 61000;
    await state(port, code, seats[0]);
    assert.equal(room.players[1].standIn, true);
    assert.notEqual(room.state.phase, 'arrange', 'the close went ahead');
    assert.ok(['layoff', 'roundEnd', 'draw', 'discard', 'over'].includes(room.state.phase));
  } finally { await teardown(); }
});

test('nobody else here: the stand-in does not play a whole match on its own', async () => {
  await setup();
  try {
    const { code, seats, room } = await newGame();
    await passTurn(port, code, seats[0]);
    const now = Date.now();
    room.players.forEach((p) => { if (!p.isBot) p.lastSeen = now - 120000; });
    _internals.evaluateWaiting(room, now);
    assert.equal(room.state.turn, 1);
    assert.ok(!room.players[1].standIn);
    assert.ok(!room.match.gameOver);
    void code; void seats;
  } finally { await teardown(); }
});

test('a covered seat never auto-ends the match after 8 minutes away', async () => {
  await setup();
  try {
    const { code, seats, room } = await newGame();
    room.players[2].lastSeen = Date.now() - 9 * 60 * 1000;
    await state(port, code, seats[0]);
    await state(port, code, seats[1]);
    assert.equal(room.match.gameOver, false);
    assert.ok(!room.players[2].spectator);
  } finally { await teardown(); }
});

test('stand-in state survives a restart (saved like the rest of the room)', async () => {
  await setup();
  try {
    const { code, room } = await newGame();
    room.players[1].standIn = true;
    room.players[1].standInSince = Date.now();
    const file = path.join(require('os').tmpdir(), `chinchon-rejoin-${process.pid}.json`);
    _internals.saveRooms(file);
    rooms.delete(code);
    _internals.loadRooms(file);
    assert.equal(rooms.get(code).players[1].standIn, true);
    fs.unlinkSync(file);
  } finally { await teardown(); }
});

test('client: boot reclaims a saved seat; join sends the saved seat; seats show away (EN/ES)', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(app, /function readSeat\(code\)/);
  assert.match(app, /\/api\/room\/reclaim/);
  assert.match(app, /autoReclaim\(/, 'boot tries the saved seats');
  assert.match(app, /seatLive:/);
  assert.match(app, /awayTag:/);
  assert.match(app, /standInTag:/);
  const es = app.slice(app.indexOf('  es: {'));
  for (const k of ['seatLive', 'awayTag', 'standInTag', 'standInTitle', 'waitingStandIn', 'standInNow', 'waitLonger', 'playerBack']) {
    const m = es.match(new RegExp(k + ": '([^']*)'"));
    assert.ok(m, k + ' has a Spanish string');
    assert.doesNotMatch(m[1], /[áéíóúÁÉÍÓÚ]/, k + ' has no accents');
  }
});

test('return: "NAME is back" is broadcast to everyone at the table, once per return', async () => {
  await setup();
  try {
    const { code, seats, room } = await newGame();
    // Ana drops, the stand-in covers her, then she comes back.
    room.players[1].lastSeen = Date.now() - 61000;
    await passTurn(port, code, seats[0]);
    await state(port, code, seats[0]);
    assert.equal(room.players[1].standIn, true);
    await state(port, code, seats[1]); // Ana's first poll back
    for (const s of [seats[0], seats[2]]) {
      const v = await state(port, code, s);
      const back = v.backNotices.filter((n) => n.kind === 'back'); // Dec 14: the stand-in start is a notice too
      assert.equal(back.length, 1, 'everyone sees the notice');
      assert.deepEqual([back[0].name, back[0].seat], ['Ana', 1]);
    }
    // More polls from Ana: still one notice (fired once per return).
    await state(port, code, seats[1]);
    await state(port, code, seats[1]);
    assert.equal((await state(port, code, seats[0])).backNotices.filter((n) => n.kind === 'back').length, 1);
    // A live player who never left is never announced.
    assert.ok(!room.backNotices.some((n) => n.seat !== 1));
    // A second absence and return is a second, separate notice.
    room.players[1].lastSeen = Date.now() - _internals.DROPPED_MS - 1000;
    const r = await req(port, 'POST', '/api/room/reclaim', { code, name: 'ana' });
    assert.equal(r.status, 200);
    const v2 = (await state(port, code, seats[2])).backNotices.filter((n) => n.kind === 'back');
    assert.equal(v2.length, 2);
    assert.notEqual(v2[0].seq, v2[1].seq);
  } finally { await teardown(); }
});

test('client: the back notice is a floating toast on the felt, shown once per notice (EN/ES)', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.match(app, /playerBack: '\{name\} is back'/);
  assert.match(app, /playerBack: '\{name\} ha vuelto'/);
  assert.match(app, /state\.backSeen\.has\(n\.seq\)/, 'each notice once');
  assert.match(css, /\.back-toast \{\s*position: absolute;/, 'out of the flow: felt and hand never move');
  assert.match(css, /#action-slot > #status-banner \{\s*position: absolute;/, 'the waiting banner overlays the reserved slot');
});
