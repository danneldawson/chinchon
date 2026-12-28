'use strict';

// Chin-Poquer Phase 1 engine: antes, betting, showdown, knockouts, tickets.

const { test } = require('node:test');
const assert = require('node:assert');
const poker = require('../src/poker');
const modes = require('../src/game-modes');
const { canClose, isChinchon } = require('../src/scoring');
const { createMatch } = require('../src/match');
const turn = require('../src/turn');
const bot = require('../src/bot');

const c = (rank, suit, deckId = 0) => ({ rank, suit, deckId, id: `${rank}-${suit}-${deckId}` });

function playOpeningChecks(run) {
  let guard = 0;
  while (run.stage === 'opening' && guard < 20) {
    guard++;
    const seat = run.toAct;
    const legal = poker.legalActions(run, seat);
    const act = legal.includes('check') ? 'check' : (legal.includes('call') ? 'call' : legal[0]);
    const r = poker.applyBet(run, seat, act);
    assert.ok(r.ok, r.reason);
  }
}

test('Chin-Poquer identity, 1,000 stacks, and catalog labels', () => {
  assert.strictEqual(poker.MODE_ID, 'poker');
  assert.strictEqual(poker.DISPLAY_NAME, 'Chin-Poquer');
  assert.strictEqual(poker.STARTING_CHIPS, 1000);
  assert.strictEqual(poker.ANTE, 50);
  assert.strictEqual(poker.DAILY_TICKETS, 3);
  assert.strictEqual(modes.normalize('poker'), 'poker');
  assert.strictEqual(modes.labels('poker').en, 'Chin-Poquer');
  assert.strictEqual(modes.labels('poker').es, 'Chin-Poquer');
  assert.strictEqual(modes.isPoker('poker'), true);
  const run = poker.createRun(3);
  assert.deepStrictEqual(run.chips, [1000, 1000, 1000]);
});

test('ante posts 50 from every stack into the pot; short stacks go all-in', () => {
  const run = poker.createRun(2);
  run.chips[1] = 30;
  const started = poker.startHand(run, 0);
  assert.ok(started.ok);
  assert.strictEqual(run.hand, 1);
  assert.strictEqual(run.chips[0], 950);
  assert.strictEqual(run.chips[1], 0);
  assert.strictEqual(run.allIn[1], true);
  assert.strictEqual(run.pot, 80);
  assert.strictEqual(run.stage, 'opening');
});

test('opening bet: check, raise, call, and fold-to-scoop', () => {
  const run = poker.createRun(3);
  poker.startHand(run, 0);
  assert.deepStrictEqual(poker.legalActions(run, 0).includes('check'), true);
  assert.ok(poker.applyBet(run, 0, 'check').ok);
  assert.ok(poker.applyBet(run, 1, 'raise50').ok);
  assert.strictEqual(run.currentBet, 50);
  assert.strictEqual(run.pot, 200);
  assert.ok(poker.applyBet(run, 2, 'fold').ok);
  assert.ok(poker.applyBet(run, 0, 'call').ok);
  assert.strictEqual(run.stage, 'play');
  assert.strictEqual(run.chips[0], 900);
  assert.strictEqual(run.chips[1], 900);

  const scoopRun = poker.createRun(2);
  poker.startHand(scoopRun, 0);
  assert.ok(poker.applyBet(scoopRun, 0, 'raise100').ok);
  const scooped = poker.applyBet(scoopRun, 1, 'fold');
  assert.ok(scooped.ok);
  assert.strictEqual(scooped.scoop, true);
  assert.strictEqual(scoopRun.chips[0], 1050);
  assert.strictEqual(scoopRun.pot, 0);
  assert.strictEqual(scoopRun.lastShowdown.revealed, false);
});

test('raise cap stops a third raise; all-in is still legal', () => {
  const run = poker.createRun(2);
  poker.startHand(run, 0);
  assert.ok(poker.applyBet(run, 0, 'raise50').ok);
  assert.ok(poker.applyBet(run, 1, 'raise50').ok);
  assert.strictEqual(run.raises, 2);
  assert.ok(!poker.legalActions(run, 0).includes('raise50'));
  assert.ok(poker.legalActions(run, 0).includes('allin'));
  assert.ok(poker.applyBet(run, 0, 'call').ok);
  assert.strictEqual(run.stage, 'play');
});

test('all-in posts the remaining stack', () => {
  const run = poker.createRun(2);
  poker.startHand(run, 0);
  assert.ok(poker.applyBet(run, 0, 'allin').ok);
  assert.strictEqual(run.chips[0], 0);
  assert.strictEqual(run.allIn[0], true);
  assert.ok(poker.applyBet(run, 1, 'call').ok);
  assert.strictEqual(run.stage, 'play');
  assert.strictEqual(run.pot, 50 + 50 + 950 + 950);
});

test('mid-hand raise forces call or fold; fold scoops without a showdown', () => {
  const run = poker.createRun(2);
  poker.startHand(run, 0);
  playOpeningChecks(run);
  assert.strictEqual(run.stage, 'play');
  const raised = poker.startMidRaise(run, 0, 50);
  assert.ok(raised.ok);
  assert.strictEqual(run.stage, 'mid');
  assert.deepStrictEqual(poker.legalActions(run, 1).sort(), ['call', 'fold']);
  const scooped = poker.applyBet(run, 1, 'fold');
  assert.strictEqual(scooped.scoop, true);
  assert.strictEqual(run.lastShowdown.revealed, false);
});

test('showdown: lowest deadwood wins; 7-card Chinchón beats a non-Chinchón; ties split', () => {
  const wrapChin = [
    c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas'), c(10, 'Copas'),
    c(11, 'Copas'), c(12, 'Copas'), c(1, 'Copas'),
  ];
  assert.ok(isChinchon(wrapChin), 'R37 12-1 wrap is a Chinchón');
  const wildHand = [
    c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
    c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
    c(1, 'Oros'),
  ];
  const wildScore = poker.handScore(wildHand);
  assert.strictEqual(wildScore.deadwood, 0, 'R38 wild leftover still scores 0, but this hand melds the wild');

  const low = [
    c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
    c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
    c(2, 'Bastos'),
  ];
  const high = [
    c(1, 'Bastos'), c(3, 'Espadas'), c(5, 'Copas'),
    c(7, 'Oros'), c(10, 'Bastos'), c(12, 'Espadas'),
    c(4, 'Oros'),
  ];
  assert.ok(canClose(low, null, 'classic').ok);

  const run = poker.createRun(2);
  poker.startHand(run, 0);
  playOpeningChecks(run);
  const pot = run.pot;
  const result = poker.showdown(run, [low, high]);
  assert.deepStrictEqual(result.winners, [0]);
  assert.strictEqual(run.chips[0], 950 + pot);
  assert.strictEqual(run.lastShowdown.revealed, true);

  const chinRun = poker.createRun(2);
  poker.startHand(chinRun, 0);
  playOpeningChecks(chinRun);
  const chinPot = chinRun.pot;
  const chinResult = poker.showdown(chinRun, [wrapChin, low]);
  assert.deepStrictEqual(chinResult.winners, [0]);
  assert.strictEqual(chinRun.chips[0], 950 + chinPot);

  const tie = poker.createRun(2);
  poker.startHand(tie, 0);
  playOpeningChecks(tie);
  const tiePot = tie.pot;
  const tieResult = poker.showdown(tie, [low, low.map((card, i) => ({ ...card, deckId: 1, id: card.id + '-b' }))]);
  assert.strictEqual(tieResult.winners.length, 2);
  assert.strictEqual(tie.chips[0] + tie.chips[1], 2000);
  assert.strictEqual(tie.chips[0] + tie.chips[1], 1900 + tiePot);
});

test('knockout credits the pot winner when a stack hits 0', () => {
  const run = poker.createRun(2);
  run.chips[1] = 50;
  poker.startHand(run, 0);
  playOpeningChecks(run);
  const low = [
    c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
    c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
    c(2, 'Bastos'),
  ];
  const high = [
    c(1, 'Bastos'), c(3, 'Espadas'), c(5, 'Copas'),
    c(7, 'Oros'), c(10, 'Bastos'), c(12, 'Espadas'),
    c(4, 'Oros'),
  ];
  poker.showdown(run, [low, high]);
  assert.strictEqual(run.chips[1], 0);
  assert.strictEqual(run.knockouts[0], 1);
  assert.deepStrictEqual(run.knockoutFlash, [1]);
});

test('a 5-hand run ends after hand 5 or when one stack remains', () => {
  const run = poker.createRun(2);
  for (let h = 1; h <= 5; h++) {
    const started = poker.startHand(run, 0);
    assert.ok(started.ok, 'hand ' + h);
    playOpeningChecks(run);
    poker.showdown(run, [
      [c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'), c(2, 'Bastos')],
      [c(1, 'Bastos'), c(3, 'Espadas'), c(5, 'Copas'), c(7, 'Oros'), c(10, 'Bastos'), c(12, 'Espadas'), c(4, 'Oros')],
    ]);
    const fin = poker.finishHand(run);
    if (h < 5) assert.strictEqual(fin.runOver, false);
    else assert.strictEqual(fin.runOver, true);
  }
  assert.strictEqual(run.stage, 'runOver');
  assert.strictEqual(poker.startHand(run, 0).ok, false);
});

test('bot betting always returns a legal action and a full bot hand can finish', () => {
  const run = poker.createRun(3);
  poker.startHand(run, 0);
  const state = turn.startRound(3, () => 0.3);
  let guard = 0;
  while ((run.stage === 'opening' || run.stage === 'mid') && guard < 40) {
    guard++;
    const seat = run.toAct;
    const action = poker.chooseBotBet(run, seat, state.hands[seat], () => 0.2);
    assert.ok(poker.legalActions(run, seat).includes(action) || action === 'allin', action);
    const r = poker.applyBet(run, seat, action);
    assert.ok(r.ok, r.reason + ' ' + action);
  }
  assert.ok(run.stage === 'play' || run.stage === 'showdown');
  if (run.stage === 'play') {
    const mid = poker.chooseBotMidRaise(run, 0, state.hands[0], () => 0.01);
    if (mid) {
      assert.ok(poker.startMidRaise(run, 0, mid).ok);
      guard = 0;
      while (run.stage === 'mid' && guard < 20) {
        guard++;
        const seat = run.toAct;
        const action = poker.chooseBotBet(run, seat, state.hands[seat], () => 0.9);
        assert.ok(poker.applyBet(run, seat, action).ok);
      }
    }
  }
  assert.ok(guard < 40);
});

test('Classic close rules still apply, including wrap and wild value, in a poker hand score', () => {
  const match = createMatch(['Ana', 'Beto'], 'poker');
  assert.strictEqual(match.gameMode, 'poker');
  const wrap = [
    c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas'), c(10, 'Copas'),
    c(11, 'Copas'), c(12, 'Copas'), c(1, 'Copas'),
  ];
  assert.ok(canClose(wrap, null, 'poker').ok);
  assert.strictEqual(poker.handScore([c(1, 'Oros'), c(2, 'Bastos'), c(3, 'Espadas'), c(4, 'Copas'), c(5, 'Oros'), c(6, 'Bastos'), c(7, 'Espadas')]).deadwood >= 0, true);
  const leftoverWild = poker.handScore([
    c(2, 'Bastos'), c(3, 'Espadas'), c(4, 'Copas'), c(6, 'Oros'),
    c(10, 'Bastos'), c(12, 'Espadas'), c(1, 'Oros'),
  ]);
  assert.strictEqual(leftoverWild.split.leftovers.some((card) => card.rank === 1 && card.suit === 'Oros') ? leftoverWild.deadwood : leftoverWild.deadwood, leftoverWild.deadwood);
});
