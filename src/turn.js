'use strict';

const { buildDeck, shuffle, cardValue, isWild } = require('./cards');
const { canClose, byDiscardPreference, bestSplit } = require('./scoring');
const modes = require('./game-modes');
const poker = require('./poker');

// TURN ENGINE
//
// One round of Chinchon. Each turn is strictly two actions:
//   1. DRAW  — take the top of the stock, or the top of the discard pile
//   2. DISCARD — put one card down, which may also declare a close
//
// You hold 7 cards. After drawing you hold 8. You must discard back to 7.
// Closing is checked on the 7 cards you keep, not the 8 you held.

const HAND_SIZE = 7;

// Return the next seat clockwise (starting one step after `from`) that is in
// `active`. Falls back to `from` if no other active seat exists.
function nextActiveFrom(active, from, n) {
  for (let step = 1; step <= n; step++) {
    const seat = (from + step) % n;
    if (active.includes(seat)) return seat;
  }
  return from;
}

// Next seat that still takes a turn after `state.turn`.
function nextActiveTurn(state) {
  return nextActiveFrom(state.active, state.turn, state.hands.length);
}

// Start a fresh round. `active` is the list of seat indices still in the game;
// eliminated seats get an empty hand and are skipped by the deal and the turns.
function fiveCardPoker(state) {
  return !!(state && modes.isPoker(state.gameMode));
}

function closeCheck(state, kept) {
  if (fiveCardPoker(state)) return poker.canCloseFive(kept);
  return canClose(kept, totalOf(state), modeOf(state));
}

function startRound(playerCount, rng = Math.random, dealer = null, active = null, handSize = HAND_SIZE) {
  if (playerCount < 2 || playerCount > 7) {
    throw new Error('Chinchon takes 2 to 7 players');
  }

  if (active === null) {
    active = Array.from({ length: playerCount }, (_, i) => i);
  }
  if (!active.length) {
    throw new Error('a round needs at least one active player');
  }

  const deck = shuffle(buildDeck(), rng);

  // The dealer deals to their left first and plays LAST.
  // Default dealer is the last seat, so player 0 leads the first round.
  // Dealer and first-to-play both skip any eliminated seat.
  let dealerIndex = dealer === null ? playerCount - 1 : dealer % playerCount;
  if (!active.includes(dealerIndex)) {
    dealerIndex = nextActiveFrom(active, dealerIndex, playerCount);
  }
  const firstToPlay = nextActiveFrom(active, dealerIndex, playerCount);

  const hands = new Array(playerCount);
  for (let seat = 0; seat < playerCount; seat++) {
    hands[seat] = active.includes(seat) ? deck.splice(0, handSize === poker.HAND_SIZE ? poker.HAND_SIZE : HAND_SIZE) : [];
  }

  // One card is turned face up beside the stock. Anyone may take it.
  const discard = [deck.pop()];

  return {
    hands,
    stock: deck,
    discard,
    dealer: dealerIndex,
    turn: firstToPlay,
    active,
    phase: 'draw',    // 'draw' | 'discard' | 'closed' | 'over'
    closerIndex: null,
    lastDrawn: null,
    lastDrawnFrom: null,
    gameMode: modes.CLASSIC,
    handSize: handSize === poker.HAND_SIZE ? poker.HAND_SIZE : HAND_SIZE,
  };
}

// The deal passes to the left after every round, skipping eliminated players.
function nextDealer(state) {
  return nextActiveFrom(state.active, state.dealer, state.hands.length);
}

// Deal the next round of a match. The deal passes one seat to the left (R12),
// so the first player also moves on one seat: whoever played first last round
// is not first again. Eliminated (or spectating) seats are skipped.
// `prev` is the round that just ended; `active` the seats still playing.
function startNextRound(prev, playerCount, rng = Math.random, active = null) {
  if (active === null) {
    active = Array.from({ length: playerCount }, (_, i) => i);
  }
  const from = Number.isInteger(prev && prev.dealer) ? prev.dealer % playerCount : playerCount - 1;
  const dealer = nextActiveFrom(active, from, playerCount);
  const pokerTable = modes.isPoker(prev && prev.gameMode);
  const next = startRound(playerCount, rng, dealer, active, pokerTable ? poker.HAND_SIZE : HAND_SIZE);
  next.gameMode = modes.normalize(prev && prev.gameMode);
  next.handSize = pokerTable ? poker.HAND_SIZE : HAND_SIZE;
  return next;
}

// First deal of a match. A brand-new table uses the default dealer (last seat),
// so seat 0 leads. A rematch continues R12 from the previous match's last
// dealer, so the same seat (often the host) is not first every game.
function startMatchRound(playerCount, rng = Math.random, prev = null, active = null) {
  if (prev && Number.isInteger(prev.dealer)) {
    return startNextRound(prev, playerCount, rng, active);
  }
  const next = startRound(playerCount, rng, null, active);
  next.gameMode = modes.normalize(prev && prev.gameMode);
  return next;
}

function topOfDiscard(state) {
  return state.discard[state.discard.length - 1] || null;
}

// If the stock runs dry, turn the discard pile back over and reshuffle,
// keeping the visible top card in place.
function replenishStock(state, rng = Math.random) {
  if (state.stock.length > 0) return false;
  if (state.discard.length <= 1) return false;

  const top = state.discard.pop();
  state.stock = shuffle(state.discard, rng);
  state.discard = [top];
  return true;
}

function drawFromStock(state, rng = Math.random) {
  if (state.phase !== 'draw') return { ok: false, reason: 'not the draw phase' };

  const reshuffled = replenishStock(state, rng);
  if (state.stock.length === 0) {
    // Truly out of cards: the round ends with nobody closing.
    state.phase = 'over';
    return { ok: false, reason: 'stock exhausted', roundOver: true };
  }

  const card = state.stock.pop();
  state.hands[state.turn].push(card);
  state.lastDrawn = card;
  state.lastDrawnFrom = 'stock';
  state.phase = 'discard';
  return { ok: true, card, reshuffled };
}

function drawFromDiscard(state) {
  if (state.phase !== 'draw') return { ok: false, reason: 'not the draw phase' };

  const card = state.discard.pop();
  if (!card) return { ok: false, reason: 'discard pile is empty' };

  state.hands[state.turn].push(card);
  state.lastDrawn = card;
  state.lastDrawnFrom = 'discard';
  state.phase = 'discard';
  return { ok: true, card };
}

// Discard one card. Set declareClose to attempt to end the round.
// `verdict` (optional): a pre-judged close, e.g. scoring.validateDeclaredClose()
// for a player who laid out their own melds. When given, it decides whether the
// close is real or a false close instead of the engine's own canClose search.
function discardCard(state, card, declareClose = false, verdict = null) {
  if (state.phase !== 'discard') return { ok: false, reason: 'not the discard phase' };

  const hand = state.hands[state.turn];
  const idx = hand.findIndex((x) => x.id === card.id);
  if (idx === -1) return { ok: false, reason: 'you do not hold that card' };

  // Any card may be discarded, including one just taken from the pile.
  // The 7 cards kept are what count for closing.
  const kept = [...hand.slice(0, idx), ...hand.slice(idx + 1)];

  if (declareClose) {
    const check = verdict || closeCheck(state, kept);
    if (!check.ok) {
      // FALSE CLOSE: hand is exposed, nobody scores, play continues.
      const closer = state.turn;
      state.hands[closer] = kept;
      // Classic R24: shown until their next discard (one full lap) or round end.
      // Minus 10: shown for the rest of this round.
      state.falseClose = {
        seat: closer,
        hand: [...kept],
        reason: check.reason,
        untilRoundEnd: modes.falseCloseUntilRoundEnd(modeOf(state)),
      };
      state.discard.push(card);
      state.lastDrawn = null;
      state.lastDrawnFrom = null;
      state.phase = 'draw';
      state.turn = nextActiveTurn(state);
      return {
        ok: true,
        falseClose: true,
        reason: check.reason,
        revealedHand: kept,
        revealedBy: closer,
      };
    }

    state.hands[state.turn] = kept;
    state.discard.push(card);
    state.lastDrawn = null;
    state.lastDrawnFrom = null;
    state.falseClose = null;
    state.closerIndex = state.turn;
    state.phase = 'closed';
    return { ok: true, closed: true, closerIndex: state.turn, check };
  }

  state.hands[state.turn] = kept;
  state.discard.push(card);
  // Classic R24: the exposed hand is stale once its owner has discarded again.
  // Minus 10 keeps it up until the next round (untilRoundEnd).
  if (state.falseClose && state.falseClose.seat === state.turn && !state.falseClose.untilRoundEnd) {
    state.falseClose = null;
  }
  state.lastDrawn = null;
  state.lastDrawnFrom = null;
  state.phase = 'draw';
  state.turn = nextActiveTurn(state);
  return { ok: true, nextPlayer: state.turn };
}

// The mover's match total, if the caller recorded it (state.totals). Passed
// through for compatibility; R47: it no longer limits whether a close is legal.
function totalOf(state) {
  return state && Array.isArray(state.totals) && Number.isFinite(state.totals[state.turn]) ? state.totals[state.turn] : null;
}

function modeOf(state) {
  return modes.normalize(state && state.gameMode);
}

// Highest deadwood first; ties go by card id so a timeout discard is stable.
function highestValueCard(hand) {
  if (!Array.isArray(hand) || !hand.length) return null;
  return hand.slice().sort((a, b) => cardValue(b) - cardValue(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
}

// Leftover points of the cards kept after throwing `card`. Lower is better.
function keptDeadwood(hand, card, state) {
  const kept = hand.filter((c) => c.id !== card.id);
  if (!kept.length) return 0;
  if (fiveCardPoker(state)) return poker.bestFiveSplit(kept).deadwood;
  return bestSplit(kept).deadwood;
}

// Smoking Break timeout on the discard phase (R67, 29 Dec 2026).
// Never throw a wild (1 de Oros) unless every card in hand is wild.
// Prefer the discard that leaves the lowest leftover on the kept hand;
// ties go to the last-drawn non-wild card, then the highest-value card.
function timeoutDiscardChoice(state) {
  const hand = (state && state.hands && state.hands[state.turn]) || [];
  if (!hand.length) return null;
  const allWild = hand.every(isWild);
  const pool = allWild ? hand.slice() : hand.filter((c) => !isWild(c));
  if (!pool.length) return highestValueCard(hand);
  const lastId = state && state.lastDrawn ? state.lastDrawn.id : null;
  pool.sort((a, b) => {
    const deadA = keptDeadwood(hand, a, state);
    const deadB = keptDeadwood(hand, b, state);
    if (deadA !== deadB) return deadA - deadB;
    const aLast = lastId && a.id === lastId && (allWild || !isWild(a));
    const bLast = lastId && b.id === lastId && (allWild || !isWild(b));
    if (aLast !== bLast) return aLast ? -1 : 1;
    return cardValue(b) - cardValue(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  return pool[0];
}

// Best legal close at timeout, using the same mode / R47 gate as closeOptions.
// Returns null when the 8-card hand cannot close, so a timeout never false-closes.
function timeoutCloseChoice(state) {
  const opts = closeOptions(state);
  return opts.length ? opts[0] : null;
}

// Discard-phase timeout: close with the engine's best legal close when one
// exists; otherwise throw timeoutDiscardChoice. Never declares a false close.
function timeoutDiscardPlay(state) {
  if (!state || state.phase !== 'discard') return { ok: false, reason: 'not the discard phase' };
  const close = timeoutCloseChoice(state);
  if (close) {
    // closeOptions already required canClose on the kept seven, so this
    // declareClose cannot become a false close.
    const res = discardCard(state, close.discard, true);
    return { ...res, card: close.discard };
  }
  const card = timeoutDiscardChoice(state);
  if (!card) return { ok: false, reason: 'no card to discard' };
  const res = discardCard(state, card, false);
  return { ...res, card };
}

// Could the current player close if they discarded this card?
function closeOptions(state) {
  const hand = state.hands[state.turn];
  if (state.phase !== 'discard') return [];

  const options = [];
  for (let i = 0; i < hand.length; i++) {
    const kept = [...hand.slice(0, i), ...hand.slice(i + 1)];
    const check = closeCheck(state, kept);
    if (check.ok) options.push({ discard: hand[i], reason: check.reason, score: check.score });
  }
  // Best close first: lowest score, then (Nov 3, 2026) the HIGHEST-value
  // discard among equal closes, so a bot throws the 7 and keeps the 1.
  options.sort((a, b) => a.score - b.score || byDiscardPreference(a.discard, b.discard));
  return options;
}

module.exports = {
  HAND_SIZE,
  startRound,
  startNextRound,
  startMatchRound,
  topOfDiscard,
  replenishStock,
  nextDealer,
  nextActiveTurn,
  drawFromStock,
  drawFromDiscard,
  discardCard,
  closeOptions,
  highestValueCard,
  timeoutDiscardChoice,
  timeoutCloseChoice,
  timeoutDiscardPlay,
};
