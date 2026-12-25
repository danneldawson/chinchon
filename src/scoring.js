'use strict';

const { cardValue } = require('./cards');
const { isValidMeld, deadwoodValue } = require('./melds');
const modes = require('./game-modes');

// Chinchon close-scoring: bestSplit (auto) plus allCloseSplits (player choice).
// A "split" = { melds: [...], leftovers: [...], score, kind } where kind is one
// of 'chinchon' | 'clean' | 'leftover'. All returned splits are LEGAL closes.

const HAND_SIZE = 7;
const MAX_LEFTOVER_TO_CLOSE = 5;
// R47 (Dec 4, 2026, Dannel): closing is not limited by score. `total` is still
// accepted by the close helpers for compatibility; it does not affect legality.
// If a leftover takes the closer to 101 or more, ordinary scoring (R33) puts
// them out. R46 (no close that would take you over 100) is withdrawn.
const CLOSE_BONUS = -10;

// Enumerate every way to split a hand into melds + leftovers.
// Hands are 7 cards, so brute force over subsets is cheap and exact.

function combinations(cards, size) {
  const out = [];
  const pick = (start, acc) => {
    if (acc.length === size) {
      out.push([...acc]);
      return;
    }
    for (let i = start; i < cards.length; i++) {
      acc.push(cards[i]);
      pick(i + 1, acc);
      acc.pop();
    }
  };
  pick(0, []);
  return out;
}

function without(cards, subset) {
  const ids = new Set(subset.map((c) => c.id));
  return cards.filter((c) => !ids.has(c.id));
}

// All melds of length 3..n that can be formed from these cards.
function allMelds(cards) {
  const melds = [];
  for (let size = 3; size <= cards.length; size++) {
    for (const combo of combinations(cards, size)) {
      if (isValidMeld(combo)) melds.push(combo);
    }
  }
  return melds;
}

// A chinchon is all 7 cards in ONE single meld. Wins the entire game outright.
// At most one substitute wild may be used. A second 1 de Oros is allowed only
// when it plays as the natural 1 in an Oros run (R23); the meld validator
// enforces this.
function isChinchon(hand) {
  return hand.length === HAND_SIZE && isValidMeld(hand);
}

// Is split `a` a better organisation than split `b`? Lower deadwood wins; on
// equal deadwood, fewer leftover cards (more cards melded) wins. The tie-break
// matters because the wild scores 0 (R38): without it, "3+3 with the wild left
// over" (deadwood 0) would tie with "4+3 using the wild" (clean, -10) and the
// clean close could be missed.
function better(a, b) {
  if (a.deadwood !== b.deadwood) return a.deadwood < b.deadwood;
  return a.leftovers.length < b.leftovers.length;
}

// Best way to organise a hand: maximise melded cards, minimise deadwood.
// Returns { melds, leftovers, deadwood, chinchon }.
function bestSplit(hand) {
  if (isChinchon(hand)) {
    return { melds: [hand], leftovers: [], deadwood: 0, chinchon: true };
  }

  let best = { melds: [], leftovers: [...hand], deadwood: deadwoodValue(hand), chinchon: false };

  const melds = allMelds(hand);

  // Try one meld alone, then every compatible pair of melds. Two is the most a
  // 7-card hand can hold (three melds would need 9 cards). The second meld is
  // searched only in the cards the first one left, so pairs never share a card.
  for (let i = 0; i < melds.length; i++) {
    const restAfterFirst = without(hand, melds[i]);
    const single = {
      melds: [melds[i]],
      leftovers: restAfterFirst,
      deadwood: deadwoodValue(restAfterFirst),
      chinchon: false,
    };
    if (better(single, best)) best = single;

    for (const second of allMelds(restAfterFirst)) {
      const leftovers = without(restAfterFirst, second);
      const pair = {
        melds: [melds[i], second],
        leftovers,
        deadwood: deadwoodValue(leftovers),
        chinchon: false,
      };
      if (better(pair, best)) best = pair;
    }
  }

  return best;
}

// ---------------------------------------------------------------------------
// PLAYER-CHOICE CLOSE ENUMERATION
//
// bestSplit picks ONE decomposition (the one with least deadwood). But many
// hands have SEVERAL legal closes that tie on score yet reveal different melds
// to the table — and since opponents lay off onto the closer's revealed melds,
// which set you pick is a real strategic decision. allCloseSplits returns every
// legal close decomposition so the UI can let the player choose.

// Canonical key for a split: sorted card ids across all melds, so identical
// meld sets found via different enumeration orders dedupe to one option.
function splitKey(melds) {
  return melds
    .map((m) => m.map((c) => c.id).sort().join(','))
    .sort()
    .join('|');
}

// Every legal way to close this hand: returns an array of
//   { melds: [[card...],[card...]], leftovers: [card...], score, kind }
// where kind ∈ 'chinchon' | 'clean' | 'leftover'. Empty if the hand cannot close.
function allCloseSplits(hand, total = null, mode = null) {
  void total; // R47: accepted for compatibility; no longer limits the close
  if (hand.length !== HAND_SIZE) return [];

  if (isChinchon(hand)) {
    // Minus 10: a 7-card meld is a clean -10 close, not an instant match win.
    const score = modes.chinchonCloseScore(mode);
    return [{ melds: [hand], leftovers: [], score, kind: 'chinchon' }];
  }
  if (modes.closeRequiresChinchon(mode)) return [];

  const seen = new Set();
  const out = [];
  const melds = allMelds(hand);

  const consider = (meldsList) => {
    const leftovers = without(hand, meldsList.flat());
    if (leftovers.length === 0) {
      pushSplit(meldsList, leftovers, CLOSE_BONUS, 'clean');
    } else if (leftovers.length === 1 && !modes.closeRequiresClean(mode)) {
      const value = cardValue(leftovers[0]);
      if (value <= MAX_LEFTOVER_TO_CLOSE) pushSplit(meldsList, leftovers, value, 'leftover');
    }
  };

  const pushSplit = (meldsList, leftovers, score, kind) => {
    const key = splitKey(meldsList);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ melds: meldsList.map((m) => [...m]), leftovers: [...leftovers], score, kind });
  };

  // Every legal close shape, enumerated below and deduped by meld-set:
  //   - one meld of 6 + 1 leftover worth <= 5. A single 6-card run or set IS a
  //     combination in its own right — the family confirmed this is a legal
  //     close (in practice players hold out for a chinchon instead). Only a
  //     6-card meld can qualify here: from 7 cards, any shorter meld leaves 2+.
  //   - two melds: 3+3, 3+4, 4+3 or 4+4 covering all 7 (clean, -10) or 6 with one
  //     leftover worth <= 5.
  for (let i = 0; i < melds.length; i++) {
    const restAfterFirst = without(hand, melds[i]);
    // single meld closing only possible when it leaves 1 card ≤5 (i.e. 6-card meld)
    consider([melds[i]]);
    for (const second of allMelds(restAfterFirst)) {
      consider([melds[i], second]);
    }
  }

  // Duplicates were already dropped in pushSplit (same meld set found in a
  // different order). Sort best-first: lowest score wins.
  out.sort((a, b) => a.score - b.score);
  return out;
}

// Can this hand legally close the round?
//   - Two combinations covering all 7 cards, nothing left over  -> -10
//   - Two 3-card combinations, or one 6-card combination, plus one leftover
//     card of value <= 5 -> the leftover's value (R19, R41: a 6-card meld counts
//     as 3 + 3)
//   - A chinchon (all 7 in one meld) -> wins the whole game
//
// Single source of truth for "is this a close": a hand closes exactly when
// allCloseSplits finds a legal close, the same check the Close button uses
// (server closeAvailable). bestSplit only chooses WHICH melds an engine close
// shows: its least-deadwood split is kept when that split is itself a legal
// close, so every close this accepted before is unchanged. When the least-
// deadwood split is not a close (e.g. one 5-card meld with two low cards left)
// but another split is, the best legal close (lowest score) is used instead.
// A player's own declared close is judged by validateDeclaredClose; canClose is
// used by the bots and by engine paths with no declaration.
const CLOSE_REASON = { chinchon: 'chinchon', clean: 'closed clean', leftover: 'closed with leftover' };

function judgeSplit(split, total = null, mode = null) {
  void total; // R47: accepted for compatibility; no longer limits the close
  if (split.chinchon) {
    const score = modes.chinchonCloseScore(mode);
    return { ok: true, reason: 'chinchon', score, split };
  }
  if (modes.closeRequiresChinchon(mode)) {
    return { ok: false, reason: 'chinchon mode needs a chinchon', split };
  }

  if (split.melds.length < 2) {
    return { ok: false, reason: 'needs two combinations', split };
  }

  if (split.leftovers.length === 0) {
    return { ok: true, reason: 'closed clean', score: CLOSE_BONUS, split };
  }

  if (split.leftovers.length === 1) {
    if (modes.closeRequiresClean(mode)) {
      return { ok: false, reason: 'minus 10 needs a clean close', split };
    }
    const leftover = split.leftovers[0];
    const value = cardValue(leftover);
    if (value <= MAX_LEFTOVER_TO_CLOSE) {
      return { ok: true, reason: 'closed with leftover', score: value, split };
    }
    return {
      ok: false,
      reason: `leftover ${value} exceeds ${MAX_LEFTOVER_TO_CLOSE}`,
      split,
    };
  }

  return { ok: false, reason: 'too many leftover cards', split };
}

function canClose(hand, total = null, mode = null) {
  const verdict = judgeSplit(bestSplit(hand), total, mode);
  if (verdict.ok) return verdict;

  const closes = allCloseSplits(hand, total, mode);
  if (closes.length === 0) return verdict; // not a close: same reason as always

  const best = closes[0]; // sorted best-first
  const split = {
    melds: best.melds,
    leftovers: best.leftovers,
    deadwood: deadwoodValue(best.leftovers),
    chinchon: best.kind === 'chinchon',
  };
  return { ok: true, reason: CLOSE_REASON[best.kind], score: best.score, split };
}

// ---------------------------------------------------------------------------
// PLAYER-DECLARED CLOSE (Oct 8, 2026)
//
// The closer lays their own groups face up; the server judges exactly what they
// declared. Nothing here searches for melds on the player's behalf: the score
// follows the declaration (a chinchon hand laid down as 4+3 is a -10 close; a
// chinchon is only a single declared 7-card group).
//   kept   : the 7 cards kept after the closing discard
//   groups : arrays of card objects, each meant to be one meld
// Returns { ok: true, kind, score, melds, leftovers }
//      or { ok: false, reason, badGroup? } -- the caller treats that as a false
//         close (R24).
function validateDeclaredClose(kept, groups, total = null, mode = null) {
  void total; // R47: accepted for compatibility; no longer limits the close
  if (!Array.isArray(kept) || kept.length !== HAND_SIZE) {
    return { ok: false, reason: 'a close needs 7 kept cards' };
  }
  if (!Array.isArray(groups) || groups.length === 0) {
    return { ok: false, reason: 'no combinations declared' };
  }
  const keptIds = new Set(kept.map((c) => c.id));
  const used = new Set();
  for (const g of groups) {
    if (!Array.isArray(g)) return { ok: false, reason: 'bad combination' };
    for (const c of g) {
      if (!c || !keptIds.has(c.id)) return { ok: false, reason: 'a declared card is not in the kept hand' };
      if (used.has(c.id)) return { ok: false, reason: 'a card is in two combinations' };
      used.add(c.id);
    }
  }
  for (let i = 0; i < groups.length; i++) {
    if (!isValidMeld(groups[i])) {
      return { ok: false, reason: `combination ${i + 1} is not valid`, badGroup: i };
    }
  }
  const melds = groups.map((g) => [...g]);
  const leftovers = kept.filter((c) => !used.has(c.id));
  if (melds.length === 1 && melds[0].length === HAND_SIZE) {
    const score = modes.chinchonCloseScore(mode);
    return { ok: true, kind: 'chinchon', score, melds, leftovers: [] };
  }
  if (modes.closeRequiresChinchon(mode)) {
    return { ok: false, reason: 'chinchon mode needs a chinchon' };
  }
  if (leftovers.length === 0) {
    return { ok: true, kind: 'clean', score: CLOSE_BONUS, melds, leftovers };
  }
  if (leftovers.length === 1) {
    if (modes.closeRequiresClean(mode)) {
      return { ok: false, reason: 'minus 10 needs a clean close' };
    }
    const value = cardValue(leftovers[0]);
    if (value <= MAX_LEFTOVER_TO_CLOSE) {
      return { ok: true, kind: 'leftover', score: value, melds, leftovers };
    }
    return { ok: false, reason: `leftover ${value} exceeds ${MAX_LEFTOVER_TO_CLOSE}` };
  }
  return { ok: false, reason: 'too many leftover cards' };
}

// Default closing discard (Nov 3, 2026, Dannel). Once the closer has laid
// their melds, the discard is the HIGHEST-value leftover that still leaves a
// legal close: one leftover worth <= 5, or none (-10). E.g. 6-6-6, 4-4-4, 7, 1:
// discard the 7, keep the 1. When the highest card can't go (the card left
// behind would be worth more than 5) a lower one is tried. Ties go by card id
// so the choice is stable. `hand` is the 8 cards held; `groups` the declared
// melds (arrays of cards). Returns the card, or null when no discard makes a
// legal close of those melds.
function byDiscardPreference(a, b) {
  return cardValue(b) - cardValue(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
function defaultCloseDiscard(hand, groups, mode = null) {
  if (!Array.isArray(hand) || !Array.isArray(groups) || !groups.length) return null;
  const used = new Set(groups.flat().map((c) => c.id));
  const leftovers = hand.filter((c) => !used.has(c.id)).sort(byDiscardPreference);
  for (const card of leftovers) {
    const kept = hand.filter((c) => c.id !== card.id);
    if (validateDeclaredClose(kept, groups, null, mode).ok) return card;
  }
  return null;
}

// Score a non-closing player at the end of a round: their unmelded deadwood.
function scoreHand(hand) {
  return bestSplit(hand).deadwood;
}

// Leftover shown on the hand readout. On a 7-card hold this is the current
// deadwood. On an 8-card discard turn the player still has to throw one card,
// so the readout is the best leftover among the seven cards they could keep
// (Room PIER: 4+4+4 / 6+6+6 with 3 and 10 left shows leftover 3, not 13).
function readoutDeadwood(hand) {
  if (!Array.isArray(hand) || hand.length === 0) return 0;
  if (hand.length !== HAND_SIZE + 1) return bestSplit(hand).deadwood;
  let best = Infinity;
  for (let i = 0; i < hand.length; i++) {
    const kept = hand.slice(0, i).concat(hand.slice(i + 1));
    const deadwood = bestSplit(kept).deadwood;
    if (deadwood < best) best = deadwood;
  }
  return best;
}

module.exports = {
  HAND_SIZE,
  MAX_LEFTOVER_TO_CLOSE,
  CLOSE_BONUS,
  combinations,
  allMelds,
  isChinchon,
  bestSplit,
  allCloseSplits,
  defaultCloseDiscard,
  byDiscardPreference,
  canClose,
  scoreHand,
  readoutDeadwood,
  splitKey,
  validateDeclaredClose,
};
