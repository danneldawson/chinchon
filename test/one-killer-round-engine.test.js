'use strict';

// One Killer Round (Dec 25, 2026): 1 round, only a 7-card Chinchon closes,
// and that close wins the match immediately. Winner 250 XP, everyone else 0.

const { test } = require('node:test');
const assert = require('node:assert');

const modes = require('../src/game-modes');
const { canClose, allCloseSplits, validateDeclaredClose } = require('../src/scoring');
const { createMatch, applyRound, playRound } = require('../src/match');
const { startRound, discardCard, closeOptions, drawFromStock, topOfDiscard } = require('../src/turn');
const { resolveRound } = require('../src/layoff');
const { beginLayoff } = require('../src/layoff-interactive');
const bot = require('../src/bot');
const xp = require('../src/xp');

const MODE = 'oneKillerRound';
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
const meldHand = () => [
  c(1, 'Bastos'), c(2, 'Bastos'), c(3, 'Bastos'),
  c(12, 'Oros'), c(12, 'Espadas'), c(12, 'Bastos'),
  c(7, 'Espadas'),
];

test('One Killer Round is a fourth mode with EN/ES labels and a short description', () => {
  assert.strictEqual(modes.ONE_KILLER_ROUND, 'oneKillerRound');
  assert.strictEqual(modes.normalize('oneKillerRound'), 'oneKillerRound');
  assert.strictEqual(modes.normalize('killer'), 'classic');
  assert.strictEqual(modes.isOneKillerRound('oneKillerRound'), true);
  assert.strictEqual(modes.isChinchonMode('oneKillerRound'), false);
  assert.strictEqual(modes.labels('oneKillerRound').en, 'One Killer Round');
  assert.strictEqual(modes.labels('oneKillerRound').es, 'Ronda Mortal');
  assert.match(modes.descriptions('oneKillerRound').en, /1 round/);
  assert.match(modes.descriptions('oneKillerRound').en, /250 XP/);
  assert.match(modes.descriptions('oneKillerRound').es, /1 ronda/);
  assert.match(modes.descriptions('oneKillerRound').es, /250 XP/);
  assert.strictEqual(createMatch(['A', 'B'], MODE).gameMode, MODE);
});

test('One Killer Round uses the Chinchon-mode close gate', () => {
  assert.strictEqual(modes.closeRequiresChinchon(MODE), true);
  assert.strictEqual(modes.closeAlwaysAvailable(MODE), true);
  assert.strictEqual(modes.falseCloseUntilRoundEnd(MODE), true);
  assert.strictEqual(modes.falseCloseOnBadConfirm(MODE), true);
  assert.strictEqual(modes.allowLayoffs(MODE), false);
  assert.strictEqual(modes.layoffTurns(MODE), 1);
  assert.strictEqual(modes.chinchonWinsMatch(MODE), true);
  assert.strictEqual(modes.lastTwoTiebreak(MODE), false);
});

test('only a 7-card Chinchon closes; a -10 or leftover hand is not a close', () => {
  assert.ok(canClose(chinchonHand(), null, MODE).ok);
  assert.strictEqual(canClose(chinchonHand(), null, MODE).reason, 'chinchon');
  assert.ok(!canClose(cleanHand(), null, MODE).ok);
  assert.ok(!canClose(leftoverHand(), null, MODE).ok);
  assert.strictEqual(allCloseSplits(cleanHand(), null, MODE).length, 0);
  const declaredChin = validateDeclaredClose(chinchonHand(), [chinchonHand()], null, MODE);
  assert.ok(declaredChin.ok);
  const declaredClean = validateDeclaredClose(cleanHand(), [cleanHand().slice(0, 4), cleanHand().slice(4)], null, MODE);
  assert.ok(!declaredClean.ok);
});

test('a valid Chinchon close ends the match in 1 round', () => {
  const resolved = resolveRound([chinchonHand(), junkHand()], 0, [0, 1], [chinchonHand()], MODE);
  assert.ok(resolved.valid);
  assert.strictEqual(resolved.chinchon, true);
  assert.strictEqual(resolved.gameOver, true);
  assert.strictEqual(resolved.winner, 0);

  const lo = beginLayoff([chinchonHand(), junkHand()], 0, [0, 1], {
    ok: true, kind: 'chinchon', melds: [chinchonHand()], leftovers: [],
  }, MODE);
  assert.strictEqual(lo.gameOver, true);
  assert.strictEqual(lo.chinchon, true);
  assert.strictEqual(lo.winner, 0);

  const match = createMatch(['Ana', 'Beto'], MODE);
  const played = playRound(match, [chinchonHand(), meldHand()], 0);
  assert.ok(played.result.valid);
  assert.strictEqual(match.gameOver, true);
  assert.strictEqual(match.winner, 0);
  assert.strictEqual(match.chinchonWinner, true);
  assert.strictEqual(match.round, 1);
});

test('a non-Chinchon close is a false close and the round continues', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = MODE;
  state.phase = 'discard';
  state.turn = 0;
  const kept = cleanHand();
  const thrown = c(12, 'Copas');
  state.hands[0] = [...kept, thrown];
  const verdict = validateDeclaredClose(kept, [kept.slice(0, 4), kept.slice(4)], null, MODE);
  const res = discardCard(state, thrown, true, verdict);
  assert.ok(res.falseClose);
  assert.strictEqual(state.phase, 'draw');
  assert.ok(state.falseClose && state.falseClose.untilRoundEnd);
});

test('empty stock reshuffles and the round continues until a Chinchon', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = MODE;
  state.discard = [...state.stock, ...state.discard];
  state.stock = [];
  const topId = topOfDiscard(state).id;
  state.phase = 'draw';
  const draw = drawFromStock(state, () => 0.2);
  assert.ok(draw.ok);
  assert.strictEqual(draw.reshuffled, true);
  assert.strictEqual(state.phase, 'discard');
  assert.strictEqual(topOfDiscard(state).id, topId);
});

test('bots in One Killer Round close only on a valid Chinchon', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = MODE;
  state.phase = 'discard';
  state.turn = 0;
  state.hands[0] = [...cleanHand(), c(12, 'Copas')];
  assert.strictEqual(closeOptions(state).length, 0);
  assert.strictEqual(bot.chooseTurn(state, 'aggressive').close, false);

  state.hands[0] = [...chinchonHand(), c(12, 'Copas')];
  assert.ok(closeOptions(state).length > 0);
  assert.strictEqual(bot.chooseTurn(state, 'cautious').close, true);
});

test('XP: winner 250, everyone else 0', () => {
  assert.strictEqual(xp.XP_WIN_KILLER, 250);
  assert.strictEqual(xp.XP_FINISH_KILLER, 0);
  assert.deepStrictEqual(xp.amountsFor(MODE), { finish: 0, win: 250, chinchon: 250 });
  const match = {
    gameOver: true, winner: 0, chinchonWinner: true, gameMode: MODE,
    players: [{}, {}, {}],
  };
  const seats = [{ accountId: 'a' }, { accountId: 'b' }, { accountId: 'c' }];
  assert.deepStrictEqual(
    xp.matchAwards(match, seats).map((a) => [a.accountId, a.xp, a.reason]),
    [['a', 250, 'win']],
  );
  assert.strictEqual(xp.gainForMatch(match, true), 250);
  assert.strictEqual(xp.gainForMatch(match, false), 0);
});

test('Classic Chinchon still wins the match; Chinchon mode still continues', () => {
  const classic = createMatch(['Ana', 'Beto'], 'classic');
  applyRound(classic, { valid: true, chinchon: true, winner: 0, closerIndex: 0, scores: [0, 0] });
  assert.strictEqual(classic.gameOver, true);
  assert.strictEqual(classic.chinchonWinner, true);

  const chin = createMatch(['Ana', 'Beto'], 'chinchon');
  applyRound(chin, { valid: true, chinchon: true, winner: 0, closerIndex: 0, scores: [0, 7] });
  assert.strictEqual(chin.gameOver, false);
  assert.strictEqual(chin.chinchonWinner, false);
});
