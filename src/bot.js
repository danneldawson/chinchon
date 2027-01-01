'use strict';

// Bot policy. Draws sensibly, discards its worst card, closes when it can.
// Base skills:
//   - 'aggressive': dumps ANY legal close.
//   - 'balanced'  : dumps leftover 0-2 / clean / chinchon; holds leftover 3-5.
//   - 'cautious'  : only dumps chinchon or a clean -10; otherwise holds.
//
// Bots step 2 (Dec 18, 2026) adds optional `opts`:
//   - lostKid: AnaLorena.Bot still discards and closes erratically, and once
//              in a while throws a taken discard straight back.
//   - risky  : occasional bold draw or close.
//   - level  : 1+ remembers dead discards; 2+ closes a little earlier; 3+ avoids
//              feeding ranks recently picked from discard. ~20% habit skip so
//              anyone can still win.
//
// Jan 1, 2027: before taking the discard, the bot plays the rest of the turn
// in its head. It only takes the card when that card would stay in the hand
// and the kept seven are better than the current seven. Clumsy bots (lostKid
// and the beginner fill bot) still throw a taken discard straight back about
// CLUMSY_THROWBACK_CHANCE of their discard takes.

const { cardValue, rankIndex, isWild, RANKS } = require('./cards');
const { bestSplit } = require('./scoring');
const { canAttach } = require('./layoff');
const { closeOptions, topOfDiscard } = require('./turn');

// Share of a clumsy bot's discard takes that may still be thrown straight back.
const CLUMSY_THROWBACK_CHANCE = 0.1;

function normSkill(s) {
  return s === 'aggressive' || s === 'cautious' ? s : 'balanced';
}

function rngOf(opts) {
  return (opts && typeof opts.rng === 'function') ? opts.rng : Math.random;
}

function isClumsy(opts) {
  return !!(opts && (opts.lostKid || opts.beginner || opts.clumsy));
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

function pairsAsPossible(a, b) {
  if (!a || !b || a.id === b.id) return false;
  if (isWild(a) || isWild(b)) return true;
  if (a.rank === b.rank) return true;
  const gap = nearRunGap(a, b);
  return gap === 1 || gap === 2;
}

// Cards sitting in melds, plus leftover cards that already pair or sit next to
// another leftover (near-melds). Used when deadwood stays flat.
function meldAndNearCount(hand) {
  const split = bestSplit(hand);
  let n = 0;
  for (const meld of split.melds || []) n += meld.length;
  const leftovers = split.leftovers || [];
  const near = new Set();
  for (let i = 0; i < leftovers.length; i++) {
    for (let j = i + 1; j < leftovers.length; j++) {
      if (pairsAsPossible(leftovers[i], leftovers[j])) {
        near.add(leftovers[i].id);
        near.add(leftovers[j].id);
      }
    }
  }
  return n + near.size;
}

function handIsBetter(after, before) {
  const afterSplit = bestSplit(after);
  const beforeSplit = bestSplit(before);
  if (afterSplit.deadwood < beforeSplit.deadwood) return true;
  if (afterSplit.deadwood > beforeSplit.deadwood) return false;
  return meldAndNearCount(after) > meldAndNearCount(before);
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

function planningOpts(opts) {
  return { ...(opts || {}), lostKid: false, planning: true };
}

function discardStateAfterTake(state, card) {
  const turn = state.turn;
  const hands = state.hands.map((h, i) => (i === turn ? h.concat([card]) : h));
  return {
    ...state,
    hands,
    lastDrawn: card,
    lastDrawnFrom: 'discard',
    phase: 'discard',
  };
}

// Play the discard in the bot's head: take `card`, throw the planned discard,
// and report whether `card` stayed and whether the kept seven improved.
function planDiscardTake(state, card, opts = null) {
  if (!card || !state || !Array.isArray(state.hands)) return { keep: false, better: false };
  const hand = state.hands[state.turn];
  if (!Array.isArray(hand)) return { keep: false, better: false };
  const afterTake = discardStateAfterTake(state, card);
  const thrown = chooseDiscard(afterTake, planningOpts(opts));
  if (!thrown || thrown.id === card.id) return { keep: false, better: false, thrown };
  const kept = afterTake.hands[state.turn].filter((c) => c.id !== thrown.id);
  return { keep: true, better: handIsBetter(kept, hand), thrown, kept };
}

function wantsDiscardTake(state, top, opts) {
  const plan = planDiscardTake(state, top, opts);
  return !!(plan.keep && plan.better);
}

// Decide draw source.
function chooseDraw(state, skill, opts = null) {
  const top = topOfDiscard(state);
  if (!top) return 'stock';
  return wantsDiscardTake(state, top, opts) ? 'discard' : 'stock';
}

function tookDiscard(state) {
  return !!(state && state.lastDrawn && state.lastDrawnFrom === 'discard');
}

function clumsyShouldThrowBack(state, opts) {
  if (!isClumsy(opts) || !tookDiscard(state) || !state.lastDrawn) return false;
  if (opts && opts.planning) return false;
  return rngOf(opts)() < CLUMSY_THROWBACK_CHANCE;
}

function compareDiscard(a, b) {
  if (a.deadwood !== b.deadwood) return a.deadwood - b.deadwood;
  // Prefer throwing a card the pile has already seen.
  if (a.dead !== b.dead) return b.dead - a.dead;
  // Prefer a card that does not feed a rank just picked from discard.
  if (a.feeds !== b.feeds) return a.feeds - b.feeds;
  // Never throw a wild when an equal non-wild option exists.
  if (a.wild !== b.wild) return a.wild - b.wild;
  // Then dump the highest-value card.
  if (a.value !== b.value) return b.value - a.value;
  return 0;
}

// Pick the card to throw away: the one leaving the lowest deadwood.
// Ties: dead cards first, then cards that do not feed recent pickups, then
// a non-wild, then the highest value.
function chooseDiscard(state, opts = null) {
  const hand = state.hands[state.turn];
  const rng = rngOf(opts);
  const lastDrawn = state.lastDrawn;
  const fromDiscard = tookDiscard(state);
  const planning = !!(opts && opts.planning);
  const throwBack = !planning && fromDiscard && lastDrawn && clumsyShouldThrowBack(state, opts);
  if (throwBack && hand.some((c) => c.id === lastDrawn.id)) return lastDrawn;

  // After a real discard take, keep the planned card. During the keep-test
  // simulation, leave every card eligible so a useless take can be rejected.
  const protectLast = !planning && fromDiscard && lastDrawn && hand.some((c) => c.id === lastDrawn.id);

  if (opts && opts.lostKid && !opts.planning && hand.length > 1 && rng() < 0.6) {
    const pool = protectLast ? hand.filter((c) => c.id !== lastDrawn.id) : hand;
    const list = pool.length ? pool : hand;
    return list[Math.floor(rng() * list.length)];
  }

  const takenSet = Array.isArray(opts && opts.recentTakenRanks) && opts.recentTakenRanks.length
    ? new Set(opts.recentTakenRanks)
    : null;

  const candidates = [];
  for (let i = 0; i < hand.length; i++) {
    const card = hand[i];
    if (protectLast && card.id === lastDrawn.id && hand.length > 1) continue;
    const kept = [...hand.slice(0, i), ...hand.slice(i + 1)];
    const five = state && state.gameMode === 'poker' && kept.length === 5;
    candidates.push({
      card,
      deadwood: five ? require('./poker').bestFiveSplit(kept).deadwood : bestSplit(kept).deadwood,
      dead: deadSupportCount(state.discard, card),
      feeds: takenSet && takenSet.has(card.rank) ? 1 : 0,
      wild: isWild(card) ? 1 : 0,
      value: cardValue(card),
    });
  }

  candidates.sort(compareDiscard);
  return candidates.length ? candidates[0].card : hand[0];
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
  if (state && state.gameMode === 'poker' && state.handSize === 5) {
    const chinchon = opts.find((o) => o.reason === 'chinchon');
    if (chinchon) return chinchon;
    const rng = rngOf(botOpts);
    const limit = skill === 'cautious' ? 8 : 14;
    const decent = opts.filter((o) => o.score <= limit);
    if (!decent.length) return rng() < 0.15 ? pickBest(opts) : null;
    return pickBest(decent);
  }
  const rng = rngOf(botOpts);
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
  CLUMSY_THROWBACK_CHANCE,
  improvesHand,
  buildsToward,
  deadSupportCount,
  planDiscardTake,
  chooseDraw,
  chooseDiscard,
  chooseTurn,
  shouldClose,
  planLayoff,
  findAttach,
};
