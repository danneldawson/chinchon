'use strict';

// Guided-hand hints (Dec 24, 2026): classify each card in the player's hand
// and recommend the next tap, using the real meld and close engine
// (src/melds.js, src/scoring.js, src/cards.js). The guided tutorial view
// exposes this so the screen can highlight melds, near-melds and deadwood
// without inventing a second rule set.

const { cardValue, rankIndex, isWild, RANKS } = require('./cards');
const { isValidRun } = require('./melds');
const { bestSplit, canClose, isChinchon, MAX_LEFTOVER_TO_CLOSE } = require('./scoring');

const ROLE_MELD = 'meld';
const ROLE_POSSIBLE = 'possible';
const ROLE_DEADWOOD = 'deadwood';

function meldedCount(split) {
  return (split.melds || []).reduce((n, m) => n + m.length, 0);
}

// Two leftover cards of one suit sit in a near-run when they are adjacent or
// one gap apart on a legal window (7-10 counts; 12-1 counts; 12-2 does not).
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

function isNearRun(a, b) {
  const gap = nearRunGap(a, b);
  return gap === 1 || gap === 2;
}

function isPair(a, b) {
  return !!(a && b && a.rank === b.rank);
}

// A leftover wild can sit with almost any other leftover, so it counts as a
// possible play rather than deadwood.
function pairsAsPossible(a, b) {
  if (!a || !b || a.id === b.id) return false;
  if (isWild(a) || isWild(b)) return true;
  return isPair(a, b) || isNearRun(a, b);
}

function classifyHand(hand) {
  const cards = Array.isArray(hand) ? hand : [];
  const split = bestSplit(cards);
  const meldIds = new Map();
  (split.melds || []).forEach((meld, i) => {
    meld.forEach((c) => meldIds.set(c.id, i));
  });
  const leftovers = split.leftovers || [];
  const possibleIds = new Set();
  for (let i = 0; i < leftovers.length; i++) {
    for (let j = i + 1; j < leftovers.length; j++) {
      if (pairsAsPossible(leftovers[i], leftovers[j])) {
        possibleIds.add(leftovers[i].id);
        possibleIds.add(leftovers[j].id);
      }
    }
  }

  const roles = {};
  for (const c of cards) {
    const points = cardValue(c);
    if (meldIds.has(c.id)) {
      roles[c.id] = { id: c.id, role: ROLE_MELD, points, meldIndex: meldIds.get(c.id) };
    } else if (possibleIds.has(c.id)) {
      roles[c.id] = { id: c.id, role: ROLE_POSSIBLE, points, meldIndex: null };
    } else {
      roles[c.id] = { id: c.id, role: ROLE_DEADWOOD, points, meldIndex: null };
    }
  }

  return {
    roles,
    deadwood: split.deadwood,
    melds: (split.melds || []).map((m) => m.map((c) => c.id)),
    leftovers: leftovers.map((c) => c.id),
    melded: meldedCount(split),
    chinchon: !!split.chinchon,
  };
}

function discardImprovesHand(hand, card) {
  if (!card || !Array.isArray(hand)) return false;
  const before = bestSplit(hand);
  const after = bestSplit([...hand, card]);
  if (after.deadwood < before.deadwood) return true;
  if (meldedCount(after) > meldedCount(before)) return true;
  if (after.chinchon && !before.chinchon) return true;
  // A leftover pair or near-run is worth taking even when deadwood stays flat:
  // the new card is a possible play, not a locked meld rank.
  const beforeInfo = classifyHand(hand);
  const leftovers = hand.filter((c) => beforeInfo.roles[c.id] && beforeInfo.roles[c.id].role !== ROLE_MELD);
  if (leftovers.some((h) => pairsAsPossible(h, card))) return true;
  const grown = classifyHand([...hand, card]);
  return !!(grown.roles[card.id] && grown.roles[card.id].role !== ROLE_DEADWOOD);
}

function recommendDraw(hand, discardTop) {
  if (discardTop && discardImprovesHand(hand, discardTop)) {
    return {
      kind: 'draw',
      from: 'discard',
      cardId: discardTop.id || null,
      reasonKey: 'hintDrawDiscard',
      reasonVars: { card: discardTop.rank + '-' + discardTop.suit },
    };
  }
  return {
    kind: 'draw',
    from: 'stock',
    cardId: null,
    reasonKey: 'hintDrawStock',
    reasonVars: {},
  };
}

function byThrowPreference(a, b) {
  return cardValue(b) - cardValue(a) || rankIndex(b.rank) - rankIndex(a.rank) || (a.id < b.id ? -1 : 1);
}

function recommendDiscard(hand) {
  const cards = Array.isArray(hand) ? hand : [];
  const info = classifyHand(cards);
  const dead = cards.filter((c) => info.roles[c.id] && info.roles[c.id].role === ROLE_DEADWOOD).sort(byThrowPreference);
  const possible = cards.filter((c) => info.roles[c.id] && info.roles[c.id].role === ROLE_POSSIBLE).sort(byThrowPreference);
  const melded = cards.filter((c) => info.roles[c.id] && info.roles[c.id].role === ROLE_MELD).sort(byThrowPreference);
  const pick = dead[0] || possible[0] || melded[0] || cards[0] || null;
  if (!pick) {
    return { kind: 'discard', cardId: null, reasonKey: 'hintDiscard', reasonVars: {} };
  }
  const role = info.roles[pick.id] ? info.roles[pick.id].role : ROLE_DEADWOOD;
  return {
    kind: 'discard',
    cardId: pick.id,
    reasonKey: role === ROLE_DEADWOOD ? 'hintDiscardDeadwood' : 'hintDiscard',
    reasonVars: { card: pick.rank + '-' + pick.suit, points: cardValue(pick) },
  };
}

function closeReady(hand) {
  const cards = Array.isArray(hand) ? hand : [];
  if (cards.length === 7) return !!(canClose(cards).ok || isChinchon(cards));
  if (cards.length === 8) {
    return cards.some((c) => {
      const kept = cards.filter((x) => x.id !== c.id);
      return canClose(kept).ok || isChinchon(kept);
    });
  }
  return false;
}

function recommendClose(hand) {
  if (!closeReady(hand)) return null;
  const cards = Array.isArray(hand) ? hand : [];
  const seven = cards.length === 7 ? cards : null;
  const chinchon = seven ? isChinchon(seven) : cards.some((c) => isChinchon(cards.filter((x) => x.id !== c.id)));
  return {
    kind: 'close',
    cardId: null,
    reasonKey: chinchon ? 'hintCloseChinchon' : 'hintCloseReady',
    reasonVars: { max: MAX_LEFTOVER_TO_CLOSE },
  };
}

function recommendMove(state) {
  const st = state || {};
  const hand = st.hand || [];
  const phase = st.phase;
  if (phase === 'draw') return recommendDraw(hand, st.discardTop || (st.discard && st.discard[st.discard.length - 1]) || null);
  if (phase === 'canClose') return recommendClose(hand) || recommendDiscard(hand);
  if (phase === 'discard') return recommendDiscard(hand);
  if (phase === 'arrange') {
    const close = recommendClose(hand);
    if (close && st.groups && st.groups.length) return close;
  }
  return null;
}

// Dummy third card used only in tests that want to prove a near-run window.
function wouldMakeRun(a, b, rank) {
  return isValidRun([a, b, { id: 'probe', rank, suit: a.suit, deckId: 0 }]);
}

module.exports = {
  ROLE_MELD,
  ROLE_POSSIBLE,
  ROLE_DEADWOOD,
  classifyHand,
  discardImprovesHand,
  recommendDraw,
  recommendDiscard,
  recommendClose,
  recommendMove,
  closeReady,
  nearRunGap,
  isNearRun,
  isPair,
  wouldMakeRun,
  RANKS,
};
