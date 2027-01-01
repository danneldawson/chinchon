'use strict';

// Bots plan the take: keep the discard only when the 7-card hand improves.
// R15 still lets a human throw that same card back.

const test = require('node:test');
const assert = require('node:assert/strict');
const bot = require('../src/bot');
const { isWild } = require('../src/cards');
const {
  startRound, drawFromDiscard, discardCard, topOfDiscard,
} = require('../src/turn');

const c = (rank, suit, deckId = 0) => ({ rank, suit, deckId, id: `${rank}-${suit}-${deckId}` });

const PERSONAS = [
  { name: 'aggressive', skill: 'aggressive', opts: { level: 0, risky: false, lostKid: false } },
  { name: 'balanced-l1', skill: 'balanced', opts: { level: 1, risky: false, lostKid: false } },
  { name: 'cautious-l2', skill: 'cautious', opts: { level: 2, risky: false, lostKid: false } },
  { name: 'risky-aggressive-l3', skill: 'aggressive', opts: { level: 3, risky: true, lostKid: false } },
  { name: 'risky-balanced', skill: 'balanced', opts: { level: 2, risky: true, lostKid: false } },
  { name: 'cautious', skill: 'cautious', opts: { level: 0, risky: false, lostKid: false } },
  { name: 'lostKid', skill: 'lost', opts: { level: 0, risky: true, lostKid: true } },
];

function withRng(opts, value = 0.5) {
  return { ...opts, rng: () => value };
}

function discardState(kept, drawn, extra = {}) {
  return {
    turn: 0,
    phase: 'discard',
    hands: [kept.concat([drawn])],
    discard: extra.discard || [],
    stock: extra.stock || [],
    lastDrawn: drawn,
    lastDrawFrom: extra.lastDrawFrom || 'discard',
    ...extra,
  };
}

test('no persona throws back the card it just took from the discard pile', () => {
  const kept = [
    c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
    c(10, 'Bastos'), c(11, 'Bastos'), c(12, 'Bastos'),
    c(2, 'Espadas'),
  ];
  const taken = c(12, 'Oros');
  for (const persona of PERSONAS) {
    for (const level of [0, 1, 2, 3]) {
      const state = discardState(kept, taken);
      const opts = withRng({ ...persona.opts, level, recentTakenRanks: [] }, persona.opts.lostKid ? 0.1 : 0.5);
      const tossed = bot.chooseDiscard(state, opts);
      assert.notEqual(tossed.id, taken.id, `${persona.name} level ${level} threw the taken card back`);
      const turn = bot.chooseTurn(state, persona.skill, opts);
      assert.notEqual(turn.card.id, taken.id, `${persona.name} level ${level} closed or discarded the taken card`);
    }
  }
});

test('lostKid may still throw a stock draw, but never the discard she just took', () => {
  const kept = [
    c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
    c(10, 'Bastos'), c(11, 'Bastos'), c(12, 'Bastos'),
    c(2, 'Espadas'),
  ];
  const taken = c(3, 'Oros');
  const fromDiscard = discardState(kept, taken, { lastDrawFrom: 'discard' });
  for (const roll of [0.05, 0.2, 0.59, 0.8, 0.95]) {
    const tossed = bot.chooseDiscard(fromDiscard, { lostKid: true, rng: () => roll });
    assert.notEqual(tossed.id, taken.id);
  }
});

test('a take happens only when the card is kept and the 7-card hand improves', () => {
  const junk = [
    c(12, 'Oros'), c(11, 'Espadas'), c(10, 'Bastos'),
    c(7, 'Oros'), c(4, 'Bastos'), c(2, 'Espadas'),
    c(3, 'Oros'),
  ];
  const useless = { turn: 0, hands: [junk], discard: [c(12, 'Copas')], stock: [] };
  for (const persona of PERSONAS.filter((p) => !p.opts.lostKid)) {
    const plan = bot.planDiscardTake(useless, persona.skill, withRng(persona.opts));
    assert.equal(bot.chooseDraw(useless, persona.skill, withRng(persona.opts, 0.1)), 'stock', persona.name);
    assert.equal(plan.take, false, persona.name);
  }

  const ready = [
    c(5, 'Copas'), c(6, 'Copas'),
    c(10, 'Bastos'), c(11, 'Bastos'), c(12, 'Bastos'),
    c(2, 'Espadas'), c(3, 'Oros'),
  ];
  const useful = { turn: 0, hands: [ready], discard: [c(7, 'Copas')], stock: [] };
  for (const persona of PERSONAS.filter((p) => !p.opts.lostKid)) {
    const plan = bot.planDiscardTake(useful, persona.skill, withRng(persona.opts));
    assert.equal(plan.keep, true, `${persona.name} keeps the 7`);
    assert.equal(plan.improves, true, `${persona.name} improves with the 7`);
    assert.equal(bot.chooseDraw(useful, persona.skill, withRng(persona.opts)), 'discard', persona.name);
  }
});

test('risky and aggressive building takes still have to keep the card', () => {
  const hand = [
    c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
    c(10, 'Bastos'), c(11, 'Bastos'), c(12, 'Bastos'),
    c(2, 'Espadas'),
  ];
  const state = { turn: 0, hands: [hand], discard: [c(12, 'Oros')], stock: [] };
  assert.equal(bot.buildsToward(hand, c(12, 'Oros')), true);
  assert.equal(bot.chooseDraw(state, 'aggressive', { rng: () => 0.1 }), 'stock');
  assert.equal(bot.chooseDraw(state, 'balanced', { risky: true, rng: () => 0.1 }), 'stock');
  const plan = bot.planDiscardTake(state, 'aggressive', { rng: () => 0.1 });
  assert.equal(plan.keep, false);
});

test('discard ties prefer a dead card, then a card that does not feed a recent pickup, then a non-wild, then high value', () => {
  const melded = [
    c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
    c(10, 'Bastos'), c(11, 'Bastos'), c(12, 'Bastos'),
  ];

  const deadHand = melded.concat([c(7, 'Oros'), c(7, 'Espadas')]);
  const deadState = {
    turn: 0,
    hands: [deadHand],
    discard: [c(7, 'Copas'), c(6, 'Oros')],
    stock: [],
  };
  const deadPick = bot.chooseDiscard(deadState, { level: 0, rng: () => 0.5 });
  assert.equal(deadPick.rank, 7);
  assert.ok(deadPick.suit === 'Oros' || deadPick.suit === 'Espadas');
  assert.ok(bot.deadSupportCount(deadState.discard, c(7, 'Oros')) > bot.deadSupportCount(deadState.discard, c(7, 'Espadas')));
  assert.equal(deadPick.suit, 'Oros', 'throw the 7 whose neighbours are already dead');

  const rankHand = melded.concat([c(10, 'Oros'), c(11, 'Espadas')]);
  const rankState = { turn: 0, hands: [rankHand], discard: [], stock: [] };
  const keepTen = bot.handShape(rankHand.filter((card) => card.id !== c(10, 'Oros').id));
  const keepEleven = bot.handShape(rankHand.filter((card) => card.id !== c(11, 'Espadas').id));
  assert.equal(keepTen.deadwood, keepEleven.deadwood);
  const blocked = bot.chooseDiscard(rankState, { level: 0, recentTakenRanks: [10], rng: () => 0.5 });
  assert.equal(blocked.rank, 11, 'do not feed the rank just picked up');
  const unblocked = bot.chooseDiscard(rankState, { level: 0, rng: () => 0.5 });
  assert.ok(unblocked.rank === 10 || unblocked.rank === 11);

  const wildHand = [
    c(1, 'Oros'), c(1, 'Copas'),
    c(5, 'Espadas'), c(5, 'Bastos'), c(5, 'Oros'),
    c(10, 'Copas'), c(11, 'Copas'), c(12, 'Copas'),
  ];
  const wildState = { turn: 0, hands: [wildHand], discard: [], stock: [] };
  const wildPick = bot.chooseDiscard(wildState, { level: 0, rng: () => 0.5 });
  assert.equal(isWild(wildPick), false, 'keep the wild when another throw is equal');
});

test('R15 still allows a human to throw back the card just taken from the discard pile', () => {
  const state = startRound(2, () => 0.3);
  const taken = topOfDiscard(state);
  const draw = drawFromDiscard(state);
  assert.equal(draw.ok, true);
  assert.equal(state.lastDrawFrom, 'discard');
  const res = discardCard(state, taken);
  assert.equal(res.ok, true, 'R15: the taken card may be discarded again');
  assert.equal(state.lastDrawFrom, null);
});
