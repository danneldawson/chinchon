'use strict';

const { cardValue } = require('./cards');
const { isValidMeld, orderRun } = require('./melds');
const { canClose, bestSplit, validateDeclaredClose } = require('./scoring');
const { canAttach, isLocked, layoffOrder } = require('./layoff');
const modes = require('./game-modes');

// INTERACTIVE LAY-OFF
//
// Same rules as the automatic resolver, but each player acts explicitly and
// must declare themselves ready before they are scored. Nothing a player
// claims is trusted: every meld is re-validated, every attach is re-checked,
// and cards are verified to actually be in that player's hand.
//
// Flow:
//   beginLayoff(hands, closerIndex, active, declared) -> state, or a rejection
//   layMeld(state, cards)            -> current player puts a combination down
//   attachCard(state, card, meldIdx) -> current player sheds one card
//   declareReady(state)              -> "count me", advances to the next player
//   state.phase === 'done'           -> state.scores is final

function hasCards(hand, cards) {
  const pool = new Map();
  for (const c of hand) pool.set(c.id, (pool.get(c.id) || 0) + 1);
  for (const c of cards) {
    const n = pool.get(c.id) || 0;
    if (n === 0) return false;
    pool.set(c.id, n - 1);
  }
  return true;
}

function removeCards(hand, cards) {
  const out = [...hand];
  for (const c of cards) {
    const i = out.findIndex((x) => x.id === c.id);
    if (i !== -1) out.splice(i, 1);
  }
  return out;
}

// `declared` is the closer's own declaration (Oct 8, 2026: the closer lays their
// groups face up). It is either the verdict of scoring.validateDeclaredClose()
// ({ ok, kind, melds, leftovers }) or a plain array of melds. Its melds go on the
// table exactly as declared and the closer's leftover is whatever they did NOT
// declare -- never the engine's own split. Without a declaration (bots) the
// engine's best split is used.
function beginLayoff(hands, closerIndex, active = null, declared = null, mode = null) {
  const closerHand = hands[closerIndex];
  let verdict = null;
  if (Array.isArray(declared) && declared.length) {
    verdict = validateDeclaredClose(closerHand, declared, null, mode);
  } else if (declared && Array.isArray(declared.melds)) {
    verdict = declared.ok === false ? declared : validateDeclaredClose(closerHand, declared.melds, null, mode);
  }

  let melds;
  let leftovers;
  let chinchon;
  if (verdict) {
    if (!verdict.ok) {
      return { valid: false, reason: verdict.reason, revealedHand: closerHand, closerIndex };
    }
    chinchon = verdict.kind === 'chinchon';
    melds = verdict.melds.map((m) => orderRun(m.map((c) => ({ ...c }))));
    leftovers = [...verdict.leftovers];
  } else {
    const check = canClose(closerHand, null, mode);
    if (!check.ok) {
      return {
        valid: false,
        reason: check.reason,
        revealedHand: closerHand,
        closerIndex,
      };
    }
    chinchon = check.reason === 'chinchon';
    melds = chinchon ? [closerHand] : check.split.melds.map((m) => [...m]);
    leftovers = chinchon ? [] : [...check.split.leftovers];
  }

  if (chinchon && modes.chinchonWinsMatch(mode)) {
    return {
      valid: true,
      phase: 'done',
      chinchon: true,
      winner: closerIndex,
      closerIndex,
      table: [closerHand],
      owners: [closerIndex],
      scores: hands.map(() => 0),
      gameOver: true,
    };
  }

  return {
    valid: true,
    phase: 'layoff',
    chinchon: false,
    closerIndex,
    table: melds,
    // Seat that laid each table meld (parallel to `table`), for the felt view.
    owners: melds.map(() => closerIndex),
    // R42 (Nov 3, 2026): after a clean close (-10, nothing left over) the
    // closer's melds are locked and nobody may attach to them. Parallel to
    // `table`; melds laid later in the lay-off are always open.
    locked: melds.map(() => leftovers.length === 0),
    hands: hands.map((h) => [...h]),
    // Cards still in each hand. The closer's melds are already on the table,
    // so they hold only what they did not declare.
    remaining: hands.map((h, i) => (i === closerIndex ? [...leftovers] : [...h])),
    // The closer's leftover is fixed by what they declared (or the engine split
    // for bots); none at all means a clean close (-10).
    closerLeftovers: leftovers,
    // Closer already placed their melds on the table; their leftover waits.
    placed: hands.map((_, i) => (i === closerIndex ? melds.length : 0)),
    // The rotation STARTS at the closer (their game is already face up) and goes
    // round the table, WRAPPING, until every active player has declared ready.
    // The wrap is the closer's last word: the leftover that did not fit when
    // they laid their game may fit once the others have laid theirs — and a card
    // they shed can open the way for a player later in the order.
    order: [closerIndex, ...layoffOrder(hands.length, closerIndex, active)],
    turnPointer: 0,
    ready: hands.map(() => false),
    // Dec 15, 2026 (Dannel): the lay-off goes round the table twice. Each
    // player gets two turns (laying the close was the closer's first), and is
    // counted when their second turn ends. Replaces "Not yet" (R28).
    // openPastCloser() spends the closer's first turn on the close itself.
    // Dec 28, 2026 (Dannel): with only 2 active players in the hand there is
    // no other opponent who can extend the table, so one pass is enough.
    turns: hands.map(() => 0),
    scores: hands.map(() => null),
    gameOver: false,
    declared: !!verdict,
    gameMode: modes.normalize(mode),
    allowLayoffs: modes.allowLayoffs(mode),
    layoffTurns: layoffTurnsForOrder(
      [closerIndex, ...layoffOrder(hands.length, closerIndex, active)],
      mode,
    ),
  };
}

// Count seats still in this hand from the lay-off order (closer + others).
function activeSeatsInHand(state) {
  if (state && Array.isArray(state.order) && state.order.length) return state.order.length;
  if (state && Array.isArray(state.hands) && state.hands.length) return state.hands.length;
  return 0;
}

function layoffTurnsForOrder(order, mode) {
  const seats = Array.isArray(order) ? order.length : 0;
  if (seats > 0 && seats <= 2) return 1;
  return modes.layoffTurns(mode);
}

function closerCleanScore(state) {
  return modes.cleanCloseScore(state && state.gameMode);
}

// R44 (Nov 3, 2026, Dannel: "once this step of laying down melds is done, the
// turn should pass to the next player without the closer having to do
// anything else"). The game uses this right after beginLayoff: laying the
// melds was the closer's turn, so play moves straight to the next player and
// the closer never presses Ready / Not yet (lo.autoCloser, see advance()).
// Open the lay-off past the closer. A clean close (-10) is counted at
// once; otherwise the closer stays in the rotation for their last word (R29),
// which advance() plays for them when the rotation wraps back.
// Dec 9, 2026 (Dannel, refines R44): a human closer with a leftover is no
// longer played for. When the rotation wraps back to them they get Lay, Ready
// and Not yet like everyone else, so they can wait for others' melds and shed
// the leftover later ("that's what the not yet button is for"). Pass
// { manualCloser: true } for that; bots keep the automatic last word.
function openPastCloser(lo, opts = {}) {
  if (!lo || !lo.valid || lo.phase !== 'layoff') return lo;
  const c = lo.closerIndex;
  lo.autoCloser = !(opts.manualCloser && lo.closerLeftovers.length > 0);
  turnsOf(lo)[c] = 1; // laying the close was the closer's first turn
  if (lo.closerLeftovers.length === 0) {
    lo.ready[c] = true;
    lo.scores[c] = closerCleanScore(lo);
  }
  advance(lo);
  return lo;
}

function currentPlayer(state) {
  if (state.phase !== 'layoff') return null;
  const seat = state.order[state.turnPointer];
  return seat === undefined ? null : seat;
}

// Move on to the next player who has NOT declared ready, wrapping around the
// table. The lay-off only ends when every active player is ready, so the order
// keeps returning to anyone holding their turn open (see passTurn).
function advance(state) {
  const n = state.order.length;
  const from = state.turnPointer;
  for (let step = 1; step <= n; step++) {
    const i = (from + step) % n;
    const seat = state.order[i];
    if (state.ready[seat]) continue;
    state.turnPointer = i;
    // R44: the closer never takes a turn by hand. Their last word on the wrap
    // (R29) is played for them: every leftover that fits an open meld is shed,
    // then they are counted, and the rotation moves on.
    if (state.autoCloser && seat === state.closerIndex) { closerLastWord(state); continue; }
    return seat;
  }
  state.phase = 'done';
  return null;
}

function closerLastWord(state) {
  const p = state.closerIndex;
  ensureWorking(state, p);
  const shed = [];
  let progressed = state.allowLayoffs !== false;
  while (progressed) {
    progressed = false;
    for (const card of state.remaining[p]) {
      const idx = state.table.findIndex((m, i) => !isLocked(state.locked, i) && canAttach(m, card));
      if (idx === -1) continue;
      state.table[idx] = orderRun([...state.table[idx], card]);
      state.remaining[p] = removeCards(state.remaining[p], [card]);
      shed.push({ card, meldIndex: idx });
      progressed = true;
      break;
    }
  }
  state.ready[p] = true;
  state.scores[p] = closerLeftoversOf(state).length === 0
    ? closerCleanScore(state)
    : state.remaining[p].reduce((s, c) => s + cardValue(c), 0);
  state.closerAuto = { shed, score: state.scores[p] };
}

// The closer's leftover as fixed at the close. (A lay-off restored from a save
// made before Oct 8, 2026 has no closerLeftovers; fall back to the engine split.)
function closerLeftoversOf(state) {
  if (Array.isArray(state.closerLeftovers)) return state.closerLeftovers;
  return canClose(state.hands[state.closerIndex]).split.leftovers;
}

// Initialise a player's working set the first time they act.
function ensureWorking(state, p) {
  if (p === state.closerIndex && state.placed[p] > 0 && state.remaining[p].length === 7) {
    // Closer: their declared melds are already on the table; only the cards
    // they did not declare remain (never re-derived from the engine's split).
    state.remaining[p] = [...closerLeftoversOf(state)];
  }
}

// A player lays one of their own combinations onto the table.
function layMeld(state, cards) {
  const p = currentPlayer(state);
  if (p === null) return { ok: false, reason: 'lay-off is over' };

  ensureWorking(state, p);

  if (!hasCards(state.remaining[p], cards)) {
    return { ok: false, reason: 'you do not hold those cards' };
  }
  if (!isValidMeld(cards)) {
    return { ok: false, reason: 'that is not a valid combination' };
  }

  state.table.push(orderRun(cards));
  if (Array.isArray(state.owners)) state.owners.push(p);
  if (Array.isArray(state.locked)) state.locked.push(false);
  state.remaining[p] = removeCards(state.remaining[p], cards);
  state.placed[p] += 1;
  return { ok: true, table: state.table };
}

// A player attaches one leftover card onto an existing table combination.
function attachCard(state, card, meldIndex) {
  const p = currentPlayer(state);
  if (p === null) return { ok: false, reason: 'lay-off is over' };

  ensureWorking(state, p);

  if (!hasCards(state.remaining[p], [card])) {
    return { ok: false, reason: 'you do not hold that card' };
  }
  const meld = state.table[meldIndex];
  if (!meld) return { ok: false, reason: 'no such combination on the table' };
  if (state.allowLayoffs === false || (state.gameMode && !modes.allowLayoffs(state.gameMode))) {
    return { ok: false, reason: 'lay-offs are not allowed in this mode' };
  }
  if (isLocked(state.locked, meldIndex)) {
    return { ok: false, reason: 'the closer went out for -10: nothing can be added to those melds' };
  }
  if (!canAttach(meld, card)) {
    return { ok: false, reason: 'that card does not fit that combination' };
  }

  state.table[meldIndex] = orderRun([...meld, card]);
  state.remaining[p] = removeCards(state.remaining[p], [card]);
  return { ok: true, table: state.table };
}

// Lay-off turns per player (Dec 15, 2026, Dannel: "auto rounds 2 after
// someone closes"). Ending a turn counts you only on your second turn, or at
// once if your hand is empty; otherwise you wait for the second round.
// Chinchon mode has no lay-offs, so one turn is enough (Dec 19, 2026).
// Two active players in the hand: one turn is enough (Dec 28, 2026).
const LAYOFF_TURNS = 2;

function layoffTurnsFor(state) {
  if (activeSeatsInHand(state) > 0 && activeSeatsInHand(state) <= 2) return 1;
  if (state && Number.isInteger(state.layoffTurns)) return state.layoffTurns;
  return modes.layoffTurns(state && state.gameMode);
}

// The closer's close is turn 1. With a leftover they still get the wrap
// (R29 last word), even when a 2-player hand gives everyone else one pass.
function turnsNeededFor(state, p) {
  const n = layoffTurnsFor(state);
  if (p === state.closerIndex && closerLeftoversOf(state).length > 0) return Math.max(n, 2);
  return n;
}

function turnsOf(state) {
  if (!Array.isArray(state.turns)) {
    // A lay-off saved before Dec 15, 2026: the closer has had their turn.
    state.turns = state.ready.map((_, i) => (i === state.closerIndex ? 1 : 0));
  }
  return state.turns;
}

function countPlayer(state, p) {
  const stuck = state.remaining[p];
  state.ready[p] = true;
  state.scores[p] = p === state.closerIndex && closerLeftoversOf(state).length === 0
    ? closerCleanScore(state) // clean close: nothing left over (-10, or 0 in Chinchon mode)
    : stuck.reduce((s, c) => s + cardValue(c), 0);
}

// End your lay-off turn. "Done — one more round" on the first of two, then
// "Ready — score my hand". A 2-player hand counts you on this first Done.
function declareReady(state) {
  const p = currentPlayer(state);
  if (p === null) return { ok: false, reason: 'lay-off is over' };

  ensureWorking(state, p);
  const turns = turnsOf(state);
  turns[p] += 1;
  const counted = turns[p] >= turnsNeededFor(state, p) || state.remaining[p].length === 0;
  if (counted) countPlayer(state, p);

  advance(state);

  return counted
    ? { ok: true, scoredPlayer: p, score: state.scores[p], phase: state.phase }
    : { ok: true, passed: p, phase: state.phase };
}

// Old "Not yet" (removed from the table Dec 15, 2026). Kept for older tabs:
// it ends the turn exactly like declareReady, so nobody can stall the round.
function passTurn(state) {
  const r = declareReady(state);
  return r.ok ? { ...r, passed: r.scoredPlayer != null ? r.scoredPlayer : r.passed } : r;
}

// Engine helper for the terminal client (play.js): the best play for a player.
// The browser game does NOT use it -- the Suggest button and its /api route
// were removed on Oct 8, 2026 (no hints).
function suggest(state, p) {
  const split = bestSplit(state.remaining[p]);
  const attachable = [];
  for (const card of split.leftovers) {
    for (let i = 0; i < state.table.length; i++) {
      if (isLocked(state.locked, i)) continue;
      if (canAttach(state.table[i], card)) {
        attachable.push({ card, meldIndex: i });
        break;
      }
    }
  }
  return { melds: split.melds, attachable };
}

module.exports = {
  beginLayoff,
  openPastCloser,
  currentPlayer,
  advance,
  layMeld,
  attachCard,
  declareReady,
  passTurn,
  suggest,
  LAYOFF_TURNS,
  layoffTurnsFor,
  turnsNeededFor,
  activeSeatsInHand,
  hasCards,
};
