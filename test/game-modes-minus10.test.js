'use strict';

// Game modes (Dec 19, 2026): Classic stays the default; Minus 10 only closes
// on a clean -10, a 7-card meld is a -10 close (not an instant win), out at
// 51, win at -50, false close exposes the hand for the rest of the round.

const { test } = require('node:test');
const assert = require('node:assert');

const modes = require('../src/game-modes');
const { canClose, allCloseSplits, validateDeclaredClose, isChinchon } = require('../src/scoring');
const { createMatch, applyRound, isEliminated } = require('../src/match');
const { startRound, startNextRound, discardCard, closeOptions, drawFromStock } = require('../src/turn');
const { resolveRound } = require('../src/layoff');
const { beginLayoff } = require('../src/layoff-interactive');
const bot = require('../src/bot');

const c = (rank, suit, deckId = 0) => ({ rank, suit, deckId, id: `${rank}-${suit}-${deckId}` });

const cleanHand = () => [
  c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas'),
  c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
];
const leftoverHand = () => [
  c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
  c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
  c(2, 'Bastos'),
];
const chinchonHand = () => [
  c(1, 'Bastos'), c(2, 'Bastos'), c(3, 'Bastos'), c(4, 'Bastos'),
  c(5, 'Bastos'), c(6, 'Bastos'), c(7, 'Bastos'),
];
const junkHand = () => [
  c(2, 'Copas'), c(5, 'Espadas'), c(7, 'Bastos'),
  c(10, 'Oros'), c(12, 'Copas'), c(11, 'Bastos'), c(4, 'Espadas'),
];

test('Classic is the default mode; unknown values fall back to Classic', () => {
  assert.strictEqual(modes.normalize(undefined), 'classic');
  assert.strictEqual(modes.normalize('classic'), 'classic');
  assert.strictEqual(modes.normalize('minus10'), 'minus10');
  assert.strictEqual(modes.normalize('nope'), 'classic');
  assert.strictEqual(createMatch(['A', 'B']).gameMode, 'classic');
  assert.strictEqual(modes.labels('classic').en, 'Classic');
  assert.strictEqual(modes.labels('classic').es, 'Clasico');
  assert.strictEqual(modes.labels('minus10').en, 'Minus 10');
  assert.strictEqual(modes.labels('minus10').es, 'Menos 10');
});

test('Classic close rules are unchanged: leftover <=5, chinchon, out at 101, floor -50 does not win', () => {
  assert.ok(canClose(cleanHand()).ok);
  assert.strictEqual(canClose(cleanHand()).score, -10);
  assert.ok(canClose(leftoverHand()).ok);
  assert.strictEqual(canClose(leftoverHand()).reason, 'closed with leftover');
  assert.strictEqual(canClose(chinchonHand()).reason, 'chinchon');
  assert.ok(!isEliminated(100));
  assert.ok(isEliminated(101));

  const match = createMatch(['Ana', 'Beto']);
  match.players[0].total = -45;
  applyRound(match, { valid: true, chinchon: false, scores: [-10, 12] });
  assert.strictEqual(match.players[0].total, -50);
  assert.strictEqual(match.gameOver, false, 'Classic does not win at -50');
});

test('Minus 10: only a clean -10 close is legal; leftover closes are refused', () => {
  assert.ok(canClose(cleanHand(), null, 'minus10').ok);
  assert.strictEqual(canClose(cleanHand(), null, 'minus10').score, -10);
  assert.ok(!canClose(leftoverHand(), null, 'minus10').ok);
  assert.strictEqual(allCloseSplits(leftoverHand(), null, 'minus10').length, 0);
  const declared = validateDeclaredClose(leftoverHand(), [
    leftoverHand().slice(0, 3), leftoverHand().slice(3, 6),
  ], null, 'minus10');
  assert.ok(!declared.ok);
});

test('Minus 10: a 7-card Chinchon scores -10 and does not win the match on the spot', () => {
  assert.ok(isChinchon(chinchonHand()));
  const close = canClose(chinchonHand(), null, 'minus10');
  assert.ok(close.ok);
  assert.strictEqual(close.reason, 'chinchon');
  assert.strictEqual(close.score, -10);
  const declared = validateDeclaredClose(chinchonHand(), [chinchonHand()], null, 'minus10');
  assert.ok(declared.ok);
  assert.strictEqual(declared.kind, 'chinchon');
  assert.strictEqual(declared.score, -10);

  const resolved = resolveRound([chinchonHand(), junkHand()], 0, [0, 1], null, 'minus10');
  assert.ok(resolved.valid);
  assert.strictEqual(resolved.chinchon, false);
  assert.strictEqual(resolved.gameOver, false);
  assert.strictEqual(resolved.scores[0], -10);

  const lo = beginLayoff([chinchonHand(), junkHand()], 0, [0, 1], { ok: true, kind: 'chinchon', melds: [chinchonHand()], leftovers: [] }, 'minus10');
  assert.ok(lo.valid);
  assert.strictEqual(lo.chinchon, false);
  assert.strictEqual(lo.phase, 'layoff');
  assert.ok(lo.locked.every(Boolean), 'a -10 close still locks the closer melds (R42)');

  const match = createMatch(['Ana', 'Beto'], 'minus10');
  applyRound(match, { valid: true, chinchon: true, winner: 0, closerIndex: 0, scores: [-10, 20] });
  assert.strictEqual(match.gameOver, false);
  assert.strictEqual(match.chinchonWinner, false);
  assert.strictEqual(match.players[0].total, -10);
});

test('Minus 10: hitting -50 or lower wins immediately', () => {
  const match = createMatch(['Ana', 'Beto'], 'minus10');
  match.players[0].total = -40;
  applyRound(match, { valid: true, chinchon: false, scores: [-10, 8] });
  assert.strictEqual(match.players[0].total, -50);
  assert.strictEqual(match.gameOver, true);
  assert.strictEqual(match.winner, 0);
});

test('Minus 10: 51 or more is out for good; 50 survives; no re-entry', () => {
  assert.ok(!isEliminated(50, 'minus10'));
  assert.ok(isEliminated(51, 'minus10'));
  const match = createMatch(['Ana', 'Beto', 'Cami'], 'minus10');
  match.players[1].total = 45;
  applyRound(match, { valid: true, chinchon: false, scores: [4, 6, 3] });
  assert.strictEqual(match.players[1].total, 51);
  assert.strictEqual(match.players[1].out, true);
  applyRound(match, { valid: true, chinchon: false, scores: [-10, 0, 5] });
  assert.strictEqual(match.players[1].out, true, 'no re-entry');
});

test('Minus 10: last player standing still wins if everyone else is out', () => {
  const match = createMatch(['Ana', 'Beto'], 'minus10');
  match.players[1].total = 50;
  applyRound(match, { valid: true, chinchon: false, scores: [3, 1] });
  assert.strictEqual(match.players[1].out, true);
  assert.strictEqual(match.gameOver, true);
  assert.strictEqual(match.winner, 0);
});

test('Minus 10 false close: discard lands, hand exposed, round continues, exposure lasts the round', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = 'minus10';
  state.phase = 'discard';
  state.turn = 0;
  const junk = junkHand();
  const thrown = c(12, 'Espadas');
  state.hands[0] = [...junk, thrown];
  const topBefore = state.discard[state.discard.length - 1];
  const res = discardCard(state, thrown, true);
  assert.ok(res.falseClose);
  assert.strictEqual(state.discard[state.discard.length - 1].id, thrown.id);
  assert.notStrictEqual(state.discard[state.discard.length - 1].id, topBefore && topBefore.id);
  assert.strictEqual(state.phase, 'draw');
  assert.strictEqual(state.turn, 1);
  assert.ok(state.falseClose);
  assert.strictEqual(state.falseClose.seat, 0);
  assert.strictEqual(state.falseClose.untilRoundEnd, true);
  assert.deepStrictEqual(state.falseClose.hand.map((x) => x.id).sort(), junk.map((x) => x.id).sort());

  // Opponent plays a full turn; exposure stays.
  drawFromStock(state);
  discardCard(state, state.hands[1][0], false);
  assert.ok(state.falseClose, 'still exposed after the other player');

  // False-closer draws and discards again: Minus 10 keeps the hand up.
  drawFromStock(state);
  discardCard(state, state.hands[0].find((x) => junk.some((j) => j.id === x.id)) || state.hands[0][0], false);
  assert.ok(state.falseClose, 'Minus 10 exposure lasts the rest of the round');

  const next = startNextRound(state, 2, () => 0.4, [0, 1]);
  assert.ok(!next.falseClose, 'exposure clears when the next round starts');
  assert.strictEqual(next.gameMode, 'minus10');
});

test('Classic false close still clears after the closer discards again', () => {
  const state = startRound(2, () => 0.5);
  state.phase = 'discard';
  state.turn = 0;
  const junk = junkHand();
  const thrown = c(12, 'Espadas');
  state.hands[0] = [...junk, thrown];
  discardCard(state, thrown, true);
  assert.ok(state.falseClose);
  assert.ok(!state.falseClose.untilRoundEnd);
  drawFromStock(state);
  discardCard(state, state.hands[1][0], false);
  drawFromStock(state);
  discardCard(state, state.hands[0][0], false);
  assert.strictEqual(state.falseClose, null);
});

test('Minus 10 valid -10 close still ends the round', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = 'minus10';
  state.phase = 'discard';
  state.turn = 0;
  const kept = cleanHand();
  const thrown = c(12, 'Copas');
  state.hands[0] = [...kept, thrown];
  const groups = [kept.slice(0, 4), kept.slice(4)];
  const verdict = validateDeclaredClose(kept, groups, null, 'minus10');
  const res = discardCard(state, thrown, true, verdict);
  assert.ok(res.closed);
  assert.strictEqual(state.phase, 'closed');
  assert.strictEqual(state.falseClose, null);
});

test('bots follow Minus 10: they only close on a clean -10, never a leftover', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = 'minus10';
  state.phase = 'discard';
  state.turn = 0;
  state.hands[0] = [...leftoverHand(), c(12, 'Copas')];
  const leftoverOpts = closeOptions(state);
  assert.strictEqual(leftoverOpts.length, 0, 'a leftover close is not offered in Minus 10');
  const hold = bot.chooseTurn(state, 'aggressive');
  assert.strictEqual(hold.close, false);

  state.hands[0] = [...cleanHand(), c(12, 'Copas')];
  const cleanOpts = closeOptions(state);
  assert.ok(cleanOpts.length > 0);
  const dump = bot.chooseTurn(state, 'cautious');
  assert.strictEqual(dump.close, true);

  state.hands[0] = [...chinchonHand(), c(12, 'Copas')];
  const chin = bot.chooseTurn(state, 'cautious');
  assert.strictEqual(chin.close, true, 'bots close a 7-card meld as a -10 in Minus 10');
});
