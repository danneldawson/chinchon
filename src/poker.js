'use strict';

// Chin-Poquer (Phase 1 test prototype, Dec 28, 2026).
// A 5-hand ticket run on top of family Chinchón: antes, opening bets,
// one mid-hand raise, then a close-as-showdown. Play chips are never Coins.
// House rules R37 (12–1 wrap) and R38 (wild = 0) come from the existing
// meld / scoring engine.

const scoring = require('./scoring');
const melds = require('./melds');
const { cardValue } = require('./cards');

const MODE_ID = 'poker';
const DISPLAY_NAME = 'Chin-Poquer';
const STARTING_CHIPS = 1000;
const ANTE = 50;
const RAISE_SMALL = 50;
const RAISE_LARGE = 100;
const MAX_RAISES = 2;
const HANDS_PER_RUN = 5;
const DAILY_TICKETS = 3;
const DEFAULT_HAND_SIZE = 7;

function normalizeHandSize(value) {
  return Number(value) === 5 ? 5 : DEFAULT_HAND_SIZE;
}

// 5-card Chinchón: all five cards in one same-suit run. Same wild rule as the
// 7-card Chinchón meld: at most one substitute 1 of Oros, and a natural 1 of
// Oros in an Oros run is allowed. Five of a kind is a legal close, not this top hand.
function isFiveCardChinchon(hand) {
  return Array.isArray(hand) && hand.length === 5 && melds.isValidRun(hand);
}

function fiveDeadwood(cards) {
  return (cards || []).reduce((sum, card) => sum + cardValue(card), 0);
}

function bestFiveSplit(hand) {
  const cards = Array.isArray(hand) ? hand.slice() : [];
  if (isFiveCardChinchon(cards)) {
    return { melds: [cards], leftovers: [], deadwood: 0, chinchon: true };
  }
  let best = { melds: [], leftovers: cards.slice(), deadwood: fiveDeadwood(cards), chinchon: false };
  const found = scoring.allMelds(cards);
  for (const meld of found) {
    const ids = new Set(meld.map((c) => c.id));
    const leftovers = cards.filter((c) => !ids.has(c.id));
    const deadwood = fiveDeadwood(leftovers);
    if (deadwood < best.deadwood || (deadwood === best.deadwood && leftovers.length < best.leftovers.length)) {
      best = { melds: [meld], leftovers, deadwood, chinchon: false };
    }
  }
  return best;
}

function canCloseFive(kept) {
  if (!Array.isArray(kept) || kept.length !== 5) return { ok: false, reason: 'a close needs 5 kept cards' };
  const split = bestFiveSplit(kept);
  if (split.chinchon) return { ok: true, reason: 'chinchon', score: 0, split };
  if (!split.melds.length || split.melds[0].length < 3) return { ok: false, reason: 'need a meld of 3', split };
  return { ok: true, reason: 'closed with leftover', score: split.deadwood, split };
}

function validateFiveClose(kept, groups) {
  if (!Array.isArray(kept) || kept.length !== 5) return { ok: false, reason: 'a close needs 5 kept cards' };
  if (!Array.isArray(groups) || !groups.length) return { ok: false, reason: 'no combinations declared' };
  const keptIds = new Set(kept.map((c) => c.id));
  const used = new Set();
  for (const group of groups) {
    if (!Array.isArray(group) || group.length < 3) return { ok: false, reason: 'need a meld of 3' };
    for (const card of group) {
      if (!card || !keptIds.has(card.id)) return { ok: false, reason: 'a declared card is not in the kept hand' };
      if (used.has(card.id)) return { ok: false, reason: 'a card is in two combinations' };
      used.add(card.id);
    }
    if (!melds.isValidMeld(group)) return { ok: false, reason: 'combination is not valid' };
  }
  const leftovers = kept.filter((c) => !used.has(c.id));
  const chinchon = groups.length === 1 && groups[0].length === 5 && melds.isValidRun(groups[0]);
  return {
    ok: true,
    kind: chinchon ? 'chinchon' : 'leftover',
    reason: chinchon ? 'chinchon' : 'closed with leftover',
    score: chinchon ? 0 : fiveDeadwood(leftovers),
    melds: groups.map((g) => [...g]),
    leftovers,
    split: { melds: groups, leftovers, deadwood: fiveDeadwood(leftovers), chinchon },
  };
}

const ACTIONS = Object.freeze(['check', 'call', 'raise50', 'raise100', 'allin', 'fold']);

function utcDay(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

// Monday-start UTC week id (YYYY-MM-DD of that Monday).
function weekId(now = Date.now()) {
  const d = new Date(now);
  const day = d.getUTCDay();
  const mondayOffset = (day + 6) % 7;
  d.setUTCDate(d.getUTCDate() - mondayOffset);
  return d.toISOString().slice(0, 10);
}

function zeros(n) {
  return Array.from({ length: n }, () => 0);
}

function falses(n) {
  return Array.from({ length: n }, () => false);
}

function createRun(playerCount, handSize) {
  const n = Math.max(2, Math.min(7, playerCount | 0));
  return {
    handSize: normalizeHandSize(handSize),
    chips: Array.from({ length: n }, () => STARTING_CHIPS),
    pot: 0,
    hand: 0,
    knockouts: zeros(n),
    stage: 'idle', // idle | opening | play | mid | showdown | runOver
    folded: falses(n),
    allIn: falses(n),
    contrib: zeros(n),
    currentBet: 0,
    raises: 0,
    toAct: 0,
    acted: falses(n),
    midRaiseUsed: false,
    midRaiser: null,
    lastShowdown: null,
    knockoutFlash: [],
    scoopSeat: null,
    firstToAct: 0,
    knockedOut: falses(n),
  };
}

function seatsWithChips(run) {
  return run.chips.map((c, i) => (c > 0 ? i : -1)).filter((i) => i >= 0);
}

function liveSeats(run) {
  return run.chips.map((_, i) => i).filter((i) => run.chips[i] > 0 || run.contrib[i] > 0 || run.allIn[i]).filter((i) => !run.folded[i] && (run.chips[i] > 0 || run.allIn[i] || run.stage !== 'idle'));
}

function inHand(run, seat) {
  return !run.folded[seat] && (run.chips[seat] > 0 || run.allIn[seat] || run.contrib[seat] > 0);
}

function stillInHand(run) {
  return run.folded.map((_, i) => i).filter((i) => !run.folded[i] && (run.chips[i] > 0 || run.allIn[i]));
}

function canStillBet(run, seat) {
  return !run.folded[seat] && !run.allIn[seat] && run.chips[seat] > 0;
}

function nextToAct(run, from) {
  const n = run.chips.length;
  for (let step = 1; step <= n; step++) {
    const seat = (from + step) % n;
    if (canStillBet(run, seat) && needsAction(run, seat)) return seat;
  }
  return null;
}

function needsAction(run, seat) {
  if (!canStillBet(run, seat)) return false;
  if (run.contrib[seat] < run.currentBet) return true;
  return !run.acted[seat];
}

function bettingSettled(run) {
  if (stillInHand(run).length <= 1) return true;
  for (let i = 0; i < run.chips.length; i++) {
    if (needsAction(run, i)) return false;
  }
  return true;
}

function putChips(run, seat, amount) {
  const want = Math.max(0, Math.floor(Number(amount) || 0));
  const pay = Math.min(run.chips[seat], want);
  run.chips[seat] -= pay;
  run.contrib[seat] += pay;
  run.pot += pay;
  if (run.chips[seat] === 0) run.allIn[seat] = true;
  return pay;
}

function postAntes(run) {
  run.pot = 0;
  run.contrib = zeros(run.chips.length);
  run.folded = falses(run.chips.length);
  run.allIn = falses(run.chips.length);
  run.acted = falses(run.chips.length);
  run.currentBet = 0;
  run.raises = 0;
  run.midRaiseUsed = false;
  run.midRaiser = null;
  run.scoopSeat = null;
  run.knockoutFlash = [];
  run.lastShowdown = null;
  for (let i = 0; i < run.chips.length; i++) {
    if (run.chips[i] <= 0) {
      run.folded[i] = true;
      continue;
    }
    putChips(run, i, ANTE);
  }
  // Antes sit in the pot; betting contrib resets so Check is legal at 0.
  run.contrib = zeros(run.chips.length);
}

function startHand(run, firstToAct) {
  if (run.stage === 'runOver') return { ok: false, reason: 'run over' };
  const alive = seatsWithChips(run);
  if (alive.length <= 1) {
    run.stage = 'runOver';
    return { ok: false, reason: 'run over', runOver: true };
  }
  if (run.hand >= HANDS_PER_RUN) {
    run.stage = 'runOver';
    return { ok: false, reason: 'run over', runOver: true };
  }
  run.hand += 1;
  postAntes(run);
  run.stage = 'opening';
  const start = Number.isInteger(firstToAct) ? firstToAct : alive[0];
  run.firstToAct = start;
  run.toAct = canStillBet(run, start) ? start : (nextToAct(run, start) ?? start);
  if (bettingSettled(run)) finishBetting(run);
  return { ok: true, hand: run.hand, pot: run.pot, toAct: run.toAct };
}

function legalActions(run, seat) {
  if (run.stage !== 'opening' && run.stage !== 'mid') return [];
  if (run.toAct !== seat || !canStillBet(run, seat)) return [];
  const toCall = Math.max(0, run.currentBet - run.contrib[seat]);
  const out = [];
  if (run.stage === 'mid') {
    if (toCall > 0) out.push('call');
    out.push('fold');
    if (run.chips[seat] > 0 && toCall >= run.chips[seat]) out.push('allin');
    return out;
  }
  if (toCall === 0) out.push('check');
  else out.push('call');
  if (run.raises < MAX_RAISES && run.chips[seat] > toCall + RAISE_SMALL) out.push('raise50');
  if (run.raises < MAX_RAISES && run.chips[seat] > toCall + RAISE_LARGE) out.push('raise100');
  if (run.chips[seat] > 0) out.push('allin');
  out.push('fold');
  return out;
}

function applyBet(run, seat, action) {
  const act = String(action || '');
  if (run.stage !== 'opening' && run.stage !== 'mid') return { ok: false, reason: 'no betting now' };
  if (run.toAct !== seat) return { ok: false, reason: 'not your turn' };
  const allowed = legalActions(run, seat);
  if (!allowed.includes(act) && !(act === 'allin' && allowed.includes('call') && run.chips[seat] <= Math.max(0, run.currentBet - run.contrib[seat]))) {
    // All-in is always a legal way to call when short.
    if (!(act === 'allin' && canStillBet(run, seat))) return { ok: false, reason: 'illegal action' };
  }

  const toCall = Math.max(0, run.currentBet - run.contrib[seat]);

  if (act === 'fold') {
    run.folded[seat] = true;
    run.acted[seat] = true;
  } else if (act === 'check') {
    if (toCall !== 0) return { ok: false, reason: 'cannot check' };
    run.acted[seat] = true;
  } else if (act === 'call') {
    putChips(run, seat, toCall);
    run.acted[seat] = true;
  } else if (act === 'raise50' || act === 'raise100') {
    if (run.stage === 'mid') return { ok: false, reason: 'call or fold' };
    if (run.raises >= MAX_RAISES) return { ok: false, reason: 'raise cap' };
    const bump = act === 'raise50' ? RAISE_SMALL : RAISE_LARGE;
    const target = run.currentBet + bump;
    const need = target - run.contrib[seat];
    if (run.chips[seat] < need) return { ok: false, reason: 'not enough chips' };
    putChips(run, seat, need);
    run.currentBet = target;
    run.raises += 1;
    run.acted = falses(run.chips.length);
    run.acted[seat] = true;
  } else if (act === 'allin') {
    const stack = run.chips[seat];
    putChips(run, seat, stack);
    if (run.contrib[seat] > run.currentBet) {
      if (run.stage === 'opening' && run.raises < MAX_RAISES) run.raises += 1;
      run.currentBet = run.contrib[seat];
      run.acted = falses(run.chips.length);
    }
    run.acted[seat] = true;
  } else {
    return { ok: false, reason: 'unknown action' };
  }

  const remaining = stillInHand(run);
  if (remaining.length <= 1) {
    return scoop(run, remaining[0]);
  }
  if (bettingSettled(run)) {
    finishBetting(run);
    return { ok: true, settled: true, stage: run.stage };
  }
  run.toAct = nextToAct(run, seat);
  if (run.toAct == null) {
    finishBetting(run);
    return { ok: true, settled: true, stage: run.stage };
  }
  return { ok: true, toAct: run.toAct, stage: run.stage };
}

function finishBetting(run) {
  run.contrib = zeros(run.chips.length);
  run.currentBet = 0;
  run.raises = 0;
  run.acted = falses(run.chips.length);
  run.toAct = null;
  if (run.stage === 'opening' || run.stage === 'mid') run.stage = 'play';
}

function scoop(run, seat) {
  const winner = Number.isInteger(seat) ? seat : stillInHand(run)[0];
  if (Number.isInteger(winner)) {
    run.chips[winner] += run.pot;
  }
  const potWon = run.pot;
  run.pot = 0;
  run.scoopSeat = winner;
  run.stage = 'showdown';
  run.lastShowdown = {
    scoop: true,
    winners: Number.isInteger(winner) ? [winner] : [],
    pot: potWon,
    revealed: false,
    deadwood: run.chips.map(() => null),
    chinchon: run.chips.map(() => false),
  };
  applyKnockouts(run, Number.isInteger(winner) ? [winner] : []);
  return { ok: true, scoop: true, winner, pot: potWon, stage: run.stage };
}

function startMidRaise(run, seat, size) {
  if (run.stage !== 'play') return { ok: false, reason: 'not in play' };
  if (run.midRaiseUsed) return { ok: false, reason: 'raise already used' };
  if (!canStillBet(run, seat)) return { ok: false, reason: 'cannot raise' };
  const kind = size === 'allin' || size === 'all-in' ? 'allin' : (Number(size) === 100 ? 'raise100' : 'raise50');
  run.midRaiseUsed = true;
  run.midRaiser = seat;
  run.stage = 'mid';
  run.contrib = zeros(run.chips.length);
  run.currentBet = 0;
  run.raises = 0;
  run.acted = falses(run.chips.length);

  if (kind === 'allin') {
    putChips(run, seat, run.chips[seat]);
    run.currentBet = run.contrib[seat];
  } else {
    const bump = kind === 'raise100' ? RAISE_LARGE : RAISE_SMALL;
    if (run.chips[seat] < bump) {
      putChips(run, seat, run.chips[seat]);
      run.currentBet = run.contrib[seat];
    } else {
      putChips(run, seat, bump);
      run.currentBet = bump;
    }
  }
  run.acted[seat] = true;
  run.raises = 1;

  const remaining = stillInHand(run);
  if (remaining.length <= 1) return scoop(run, remaining[0]);
  run.toAct = nextToAct(run, seat);
  if (run.toAct == null) {
    finishBetting(run);
    return { ok: true, settled: true };
  }
  return { ok: true, toAct: run.toAct, stage: 'mid' };
}

function handScore(hand, handSize) {
  const cards = Array.isArray(hand) ? hand : [];
  const size = normalizeHandSize(handSize || (cards.length > 0 && cards.length <= 6 ? 5 : 7));
  if (size === 5) {
    const kept = cards.length === 6 ? bestKeptFive(cards) : cards;
    const split = bestFiveSplit(kept);
    return { deadwood: split.deadwood, chinchon: !!split.chinchon, split };
  }
  const split = scoring.bestSplit(cards);
  return {
    deadwood: split.deadwood,
    chinchon: !!split.chinchon || scoring.isChinchon(cards),
    split,
  };
}

function bestKeptFive(hand) {
  let best = hand.slice(0, 5);
  let bestScore = Infinity;
  for (let i = 0; i < hand.length; i++) {
    const kept = hand.slice(0, i).concat(hand.slice(i + 1));
    const score = bestFiveSplit(kept).deadwood;
    if (score < bestScore) {
      bestScore = score;
      best = kept;
    }
  }
  return best;
}

function showdown(run, hands) {
  const contenders = stillInHand(run);
  if (contenders.length <= 1) return scoop(run, contenders[0]);

  const scores = run.chips.map((_, i) => {
    if (run.folded[i] || !contenders.includes(i)) return { deadwood: null, chinchon: false };
    return handScore(hands[i] || [], run.handSize);
  });

  const chin = contenders.filter((i) => scores[i].chinchon);
  let winners;
  if (chin.length) {
    winners = chin;
  } else {
    let best = Infinity;
    for (const i of contenders) best = Math.min(best, scores[i].deadwood);
    winners = contenders.filter((i) => scores[i].deadwood === best);
  }

  const potWon = run.pot;
  const share = Math.floor(potWon / winners.length);
  let rem = potWon - share * winners.length;
  for (const w of winners) {
    run.chips[w] += share + (rem > 0 ? 1 : 0);
    if (rem > 0) rem -= 1;
  }
  run.pot = 0;
  run.stage = 'showdown';
  run.scoopSeat = null;
  run.lastShowdown = {
    scoop: false,
    winners: winners.slice(),
    pot: potWon,
    revealed: true,
    deadwood: scores.map((s) => s.deadwood),
    chinchon: scores.map((s) => s.chinchon),
  };
  applyKnockouts(run, winners);
  return { ok: true, winners, pot: potWon, scores, stage: run.stage };
}

function applyKnockouts(run, winners) {
  const flash = [];
  const credit = Array.isArray(winners) && winners.length ? winners[0] : null;
  for (let i = 0; i < run.chips.length; i++) {
    if (run.chips[i] === 0 && !run._countedOut) {
      // counted below via previous chips? We mark outs on a side list.
    }
  }
  if (!Array.isArray(run.knockedOut)) run.knockedOut = falses(run.chips.length);
  for (let i = 0; i < run.chips.length; i++) {
    if (run.chips[i] === 0 && !run.knockedOut[i] && (run.hand > 0)) {
      // Only count a knockout if they actually sat this run with chips at some point.
      run.knockedOut[i] = true;
      flash.push(i);
      if (Number.isInteger(credit) && credit !== i) run.knockouts[credit] += 1;
    }
  }
  run.knockoutFlash = flash;
}

function playersLeft(run) {
  return seatsWithChips(run).length;
}

function runShouldEnd(run) {
  return run.hand >= HANDS_PER_RUN || playersLeft(run) <= 1;
}

function finishHand(run) {
  if (runShouldEnd(run)) {
    run.stage = 'runOver';
    return { ok: true, runOver: true };
  }
  run.stage = 'idle';
  return { ok: true, runOver: false };
}

function finishingOrder(run) {
  return run.chips
    .map((stack, seat) => ({ seat, stack }))
    .sort((a, b) => b.stack - a.stack || a.seat - b.seat);
}

function chooseBotBet(run, seat, hand, rng = Math.random) {
  const legal = legalActions(run, seat);
  if (!legal.length) {
    if (canStillBet(run, seat) && run.chips[seat] <= Math.max(0, run.currentBet - run.contrib[seat])) return 'allin';
    return legal[0] || 'fold';
  }
  const score = handScore(hand || [], run.handSize);
  const dw = score.deadwood;
  const five = normalizeHandSize(run.handSize) === 5;
  const strong = five ? 6 : 8;
  const weakMid = five ? 12 : 15;
  const foldMid = five ? 16 : 20;
  const toCall = Math.max(0, run.currentBet - run.contrib[seat]);
  const roll = typeof rng === 'function' ? rng() : Math.random();

  if (run.stage === 'mid') {
    if (score.chinchon || dw <= strong) return legal.includes('call') ? 'call' : (legal.includes('allin') ? 'allin' : 'fold');
    if (toCall >= 100 && dw >= weakMid && roll < 0.7) return 'fold';
    if (dw >= foldMid && roll < 0.55) return 'fold';
    return legal.includes('call') ? 'call' : (legal.includes('allin') ? 'allin' : 'fold');
  }

  if (score.chinchon || dw <= (five ? 4 : 4)) {
    if (legal.includes('raise100') && roll < 0.35) return 'raise100';
    if (legal.includes('raise50') && roll < 0.7) return 'raise50';
    if (legal.includes('check')) return 'check';
    if (legal.includes('call')) return 'call';
  }
  if (dw <= (five ? 8 : 10)) {
    if (toCall === 0) {
      if (legal.includes('raise50') && roll < 0.2) return 'raise50';
      return legal.includes('check') ? 'check' : legal[0];
    }
    if (toCall >= 150 && roll < 0.4 && legal.includes('fold')) return 'fold';
    return legal.includes('call') ? 'call' : (legal.includes('allin') ? 'allin' : 'fold');
  }
  // Weak hand: check, occasional bluff, fold to pressure.
  if (toCall === 0) {
    if (legal.includes('raise50') && roll < 0.12) return 'raise50';
    return legal.includes('check') ? 'check' : legal[0];
  }
  if (toCall >= 50 && roll < 0.5 && legal.includes('fold')) return 'fold';
  if (legal.includes('call')) return 'call';
  if (legal.includes('allin') && run.chips[seat] <= toCall) return 'allin';
  return legal.includes('fold') ? 'fold' : legal[0];
}

function chooseBotMidRaise(run, seat, hand, rng = Math.random) {
  if (run.stage !== 'play' || run.midRaiseUsed || !canStillBet(run, seat)) return null;
  const score = handScore(hand || [], run.handSize);
  const five = normalizeHandSize(run.handSize) === 5;
  const roll = typeof rng === 'function' ? rng() : Math.random();
  if (score.chinchon || score.deadwood <= (five ? 3 : 3)) return roll < 0.55 ? 50 : 100;
  if (score.deadwood <= (five ? 5 : 6) && roll < 0.2) return 50;
  if (score.deadwood >= (five ? 14 : 18) && roll < 0.08) return 50; // rare bluff
  return null;
}

function viewFor(run, viewerSeat) {
  if (!run) return null;
  return {
    name: DISPLAY_NAME,
    handSize: normalizeHandSize(run.handSize),
    pot: run.pot,
    hand: run.hand,
    handsPerRun: HANDS_PER_RUN,
    stage: run.stage,
    toAct: run.toAct,
    currentBet: run.currentBet,
    raises: run.raises,
    maxRaises: MAX_RAISES,
    midRaiseUsed: run.midRaiseUsed,
    chips: run.chips.slice(),
    folded: run.folded.slice(),
    allIn: run.allIn.slice(),
    knockouts: run.knockouts.slice(),
    knockoutFlash: (run.knockoutFlash || []).slice(),
    lastShowdown: run.lastShowdown,
    scoopSeat: run.scoopSeat,
    yourChips: Number.isInteger(viewerSeat) ? run.chips[viewerSeat] : null,
    legal: Number.isInteger(viewerSeat) ? legalActions(run, viewerSeat) : [],
    canMidRaise: run.stage === 'play' && !run.midRaiseUsed && Number.isInteger(viewerSeat) && canStillBet(run, viewerSeat),
    runOver: run.stage === 'runOver',
    finishing: run.stage === 'runOver' ? finishingOrder(run) : null,
  };
}

module.exports = {
  MODE_ID,
  DISPLAY_NAME,
  STARTING_CHIPS,
  ANTE,
  RAISE_SMALL,
  RAISE_LARGE,
  MAX_RAISES,
  HANDS_PER_RUN,
  DAILY_TICKETS,
  DEFAULT_HAND_SIZE,
  normalizeHandSize,
  isFiveCardChinchon,
  bestFiveSplit,
  canCloseFive,
  validateFiveClose,
  ACTIONS,
  utcDay,
  weekId,
  createRun,
  seatsWithChips,
  stillInHand,
  startHand,
  legalActions,
  applyBet,
  startMidRaise,
  showdown,
  scoop,
  finishHand,
  runShouldEnd,
  playersLeft,
  finishingOrder,
  handScore,
  bestKeptFive,
  chooseBotBet,
  chooseBotMidRaise,
  viewFor,
  canStillBet,
};
