'use strict';

// Dec 28, 2026 (Dannel): "when 2 players the button for done wait for a
// second round is redundant. When 2 players only one round after closing
// is enough." A hand with 2 active players (a 2-seat game, or a 3-/4-player
// match reduced to 2) counts on the first Done. 3+ active players keep
// the second lay-off round.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert');
const { test } = require('node:test');
const L = require('../src/layoff-interactive');

const c = (r, s, d = 0) => ({ rank: r, suit: s, deckId: d, id: `${r}-${s}-${d}` });
const cleanCloser = [
  c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas'),
  c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
];
const leftoverCloser = [
  c(5, 'Oros'), c(6, 'Oros'), c(7, 'Oros'),
  c(12, 'Copas'), c(12, 'Espadas'), c(12, 'Bastos'),
  c(3, 'Oros'),
];
const oppA = [
  c(4, 'Oros'), c(10, 'Bastos'), c(11, 'Bastos'),
  c(2, 'Espadas'), c(7, 'Copas'), c(10, 'Copas'), c(1, 'Copas'),
];
const oppB = [
  c(2, 'Oros'), c(2, 'Bastos'), c(3, 'Bastos'),
  c(4, 'Bastos'), c(7, 'Espadas'), c(10, 'Espadas'), c(11, 'Espadas'),
];
const emptySeat = [];

test('2-seat hand: one layoff pass, first Done counts, no second round', () => {
  const lo = L.openPastCloser(L.beginLayoff([cleanCloser, oppA], 0, [0, 1]), { manualCloser: true });
  assert.strictEqual(lo.layoffTurns, 1);
  assert.strictEqual(L.layoffTurnsFor(lo), 1);
  assert.strictEqual(L.currentPlayer(lo), 1);
  const r = L.declareReady(lo);
  assert.strictEqual(r.scoredPlayer, 1, 'Done counts the opponent at once');
  assert.notStrictEqual(lo.scores[1], null);
  assert.strictEqual(lo.phase, 'done', 'no second-round wait');
  assert.strictEqual(L.currentPlayer(lo), null);
});

test('2-seat leftover close: opponent is counted, closer still gets the last word', () => {
  const lo = L.openPastCloser(
    L.beginLayoff([leftoverCloser, oppA], 0, [0, 1], {
      ok: true, kind: 'leftover',
      melds: [leftoverCloser.slice(0, 3), leftoverCloser.slice(3, 6)],
      leftovers: [leftoverCloser[6]],
    }),
    { manualCloser: true },
  );
  assert.strictEqual(lo.layoffTurns, 1);
  assert.strictEqual(L.currentPlayer(lo), 1);
  const first = L.declareReady(lo);
  assert.strictEqual(first.scoredPlayer, 1);
  assert.strictEqual(lo.phase, 'layoff', 'closer still has the last word');
  assert.strictEqual(L.currentPlayer(lo), 0);
  L.declareReady(lo);
  assert.strictEqual(lo.phase, 'done');
  assert.strictEqual(lo.scores[0], 3);
});

test('4-player match reduced to 2 active seats: one pass, same as a 2-seat game', () => {
  const hands = [cleanCloser, emptySeat, oppA, emptySeat];
  const lo = L.openPastCloser(L.beginLayoff(hands, 0, [0, 2]), { manualCloser: true });
  assert.deepStrictEqual(lo.order, [0, 2]);
  assert.strictEqual(lo.layoffTurns, 1);
  assert.strictEqual(L.layoffTurnsFor(lo), 1);
  assert.strictEqual(L.currentPlayer(lo), 2);
  const r = L.declareReady(lo);
  assert.strictEqual(r.scoredPlayer, 2);
  assert.strictEqual(lo.phase, 'done');
});

test('3-player match reduced to 2 active seats: one pass', () => {
  const lo = L.openPastCloser(
    L.beginLayoff([cleanCloser, emptySeat, oppA], 0, [0, 2]),
    { manualCloser: true },
  );
  assert.strictEqual(lo.order.length, 2);
  assert.strictEqual(L.layoffTurnsFor(lo), 1);
  L.declareReady(lo);
  assert.strictEqual(lo.phase, 'done');
});

test('3-player hand: first Done still waits for the second round', () => {
  const lo = L.openPastCloser(
    L.beginLayoff([cleanCloser, oppA, oppB], 0, [0, 1, 2]),
    { manualCloser: true },
  );
  assert.strictEqual(lo.layoffTurns, 2);
  assert.strictEqual(L.layoffTurnsFor(lo), 2);
  assert.strictEqual(L.currentPlayer(lo), 1);
  const first = L.declareReady(lo);
  assert.strictEqual(first.passed, 1, 'player 1 waits for the second round');
  assert.strictEqual(lo.scores[1], null);
  assert.strictEqual(L.currentPlayer(lo), 2, 'the other opponent still lays off');
  L.declareReady(lo);
  assert.strictEqual(lo.scores[2], null);
  assert.strictEqual(L.currentPlayer(lo), 1, 'second round comes back');
  L.declareReady(lo);
  L.declareReady(lo);
  assert.strictEqual(lo.phase, 'done');
});

test('client: last-turn button is Ready / Listo; first of two stays Done — one more round', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(app, /ready: 'Ready — score my hand'/);
  assert.match(app, /ready: 'Listo — contadme'/);
  assert.match(app, /doneRound: 'Done — one more round'/);
  assert.match(app, /doneRound: 'Hecho — otra vuelta'/);
  assert.match(app, /lo\.yourLastTurn === false \? t\('doneRound'\) : t\('ready'\)/);
});

// ---------------------------------------------------------------- HTTP

const { createServer, rooms } = require('../server');
let server;
let base;
const api = (method, p, body) => fetch(base + p, {
  method,
  headers: body ? { 'Content-Type': 'application/json' } : {},
  body: body ? JSON.stringify(body) : undefined,
}).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
const state = (code, seat) => api('GET', `/api/state?code=${code}&seat=${seat}`).then((r) => r.json);
const rig = (code, seat, cardIds) => api('POST', '/api/test/rig', { code, seat, cardIds });

const CLEAN8 = ['4-Copas-0', '5-Copas-0', '6-Copas-0', '7-Copas-0', '11-Oros-0', '11-Espadas-0', '11-Bastos-0', '12-Copas-0'];
const CLEAN_MELDS = [['4-Copas-0', '5-Copas-0', '6-Copas-0', '7-Copas-0'], ['11-Oros-0', '11-Espadas-0', '11-Bastos-0']];
const JUNK7 = ['2-Copas-0', '5-Espadas-0', '7-Bastos-0', '10-Oros-0', '12-Copas-1', '11-Bastos-1', '4-Espadas-0'];

test.before(async () => {
  process.env.CHINCHON_TEST_HOOKS = '1';
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => {
  delete process.env.CHINCHON_TEST_HOOKS;
  if (server) server.close();
});

async function twoHumansAtDiscard() {
  const { json: a } = await api('POST', '/api/room/new', { mode: 'multi', name: 'Dan' });
  const { json: b } = await api('POST', '/api/room/join', { code: a.code, name: 'Ana' });
  await api('POST', '/api/room/start', { code: a.code, seat: a.seatId });
  const seats = [a.seatId, b.seatId];
  for (const s of seats) {
    const v = await state(a.code, s);
    if (v.isYourTurn && v.phase === 'draw') {
      await api('POST', '/api/draw', { code: a.code, seat: s, from: 'stock' });
      return { code: a.code, me: s, other: seats.find((x) => x !== s) };
    }
  }
  throw new Error('nobody on turn');
}

test('HTTP 2-player multiplayer: first turn is last, Done scores the hand', async () => {
  const { code, me, other } = await twoHumansAtDiscard();
  await rig(code, me, CLEAN8);
  await rig(code, other, JUNK7);
  const closed = await api('POST', '/api/discard', {
    code, seat: me, cardId: '12-Copas-0', close: true, melds: CLEAN_MELDS,
  });
  assert.strictEqual(closed.status, 200);
  const ov = await state(code, other);
  assert.strictEqual(ov.phase, 'layoff');
  assert.strictEqual(ov.layoff.isYourTurn, true);
  assert.strictEqual(ov.layoff.yourLastTurn, true, 'no second-round wait in a 2-player hand');
  const done = await api('POST', '/api/layoff/ready', { code, seat: other });
  assert.strictEqual(done.status, 200);
  assert.notStrictEqual(done.json.phase, 'layoff', 'Done ends the lay-off and scores');
  const after = await state(code, other);
  assert.notStrictEqual(after.phase, 'layoff');
});

test('HTTP solo vs 1 bot: human layoff turn is the last turn', async () => {
  const created = await api('POST', '/api/room/new', { mode: 'solo', name: 'SoloDan', bots: 1 });
  assert.ok(created.json.code);
  const code = created.json.code;
  const me = created.json.seatId;
  const room = rooms.get(code);
  // Drive to a human close: rig a clean hand and close if it is our discard,
  // otherwise keep drawing/discarding until we can, with a small guard.
  for (let i = 0; i < 40; i++) {
    const v = await state(code, me);
    if (v.phase === 'layoff') break;
    if (v.phase === 'draw' && v.isYourTurn) {
      await api('POST', '/api/draw', { code, seat: me, from: 'stock' });
      continue;
    }
    if (v.phase === 'discard' && v.isYourTurn) {
      await rig(code, me, CLEAN8);
      const now = await state(code, me);
      if (now.canClose) {
        const closed = await api('POST', '/api/discard', {
          code, seat: me, cardId: '12-Copas-0', close: true, melds: CLEAN_MELDS,
        });
        assert.strictEqual(closed.status, 200);
        break;
      }
      const card = now.yourHand.find((x) => x.id !== '12-Copas-0') || now.yourHand[0];
      await api('POST', '/api/discard', { code, seat: me, cardId: card.id });
    }
  }
  // Bot may close first; play ready until we see a human layoff or the round ends.
  for (let i = 0; i < 20; i++) {
    const v = await state(code, me);
    if (v.phase !== 'layoff') break;
    if (v.layoff && v.layoff.isYourTurn) {
      assert.strictEqual(v.layoff.yourLastTurn, true, 'solo vs 1 bot: no second-round button');
      const done = await api('POST', '/api/layoff/ready', { code, seat: me });
      assert.strictEqual(done.status, 200);
      assert.notStrictEqual((await state(code, me)).phase, 'layoff');
      rooms.delete(code);
      return;
    }
  }
  const end = await state(code, me);
  assert.notStrictEqual(end.phase, 'layoff', 'bot finished a 2-player lay-off without stalling');
  rooms.delete(code);
});
