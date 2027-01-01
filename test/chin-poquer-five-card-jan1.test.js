'use strict';

// Chin-Poquer 5-card variant: deal, close, leftover, top hand, wilds, 7-card default.

const { test } = require('node:test');
const assert = require('node:assert');
const poker = require('../src/poker');
const turn = require('../src/turn');
const scoring = require('../src/scoring');

const c = (rank, suit, deckId = 0) => ({ rank, suit, deckId, id: `${rank}-${suit}-${deckId}` });

test('5-card deal gives each active seat 5 cards and 7 stays the default', () => {
  const five = turn.startRound(2, () => 0.2, null, null, 5);
  assert.strictEqual(five.handSize, 5);
  assert.strictEqual(five.hands[0].length, 5);
  assert.strictEqual(five.hands[1].length, 5);
  const seven = turn.startRound(2, () => 0.2);
  assert.strictEqual(seven.handSize, 7);
  assert.strictEqual(seven.hands[0].length, 7);
  const run = poker.createRun(2);
  assert.strictEqual(run.handSize, 7);
  assert.strictEqual(poker.createRun(2, 5).handSize, 5);
  assert.strictEqual(poker.normalizeHandSize(9), 7);
});

test('a 5-card close needs a meld of 3; leftovers are the other cards', () => {
  const legal = [c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(12, 'Oros'), c(2, 'Bastos')];
  const check = poker.canCloseFive(legal);
  assert.strictEqual(check.ok, true);
  assert.strictEqual(check.split.leftovers.length, 2);
  assert.strictEqual(poker.handScore(legal, 5).deadwood, 12);

  const illegal = [c(2, 'Oros'), c(4, 'Copas'), c(6, 'Espadas'), c(10, 'Bastos'), c(12, 'Copas')];
  assert.strictEqual(poker.canCloseFive(illegal).ok, false);
  assert.strictEqual(poker.canCloseFive(legal.slice(0, 4)).ok, false);
});

test('showdown leftover counts the two unmelded cards, and the wild scores 0', () => {
  const run = poker.createRun(2, 5);
  poker.startHand(run, 0);
  poker.applyBet(run, run.toAct, 'check');
  poker.applyBet(run, run.toAct, 'check');
  const low = [c(3, 'Espadas'), c(4, 'Espadas'), c(5, 'Espadas'), c(1, 'Oros'), c(2, 'Bastos')];
  const high = [c(6, 'Copas'), c(7, 'Copas'), c(10, 'Copas'), c(12, 'Bastos'), c(11, 'Oros')];
  assert.strictEqual(poker.handScore(low, 5).deadwood, 2);
  assert.strictEqual(poker.handScore(high, 5).deadwood, 20);
  const result = poker.showdown(run, [low, high]);
  assert.deepStrictEqual(result.winners, [0]);
  assert.strictEqual(run.chips[0], 1050);
  assert.strictEqual(run.chips[1], 950);
});

test('a 5-card suited run beats a close with a lower leftover', () => {
  const run = poker.createRun(2, 5);
  poker.startHand(run, 0);
  poker.applyBet(run, run.toAct, 'check');
  poker.applyBet(run, run.toAct, 'check');
  const top = [c(3, 'Bastos'), c(4, 'Bastos'), c(5, 'Bastos'), c(6, 'Bastos'), c(7, 'Bastos')];
  const lowLeftover = [c(10, 'Copas'), c(10, 'Espadas'), c(10, 'Bastos'), c(1, 'Copas'), c(1, 'Espadas')];
  assert.strictEqual(poker.isFiveCardChinchon(top), true);
  assert.strictEqual(poker.handScore(lowLeftover, 5).deadwood, 2);
  assert.strictEqual(poker.handScore(lowLeftover, 5).chinchon, false);
  const result = poker.showdown(run, [lowLeftover, top]);
  assert.deepStrictEqual(result.winners, [1]);
});

test('one substitute wild may complete a 5-card run; two substitute wilds may not', () => {
  const oneWild = [c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas'), c(1, 'Oros', 0)];
  assert.strictEqual(poker.isFiveCardChinchon(oneWild), true);
  const naturalOros = [c(1, 'Oros', 0), c(2, 'Oros'), c(3, 'Oros'), c(4, 'Oros'), c(5, 'Oros')];
  assert.strictEqual(poker.isFiveCardChinchon(naturalOros), true);
  const twoWilds = [c(4, 'Copas'), c(6, 'Copas'), c(7, 'Copas'), c(1, 'Oros', 0), c(1, 'Oros', 1)];
  assert.strictEqual(poker.isFiveCardChinchon(twoWilds), false);
  const fiveKind = [c(8, 'Oros'), c(8, 'Copas'), c(8, 'Espadas'), c(8, 'Bastos'), c(8, 'Oros', 1)];
  assert.strictEqual(poker.canCloseFive(fiveKind).ok, true);
  assert.strictEqual(poker.isFiveCardChinchon(fiveKind), false);
});

test('7-card Chin-Poquer scoring and Classic close stay unchanged', () => {
  const chinchon = [c(1, 'Copas'), c(2, 'Copas'), c(3, 'Copas'), c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas')];
  assert.strictEqual(scoring.isChinchon(chinchon), true);
  assert.strictEqual(poker.handScore(chinchon, 7).chinchon, true);
  const close = [c(4, 'Oros'), c(5, 'Oros'), c(6, 'Oros'), c(7, 'Oros'), c(10, 'Copas'), c(10, 'Espadas'), c(10, 'Bastos')];
  assert.strictEqual(scoring.canClose(close).ok, true);
  const run = poker.createRun(2);
  assert.strictEqual(run.handSize, 7);
  poker.startHand(run, 0);
  poker.applyBet(run, run.toAct, 'check');
  poker.applyBet(run, run.toAct, 'check');
  const other = [c(2, 'Oros'), c(3, 'Copas'), c(5, 'Espadas'), c(7, 'Bastos'), c(10, 'Oros'), c(11, 'Copas'), c(12, 'Espadas')];
  const result = poker.showdown(run, [close, other]);
  assert.ok(result.winners.includes(0));
});

test('declared 5-card close accepts a laid meld and rejects a hand with no meld', () => {
  const kept = [c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(12, 'Oros'), c(2, 'Bastos')];
  const ok = poker.validateFiveClose(kept, [[kept[0], kept[1], kept[2]]]);
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.score, 12);
  const bad = poker.validateFiveClose(kept, [[kept[0], kept[3], kept[4]]]);
  assert.strictEqual(bad.ok, false);
});
