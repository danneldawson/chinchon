'use strict';
// Dec 9, 2026 (Dannel): "make sure it accounts for my -10". Every applied round
// is logged on the match and served as roundHistory; a seatless state request
// sees no private cards.
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/layoff-interactive');
const { applyRound, createMatch } = require('../src/match');
const { rooms, _internals } = require('../server');
// These games are 3-player solo games: allow 2 bots (Dec 14, 2026: solo is 1 bot
// unless the player has the 'more-bots' unlock).
require('../src/host-limits').canMoreBots = () => true;
const { createRoom, serialize, finishLayoff } = _internals;

const c = (r, s) => ({ rank: r, suit: s, deckId: 0, id: `${r}-${s}-0` });
// 1-2-3 de oros + four 5s: a clean -10 close.
const closer = [c(1, 'Oros'), c(2, 'Oros'), c(3, 'Oros'), c(5, 'Copas'), c(5, 'Espadas'), c(5, 'Oros'), c(5, 'Bastos')];
const bot = [c(10, 'Copas'), c(2, 'Espadas'), c(7, 'Oros'), c(10, 'Oros'), c(4, 'Copas'), c(11, 'Bastos'), c(3, 'Espadas')];
const bot2 = [c(12, 'Copas'), c(6, 'Espadas'), c(7, 'Copas'), c(9, 'Oros'), c(4, 'Espadas'), c(11, 'Copas'), c(1, 'Bastos')];

test('applyRound logs each round: points, closer and running totals', () => {
  const m = createMatch(['A', 'B', 'C']);
  m.players[0].total = 22;
  applyRound(m, { valid: true, chinchon: false, closerIndex: 0, scores: [-10, 18, 25] });
  applyRound(m, { valid: true, chinchon: false, closerIndex: 1, scores: [7, 3, 0] });
  assert.strictEqual(m.history.length, 2);
  assert.deepStrictEqual(m.history[0], { round: 1, closer: 0, chinchon: false, scores: [-10, 18, 25], totals: [12, 18, 25] });
  assert.deepStrictEqual(m.history[1].totals, [19, 21, 25]);
});

test('an old saved match with no history starts one on its next round', () => {
  const m = createMatch(['A', 'B']);
  delete m.history;
  applyRound(m, { valid: true, scores: [4, 9] });
  assert.strictEqual(m.history.length, 1);
  assert.strictEqual(m.history[0].closer, null);
});

test('a -10 close through the real lay-off takes exactly 10 off and shows in roundHistory', () => {
  const room = createRoom({ mode: 'solo', bots: 2, name: 'Closer10' });
  room.match.players[0].total = 22;
  const lo = L.beginLayoff([closer, bot, bot2], 0, [0, 1, 2]);
  L.openPastCloser(lo);
  room.layoff = lo; room.state.phase = 'layoff';
  L.declareReady(lo); L.declareReady(lo);
  finishLayoff(room);
  assert.strictEqual(room.match.players[0].total, 12);
  const v = serialize(room, room.players[0].id);
  const last = v.roundHistory[v.roundHistory.length - 1];
  assert.strictEqual(last.closer, 0);
  assert.strictEqual(last.scores[0], -10);
  assert.strictEqual(last.totals[0], 12);
  rooms.delete(room.code);
});

test('no seat, or an unknown seat, sees no private cards', () => {
  const room = createRoom({ mode: 'solo', bots: 2, name: 'Private' });
  assert.ok(serialize(room, room.players[0].id).yourHand.length >= 7, 'the real seat sees its hand');
  for (const seat of [undefined, null, '', 'nobody']) {
    const v = serialize(room, seat);
    assert.deepStrictEqual(v.yourHand, [], `seat ${seat}: no hand`);
    assert.strictEqual(v.closeCards, null);
    assert.strictEqual(v.isYourTurn, false);
  }
  const lo = L.beginLayoff([closer, bot, bot2], 0, [0, 1, 2]);
  L.openPastCloser(lo);
  room.layoff = lo; room.state.phase = 'layoff';
  assert.deepStrictEqual(serialize(room, null).layoff.yourRemaining, []);
  rooms.delete(room.code);
});
