'use strict';

// Bot policy. Draws sensibly, discards its worst card, closes when it can.
// Base skills:
//   - 'aggressive': dumps ANY legal close; grabs the discard pile whenever it
//                   builds toward a set/run (even if deadwood stays flat).
//   - 'balanced'  : dumps leftover 0-2 / clean / chinchon; holds leftover 3-5.
//                   Draws discard only if it lowers deadwood.
//   - 'cautious'  : only dumps chinchon or a clean -10; otherwise holds.
//
// Bots step 2 (Dec 18, 2026) adds optional `opts`:
//   - lostKid: AnaLorena.Bot plays erratically (coin-flip draw, mostly random
//              discard, rarely closes unless chinchon / clean -10).
//   - risky  : occasional bold draw or close.
//   - level  : 1+ remembers dead discards; 2+ closes a little earlier; 3+ avoids
//              feeding ranks recently picked from discard. ~20% habit skip so
//              anyone can still win.

const { cardValue, rankIndex, RANKS } = require('./cards');
const { bestSplit } = require('./scoring');
const { canAttach } = require('./layoff');
const { closeOptions, topOfDiscard } = require('./turn');

function normSkill(s) {
  return s === 'aggressive' || s === 'cautious' ? s : 'balanced';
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

// Decide draw source.
function chooseDraw(state, skill, opts = null) {
  const top = topOfDiscard(state);
  if (!top) return 'stock';
  const rng = (opts && typeof opts.rng === 'function') ? opts.rng : Math.random;
  if (opts && opts.lostKid) {
    // Coin-flip draw: still only stock or the face-up discard.
    return rng() < 0.5 ? 'discard' : 'stock';
  }
  skill = normSkill(skill);
  const hand = state.hands[state.turn];
  if (skill === 'aggressive') {
    return (improvesHand(hand, top) || buildsToward(hand, top)) ? 'discard' : 'stock';
  }
  if (improvesHand(hand, top)) return 'discard';
  if (opts && opts.risky && buildsToward(hand, top) && rng() < 0.25) return 'discard';
  return 'stock';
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

// Pick the card to throw away: the one leaving the lowest deadwood.
// Ties are broken by dumping the highest-value card (plus level habits).
function chooseDiscard(state, opts = null) {
  const hand = state.hands[state.turn];
  const rng = (opts && typeof opts.rng === 'function') ? opts.rng : Math.random;
  if (opts && opts.lostKid && hand.length > 1 && rng() < 0.6) {
    const pool = state.lastDrawn ? hand.filter((c) => c.id !== state.lastDrawn.id) : hand;
    const list = pool.length ? pool : hand;
    return list[Math.floor(rng() * list.length)];
  }
  const level = opts ? (Number(opts.level) || 0) : 0;
  const remember = useHabit(level, 1, rng);
  const block = useHabit(level, 3, rng) && Array.isArray(opts && opts.recentTakenRanks) && opts.recentTakenRanks.length > 0;
  const takenSet = block ? new Set(opts.recentTakenRanks) : null;

  let best = null;
  for (let i = 0; i < hand.length; i++) {
    const card = hand[i];
    const kept = [...hand.slice(0, i), ...hand.slice(i + 1)];
    const deadwood = bestSplit(kept).deadwood;
    // Lower score is better to keep => higher penalty means we avoid throwing it.
    let score = deadwood;
    if (takenSet && takenSet.has(card.rank)) score += 2;
    if (remember) score -= Math.min(2, deadSupportCount(state.discard, card) * 0.4);
    const value = cardValue(card);

    if (
      best === null ||
      score < best.score ||
      (score === best.score && value > best.value)
    ) {
      best = { card, score, value };
    }
  }

  return best ? best.card : hand[0];
}

// Best close among opts, preferring chinchon then clean -10 then lowest leftover.
function pickBest(opts) {
  const chinchon = opts.find((o) => o.reason === 'chinchon');
  if (chinchon) return chinchon;
  const clean = opts.find((o) => o.score === -10);
  if (clean) return clean;
  return opts.reduce((a, b) => (a.score <= b.score ? a : b));
}

// Should this bot close, given its skill and optional level/mood?
function shouldClose(state, skill, opts, botOpts = null) {
  if (opts.length === 0) return null;
  const rng = (botOpts && typeof botOpts.rng === 'function') ? botOpts.rng : Math.random;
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
  chooseDraw,
  chooseDiscard,
  chooseTurn,
  shouldClose,
  planLayoff,
  findAttach,
};
