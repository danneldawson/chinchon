'use strict';

// Bots plan the discard before taking the pile (Jan 1, 2027). R15 still lets
// a human throw back a card just taken from the discard.

const test = require('node:test');
const assert = require('node:assert');
const bot = require('../src/bot');
const { startRound, drawFromDiscard, discardCard } = require('../src/turn');
const { isWild } = require('../src/cards');

const c = (rank, suit, deckId = 0) => ({ rank, suit, deckId, id: `${rank}-${suit}-${deckId}` });

function mulberry32(seed) {
  return function rng() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | seed)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MADE = [c(1, 'Copas'), c(2, 'Copas'), c(3, 'Copas'), c(5, 'Espadas'), c(6, 'Espadas'), c(7, 'Espadas'), c(4, 'Bastos')];
const USELESS = c(12, 'Oros');
const USEFUL = c(4, 'Espadas');

const NON_CLUMSY = [
  { skill: 'aggressive', opts: { level: 0 } },
  { skill: 'balanced', opts: { level: 0 } },
  { skill: 'cautious', opts: { level: 0 } },
  { skill: 'balanced', opts: { level: 0, risky: true } },
  { skill: 'aggressive', opts: { level: 1 } },
  { skill: 'cautious', opts: { level: 2 } },
  { skill: 'balanced', opts: { level: 3, recentTakenRanks: [10] } },
  { skill: 'aggressive', opts: { level: 4, risky: true } },
];

function drawState(hand, top) {
  return { turn: 0, hands: [hand.slice()], discard: [top], stock: [c(7, 'Oros')], phase: 'draw' };
}

function afterTake(hand, top) {
  return {
    turn: 0,
    hands: [hand.concat([top])],
    discard: [],
    stock: [],
    phase: 'discard',
    lastDrawn: top,
    lastDrawnFrom: 'discard',
  };
}

test('non-clumsy bots never take a discard they would throw straight back', () => {
  for (const row of NON_CLUMSY) {
    const state = drawState(MADE, USELESS);
    assert.strictEqual(bot.chooseDraw(state, row.skill, { ...row.opts, rng: () => 0.01 }), 'stock', `${row.skill} L${row.opts.level}`);
    const plan = bot.planDiscardTake(state, USELESS, row.opts);
    assert.strictEqual(plan.keep, false);
  }
});

test('a discard take happens only when the card is kept and the hand improves', () => {
  for (const row of NON_CLUMSY) {
    const state = drawState(MADE, USEFUL);
    assert.strictEqual(bot.chooseDraw(state, row.skill, { ...row.opts, rng: () => 0.99 }), 'discard', `${row.skill} L${row.opts.level}`);
    const plan = bot.planDiscardTake(state, USEFUL, row.opts);
    assert.strictEqual(plan.keep, true);
    assert.strictEqual(plan.better, true);
    const thrown = bot.chooseDiscard(afterTake(MADE, USEFUL), { ...row.opts, rng: () => 0.99 });
    assert.notStrictEqual(thrown.id, USEFUL.id);
  }
});

test('risky and aggressive builds-toward takes still need the keep test', () => {
  const hand = [c(12, 'Copas'), c(4, 'Bastos'), c(7, 'Espadas'), c(3, 'Oros'), c(10, 'Bastos'), c(6, 'Espadas'), c(11, 'Oros')];
  const near = c(11, 'Copas');
  const state = drawState(hand, near);
  assert.ok(bot.buildsToward(hand, near));
  const plan = bot.planDiscardTake(state, near, { risky: true });
  if (plan.keep && plan.better) {
    assert.strictEqual(bot.chooseDraw(state, 'aggressive'), 'discard');
    assert.strictEqual(bot.chooseDraw(state, 'balanced', { risky: true, rng: () => 0.01 }), 'discard');
  } else {
    assert.strictEqual(bot.chooseDraw(state, 'aggressive'), 'stock');
    assert.strictEqual(bot.chooseDraw(state, 'balanced', { risky: true, rng: () => 0.01 }), 'stock');
  }

  const junk = drawState(MADE, USELESS);
  assert.strictEqual(bot.chooseDraw(junk, 'aggressive'), 'stock');
  assert.strictEqual(bot.chooseDraw(junk, 'balanced', { risky: true, rng: () => 0.01 }), 'stock');
});

test('clumsy bots throw a taken discard back at about the configured rate', () => {
  assert.strictEqual(bot.CLUMSY_THROWBACK_CHANCE, 0.1);
  const rng = mulberry32(20270101);
  let takes = 0;
  let throwBacks = 0;
  const trials = 2000;
  for (let i = 0; i < trials; i++) {
    const state = drawState(MADE, USEFUL);
    const src = bot.chooseDraw(state, 'lost', { lostKid: true, rng });
    assert.strictEqual(src, 'discard');
    takes += 1;
    const thrown = bot.chooseDiscard(afterTake(MADE, USEFUL), { lostKid: true, rng: () => 0.99 });
    // Count the quirk with the seeded rng, independent of the lost-kid random discard.
    const quirk = bot.chooseDiscard(afterTake(MADE, USEFUL), { lostKid: true, rng });
    if (quirk.id === USEFUL.id) throwBacks += 1;
    assert.notStrictEqual(thrown.id, USEFUL.id);
  }
  const rate = throwBacks / takes;
  assert.ok(rate > 0.07 && rate < 0.13, `throw-back rate ${rate}`);

  let beginnerThrow = 0;
  const rng2 = mulberry32(7);
  for (let i = 0; i < 1000; i++) {
    const thrown = bot.chooseDiscard(afterTake(MADE, USEFUL), { beginner: true, rng: rng2 });
    if (thrown.id === USEFUL.id) beginnerThrow += 1;
  }
  const beginnerRate = beginnerThrow / 1000;
  assert.ok(beginnerRate > 0.07 && beginnerRate < 0.13, `beginner throw-back rate ${beginnerRate}`);
});

test('discard ties throw dead cards, then spare recent pickups, then a non-wild, then high value', () => {
  const tieHand = [
    c(1, 'Copas'), c(2, 'Copas'), c(3, 'Copas'),
    c(5, 'Espadas'), c(6, 'Espadas'), c(7, 'Espadas'),
    c(10, 'Bastos'), c(11, 'Oros'),
  ];
  const deadPick = bot.chooseDiscard({
    turn: 0, hands: [tieHand], discard: [c(10, 'Copas'), c(10, 'Espadas')], stock: [],
  }, { recentTakenRanks: [] });
  assert.strictEqual(deadPick.rank, 10);

  const feedPick = bot.chooseDiscard({
    turn: 0, hands: [tieHand], discard: [], stock: [],
  }, { recentTakenRanks: [10] });
  assert.strictEqual(feedPick.rank, 11);

  const valueHand = [
    c(1, 'Copas'), c(2, 'Copas'), c(3, 'Copas'),
    c(5, 'Espadas'), c(6, 'Espadas'), c(7, 'Espadas'),
    c(4, 'Bastos'), c(7, 'Bastos'),
  ];
  const valuePick = bot.chooseDiscard({ turn: 0, hands: [valueHand], discard: [], stock: [] }, {});
  assert.strictEqual(valuePick.rank, 7, 'throw the leftover that leaves the lower deadwood');

  const wildHand = [
    c(4, 'Bastos'), c(5, 'Bastos'), c(6, 'Bastos'), c(7, 'Bastos'),
    c(1, 'Copas'), c(2, 'Copas'), c(3, 'Copas'), c(1, 'Oros'),
  ];
  const wildPick = bot.chooseDiscard({ turn: 0, hands: [wildHand], discard: [], stock: [] }, {});
  assert.strictEqual(isWild(wildPick), false);
});

test('R15 still lets a human throw back a card just taken from the discard', () => {
  const s = startRound(2, () => 0.31);
  const taken = drawFromDiscard(s).card;
  assert.strictEqual(s.lastDrawnFrom, 'discard');
  const res = discardCard(s, taken);
  assert.strictEqual(res.ok, true);
});
