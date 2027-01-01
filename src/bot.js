'use strict';

// Bot policy. Draws sensibly, discards its worst card, closes when it can.
// Base skills:
//   - 'aggressive': dumps ANY legal close.
//   - 'balanced'  : dumps leftover 0-2 / clean / chinchon; holds leftover 3-5.
//   - 'cautious'  : only dumps chinchon or a clean -10; otherwise holds.
//
// Draw: plan the take. Simulate picking up the top discard, then this bot's
// own best throw. Take it only when that card would stay in the hand and the
// resulting 7 cards beat both the current hand and a sampled stock draw.
// Score a hand by bestSplit deadwood, then melded cards, then near-melds.
// Risky bots may still grab a building card 25% of the time, but only after
// that same keep-and-improve check. AnaLorena still coin-flips the draw.
//
// Bots step 2 (Dec 18, 2026) adds optional `opts`:
//   - lostKid: AnaLorena.Bot plays erratically (coin-flip draw, mostly random
//              discard, rarely closes unless chinchon / clean -10). After a
//              discard take she still keeps that card.
//   - risky  : occasional bold draw or close.
//   - level  : 1+ remembers dead discards; 2+ closes a little earlier; 3+ avoids
//              feeding ranks recently picked from discard. ~20% habit skip so
//              anyone can still win.
//
// R15 still lets a human throw back a card just taken from the discard pile.

const { cardValue, rankIndex, isWild, RANKS, buildDeck } = require('./cards');
const { bestSplit } = require('./scoring');
const { canAttach } = require('./layoff');
const { closeOptions, topOfDiscard } = require('./turn');

const STOCK_EV_SAMPLES = 20;

function normSkill(s) {
  return s === 'aggressive' || s === 'cautious' ? s : 'balanced';
}

function rngOf(opts) {
  return (opts && typeof opts.rng === 'function') ? opts.rng : Math.random;
}

// Would taking this card improve the hand (lower deadwood)?
function improvesHand(hand, card) {
  const before = bestSplit(hand).deadwood;
  const after = bestSplit([...hand, card]).deadwood;
  return after < before;
}

// Does this card build toward a set/run with the hand even if it doesn't drop
// deadwood? Set = same rank; run = adjacent rank, same suit. A 1 also sits just
// above the 12 (11-12-1, R37), but nothing goes on past it (no 12-1-2, R43).
function buildsToward(hand, card) {
  const ri = rankIndex(card.rank);
  const len = RANKS.length;
  for (const h of hand) {
    if (h.rank === card.rank) return true;                 // potential set
    if (h.suit === card.suit) {
      const a = Math.min(rankIndex(h.rank), ri);
      const b = Math.max(rankIndex(h.rank), ri);
      const d = a === 0 ? Math.min(b - a, len - b) : b - a;
      if (d === 1 || d === 2) return true;                 // run neighbour
    }
  }
  return false;
}

function useHabit(level, minLevel, rng) {
  return level >= minLevel && rng() >= 0.2;
}

function meldedCount(split) {
  return (split.melds || []).reduce((n, m) => n + m.length, 0);
}

// Same near-run window the guided hints use: adjacent or one gap, including
// 12-1 / 11-1, never 12-2 (R43).
function nearRunGap(a, b) {
  if (!a || !b || a.suit !== b.suit || a.rank === b.rank) return null;
  const ia = rankIndex(a.rank);
  const ib = rankIndex(b.rank);
  if (ia < 0 || ib < 0) return null;
  const direct = Math.abs(ia - ib);
  if (direct === 1 || direct === 2) return direct;
  const ranks = [a.rank, b.rank];
  if (ranks.includes(12) && ranks.includes(1)) return 1;
  if (ranks.includes(11) && ranks.includes(1)) return 2;
  return null;
}

function leftoverLinks(a, b) {
  if (!a || !b || a.id === b.id) return false;
  if (isWild(a) || isWild(b)) return true;
  if (a.rank === b.rank) return true;
  const gap = nearRunGap(a, b);
  return gap === 1 || gap === 2;
}

function nearMeldCount(split) {
  const leftovers = split.leftovers || [];
  const ids = new Set();
  for (let i = 0; i < leftovers.length; i++) {
    for (let j = i + 1; j < leftovers.length; j++) {
      if (leftoverLinks(leftovers[i], leftovers[j])) {
        ids.add(leftovers[i].id);
        ids.add(leftovers[j].id);
      }
    }
  }
  return ids.size;
}

// Lower deadwood wins; then more melded cards; then more near-meld cards.
function handShape(hand) {
  const split = bestSplit(hand);
  return {
    deadwood: split.deadwood,
    melded: meldedCount(split),
    near: nearMeldCount(split),
  };
}

function shapeBetter(a, b) {
  if (a.deadwood !== b.deadwood) return a.deadwood < b.deadwood;
  if (a.melded !== b.melded) return a.melded > b.melded;
  return a.near > b.near;
}

function averageShape(shapes) {
  if (!shapes.length) return { deadwood: 0, melded: 0, near: 0 };
  const sum = shapes.reduce((acc, s) => ({
    deadwood: acc.deadwood + s.deadwood,
    melded: acc.melded + s.melded,
    near: acc.near + s.near,
  }), { deadwood: 0, melded: 0, near: 0 });
  return {
    deadwood: sum.deadwood / shapes.length,
    melded: sum.melded / shapes.length,
    near: sum.near / shapes.length,
  };
}

function knownIds(state) {
  const ids = new Set();
  const hand = (state.hands && state.hands[state.turn]) || [];
  for (const c of hand) if (c && c.id) ids.add(c.id);
  for (const c of (state.discard || [])) if (c && c.id) ids.add(c.id);
  return ids;
}

function unseenCards(state) {
  const seen = knownIds(state);
  const deck = buildDeck();
  const matched = deck.filter((c) => seen.has(c.id));
  if (matched.length === seen.size && seen.size > 0) {
    return deck.filter((c) => !seen.has(c.id));
  }
  if (Array.isArray(state.stock) && state.stock.length) return state.stock.slice();
  return deck.filter((c) => !seen.has(c.id));
}

function sampleCards(cards, limit) {
  if (cards.length <= limit) return cards;
  const out = [];
  const step = cards.length / limit;
  for (let i = 0; i < limit; i++) out.push(cards[Math.floor(i * step)]);
  return out;
}

function cloneHands(state, hand) {
  const hands = (state.hands || []).map((h) => h.slice());
  hands[state.turn] = hand;
  return hands;
}

// Count how many cards of the same rank or adjacent suit rank are already dead
// in the discard pile (used by level 1+ discard memory).
function deadSupportCount(discardPile, card) {
  if (!Array.isArray(discardPile) || discardPile.length === 0) return 0;
  const ri = rankIndex(card.rank);
  let dead = 0;
  for (const d of discardPile) {
    if (!d) continue;
    if (d.rank === card.rank) dead += 1;
    else if (d.suit === card.suit && Math.abs(rankIndex(d.rank) - ri) === 1) dead += 1;
  }
  return dead;
}

function takenFromDiscard(state) {
  return !!(state && state.lastDrawFrom === 'discard' && state.lastDrawn);
}

function discardCandidates(hand, state, opts) {
  if (!takenFromDiscard(state) || (opts && opts.allowThrowBack)) return hand;
  const kept = hand.filter((c) => c.id !== state.lastDrawn.id);
  return kept.length ? kept : hand;
}

function compareDiscard(a, b) {
  if (a.deadwood !== b.deadwood) return a.deadwood - b.deadwood;
  if (a.dead !== b.dead) return b.dead - a.dead;
  if (a.feeds !== b.feeds) return a.feeds - b.feeds;
  if (a.wild !== b.wild) return a.wild - b.wild;
  if (a.value !== b.value) return b.value - a.value;
  return 0;
}

// Pick the card to throw away: the one leaving the lowest deadwood.
// Ties prefer a dead card, then a card that does not feed a recent pickup,
// then a non-wild, then the highest value. Level habits still skip ~20%.
function chooseDiscard(state, opts = null) {
  const hand = state.hands[state.turn];
  const rng = rngOf(opts);
  const fromDiscard = takenFromDiscard(state);
  if (opts && opts.lostKid && hand.length > 1 && rng() < 0.6) {
    let pool = hand;
    if (state.lastDrawn) pool = hand.filter((c) => c.id !== state.lastDrawn.id);
    const list = pool.length ? pool : hand;
    return list[Math.floor(rng() * list.length)];
  }
  const level = opts ? (Number(opts.level) || 0) : 0;
  const remember = useHabit(level, 1, rng);
  const block = useHabit(level, 3, rng) && Array.isArray(opts && opts.recentTakenRanks) && opts.recentTakenRanks.length > 0;
  const recent = Array.isArray(opts && opts.recentTakenRanks) ? opts.recentTakenRanks : [];
  const takenSet = recent.length ? new Set(recent) : null;
  const useDead = level < 1 || remember;
  const useBlock = takenSet && (level < 3 || block);
  const pool = discardCandidates(hand, state, opts);

  let best = null;
  for (let i = 0; i < pool.length; i++) {
    const card = pool[i];
    const kept = hand.filter((c) => c.id !== card.id);
    const scored = {
      card,
      deadwood: bestSplit(kept).deadwood,
      dead: useDead ? deadSupportCount(state.discard, card) : 0,
      feeds: useBlock && takenSet.has(card.rank) ? 1 : 0,
      wild: isWild(card) ? 1 : 0,
      value: cardValue(card),
    };
    if (!best || compareDiscard(scored, best) < 0) best = scored;
  }

  return best ? best.card : hand[0];
}

function planAfterDraw(state, drawn, from, skill, opts) {
  const hand = state.hands[state.turn].concat([drawn]);
  const sim = {
    ...state,
    hands: cloneHands(state, hand),
    lastDrawn: drawn,
    lastDrawFrom: from,
    phase: 'discard',
    discard: from === 'discard' ? (state.discard || []).slice(0, -1) : (state.discard || []).slice(),
  };
  const thrown = chooseDiscard(sim, { ...(opts || {}), allowThrowBack: true });
  const kept = hand.filter((c) => c.id !== thrown.id);
  return {
    thrown,
    kept: thrown.id !== drawn.id,
    shape: handShape(kept),
    hand: kept,
  };
}

function stockExpectedShape(state, skill, opts) {
  const unseen = sampleCards(unseenCards(state), STOCK_EV_SAMPLES);
  if (!unseen.length) return handShape(state.hands[state.turn]);
  const shapes = unseen.map((card) => planAfterDraw(state, card, 'stock', skill, opts).shape);
  return averageShape(shapes);
}

// Would taking the top discard keep that card and leave a better 7-card hand
// than drawing from the stock is expected to?
function planDiscardTake(state, skill, opts = null) {
  const top = topOfDiscard(state);
  const hand = state.hands[state.turn];
  if (!top) return { take: false, keep: false };
  const current = handShape(hand);
  const planned = planAfterDraw(state, top, 'discard', skill, opts);
  const stock = stockExpectedShape(state, skill, opts);
  const improves = shapeBetter(planned.shape, current);
  const beatsStock = shapeBetter(planned.shape, stock);
  return {
    take: planned.kept && improves && beatsStock,
    keep: planned.kept,
    improves,
    beatsStock,
    planned,
    current,
    stock,
    top,
  };
}

// Decide draw source.
function chooseDraw(state, skill, opts = null) {
  const top = topOfDiscard(state);
  if (!top) return 'stock';
  const rng = rngOf(opts);
  if (opts && opts.lostKid) {
    // Coin-flip draw: still only stock or the face-up discard.
    return rng() < 0.5 ? 'discard' : 'stock';
  }
  skill = normSkill(skill);
  const plan = planDiscardTake(state, skill, opts);
  if (plan.take) return 'discard';
  // Risky bots still sometimes grab a building card, but only when they
  // would keep it and the 7-card hand actually improves.
  if (opts && opts.risky && plan.keep && plan.improves && buildsToward(state.hands[state.turn], top) && rng() < 0.25) {
    return 'discard';
  }
  return 'stock';
}

// Best close among opts, preferring chinchon then clean -10 then lowest leftover.
function pickBest(opts) {
  const chinchon = opts.find((o) => o.reason === 'chinchon');
  if (chinchon) return chinchon;
  const clean = opts.find((o) => o.score === -10);
  if (clean) return clean;
  return opts.reduce((a, b) => (a.score <= b.score ? a : b));
}

function closeThrowsTakenCard(state, pick) {
  return takenFromDiscard(state) && pick && pick.discard && pick.discard.id === state.lastDrawn.id;
}

// Should this bot close, given its skill and optional level/mood?
function shouldClose(state, skill, opts, botOpts = null) {
  if (opts.length === 0) return null;
  const rng = rngOf(botOpts);
  const usable = opts.filter((o) => !closeThrowsTakenCard(state, o));
  if (usable.length === 0) return null;
  opts = usable;
  if (botOpts && botOpts.lostKid) {
    const chinchon = opts.find((o) => o.reason === 'chinchon');
    if (chinchon) return chinchon;
    const clean = opts.find((o) => o.score === -10);
    if (clean) return clean;
    // Lost kid rarely closes, and when she does she may pick a sloppy leftover.
    return rng() < 0.2 ? opts[Math.floor(rng() * opts.length)] : null;
  }
  skill = normSkill(skill);
  const level = botOpts ? (Number(botOpts.level) || 0) : 0;
  const earlyClose = useHabit(level, 2, rng);
  const riskyClose = !!(botOpts && botOpts.risky && rng() < 0.3);

  if (riskyClose) return pickBest(opts);

  if (skill === 'cautious') {
    const chinchon = opts.find((o) => o.reason === 'chinchon');
    if (chinchon) return chinchon;
    const clean = opts.find((o) => o.score === -10);
    if (clean) return clean;
    if (earlyClose) {
      const low = opts.filter((o) => o.score <= 2);
      if (low.length > 0) return pickBest(low);
    }
    return null;
  }
  if (skill === 'balanced') {
    const maxScore = earlyClose ? 4 : 2;
    const dumpable = opts.filter((o) => o.reason === 'chinchon' || o.score <= maxScore);
    if (dumpable.length === 0) return null;
    return pickBest(dumpable);
  }
  return pickBest(opts);
}

// Full turn decision. Returns { close: bool, card }.
function chooseTurn(state, skill, opts = null) {
  const closeOpts = closeOptions(state);
  const pick = shouldClose(state, skill, closeOpts, opts);
  if (pick) return { close: true, card: pick.discard };
  return { close: false, card: chooseDiscard(state, opts) };
}

// During lay-off: which melds to lay, which cards to attach where.
function planLayoff(state, playerIndex) {
  const hand = state.remaining[playerIndex];
  const split = bestSplit(hand);
  return { melds: split.melds, leftovers: split.leftovers };
}

// Find any open table meld that accepts this card. `locked` (R42) marks the
// closer's melds after a -10 close, which nobody may attach to.
function findAttach(table, card, locked = null) {
  for (let i = 0; i < table.length; i++) {
    if (Array.isArray(locked) && locked[i]) continue;
    if (canAttach(table[i], card)) return i;
  }
  return -1;
}

module.exports = {
  improvesHand,
  buildsToward,
  chooseDraw,
  chooseDiscard,
  chooseTurn,
  shouldClose,
  planLayoff,
  findAttach,
  planDiscardTake,
  deadSupportCount,
  handShape,
};
