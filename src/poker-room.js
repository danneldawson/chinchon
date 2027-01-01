'use strict';

// Chin-Poquer room orchestration: antes, betting bots, showdown, run end.
// Play chips stay on the room; tickets / knockouts / weekly stacks persist
// through the account store and poker-week file.

const poker = require('./poker');
const scoring = require('./scoring');
const turn = require('./turn');
const modes = require('./game-modes');

function isPokerRoom(room) {
  return !!(room && modes.isPoker(room.gameMode || (room.match && room.match.gameMode)));
}

function bettingNow(room) {
  return isPokerRoom(room) && room.poker && (room.poker.stage === 'opening' || room.poker.stage === 'mid');
}

function skippedSeat(room, seat) {
  if (!isPokerRoom(room) || !room.poker) return false;
  if (room.match && room.match.players[seat] && room.match.players[seat].out) return true;
  return !!room.poker.folded[seat];
}

function handSizeOf(room) {
  return poker.normalizeHandSize(room && (room.pokerHandSize || (room.poker && room.poker.handSize) || (room.state && room.state.handSize)));
}

function startMatch(room) {
  room.pokerHandSize = handSizeOf(room);
  room.poker = poker.createRun(room.players.length, room.pokerHandSize);
  room.pokerTicketsConsumed = false;
}

function syncOuts(room) {
  if (!room.poker || !room.match) return;
  room.poker.chips.forEach((stack, i) => {
    if (stack <= 0) {
      if (!room.match.players[i].out) {
        room.match.players[i].out = true;
        if (!room.match.eliminatedOrder.includes(i)) room.match.eliminatedOrder.push(i);
      }
    }
  });
}

function activeChipSeats(room) {
  return room.poker.chips.map((c, i) => (c > 0 ? i : -1)).filter((i) => i >= 0);
}

function beginHand(room, { startNext = false, dealRng = Math.random } = {}) {
  if (!isPokerRoom(room) || !room.poker) return;
  const active = activeChipSeats(room);
  if (active.length <= 1 || room.poker.hand >= poker.HANDS_PER_RUN) {
    endRun(room);
    return;
  }
  const handSize = handSizeOf(room);
  if (startNext && room.state) {
    room.state.handSize = handSize;
    room.state = turn.startNextRound(room.state, room.players.length, dealRng, active);
  } else {
    room.state = turn.startRound(room.players.length, dealRng, null, active, handSize);
  }
  room.state.gameMode = modes.POKER;
  room.state.handSize = handSize;
  const started = poker.startHand(room.poker, room.state.turn);
  if (!started.ok) {
    endRun(room);
    return;
  }
  room.layoff = null;
  room.lastRound = null;
  if (room.poker.stage === 'showdown') settleShowdownPause(room);
}

function persistKnockouts(room, accounts) {
  if (!room.poker || !accounts) return;
  const flash = room.poker.knockoutFlash || [];
  if (!flash.length) return;
  const winners = (room.poker.lastShowdown && room.poker.lastShowdown.winners) || [];
  const creditSeat = winners[0];
  const winner = room.players[creditSeat];
  if (winner && winner.accountId && !winner.isBot) {
    accounts.addPokerKnockouts(winner.accountId, flash.filter((s) => s !== creditSeat).length);
  }
}

function revealHands(room) {
  const run = room.poker;
  const hands = room.state.hands;
  return room.players.map((p, i) => ({
    seat: i,
    name: p.name,
    folded: !!run.folded[i],
    chips: run.chips[i],
    hand: run.folded[i] || (run.lastShowdown && run.lastShowdown.scoop) ? [] : (hands[i] || []).slice(),
    deadwood: run.lastShowdown && run.lastShowdown.deadwood ? run.lastShowdown.deadwood[i] : null,
    chinchon: !!(run.lastShowdown && run.lastShowdown.chinchon && run.lastShowdown.chinchon[i]),
  }));
}

function settleShowdownPause(room) {
  syncOuts(room);
  room.lastRound = {
    poker: true,
    scoop: !!(room.poker.lastShowdown && room.poker.lastShowdown.scoop),
    winners: (room.poker.lastShowdown && room.poker.lastShowdown.winners) || [],
    pot: (room.poker.lastShowdown && room.poker.lastShowdown.pot) || 0,
    seats: revealHands(room),
    knockoutFlash: (room.poker.knockoutFlash || []).slice(),
  };
  if (room.state) room.state.phase = 'roundEnd';
  room.roundEndAt = Date.now();
}

function resolveClose(room, accounts) {
  if (!isPokerRoom(room) || !room.poker) return false;
  poker.showdown(room.poker, room.state.hands);
  persistKnockouts(room, accounts);
  settleShowdownPause(room);
  return true;
}

function continueAfterShowdown(room, dealRng = Math.random) {
  if (!isPokerRoom(room) || !room.poker) return false;
  const fin = poker.finishHand(room.poker);
  if (fin.runOver) {
    endRun(room);
    return true;
  }
  beginHand(room, { startNext: true, dealRng });
  return true;
}

function endRun(room) {
  if (!room.poker) return;
  room.poker.stage = 'runOver';
  syncOuts(room);
  if (room.match) {
    const order = poker.finishingOrder(room.poker);
    room.match.gameOver = true;
    room.match.winner = order.length ? order[0].seat : 0;
    room.match.round = room.poker.hand;
  }
  if (room.state) room.state.phase = 'over';
}

function persistRun(room, accounts, pokerStore) {
  if (!room.poker || room.pokerPersisted) return null;
  room.pokerPersisted = true;
  const summary = [];
  room.players.forEach((p, i) => {
    if (!p.accountId || p.isBot) return;
    const stack = room.poker.chips[i];
    const rec = accounts.recordPokerFinish(p.accountId, stack);
    if (pokerStore) pokerStore.recordFinish({ accountId: p.accountId, name: p.name, stack });
    summary.push({ seat: i, accountId: p.accountId, ...(rec || { stack }) });
  });
  room.pokerSummary = summary;
  return summary;
}

function applyAction(room, seat, body) {
  if (!bettingNow(room)) return { ok: false, reason: 'no betting now' };
  return poker.applyBet(room.poker, seat, body && body.action);
}

function applyMidRaise(room, seat, size) {
  if (!isPokerRoom(room) || !room.poker || room.poker.stage !== 'play') return { ok: false, reason: 'not in play' };
  if (!room.state || (room.state.phase !== 'draw' && room.state.phase !== 'discard')) {
    return { ok: false, reason: 'not your turn' };
  }
  if (room.state.turn !== seat) return { ok: false, reason: 'not your turn' };
  return poker.startMidRaise(room.poker, seat, size);
}

function runBettingBots(room, rng = Math.random) {
  if (!isPokerRoom(room) || !room.poker) return;
  let guard = 0;
  while (bettingNow(room) && guard < 80) {
    guard++;
    const seat = room.poker.toAct;
    const p = room.players[seat];
    if (!p || !(p.isBot || p.standIn)) return;
    const hand = (room.state && room.state.hands[seat]) || [];
    const action = poker.chooseBotBet(room.poker, seat, hand, rng);
    const r = poker.applyBet(room.poker, seat, action);
    if (!r.ok) {
      poker.applyBet(room.poker, seat, poker.legalActions(room.poker, seat)[0] || 'fold');
    }
    if (room.poker.stage === 'showdown') {
      settleShowdownPause(room);
      return;
    }
  }
}

function maybeBotMidRaise(room, seat, rng = Math.random) {
  if (!isPokerRoom(room) || !room.poker || room.poker.stage !== 'play') return false;
  const hand = (room.state && room.state.hands[seat]) || [];
  const size = poker.chooseBotMidRaise(room.poker, seat, hand, rng);
  if (!size) return false;
  const r = poker.startMidRaise(room.poker, seat, size);
  if (r.ok && room.poker.stage === 'showdown') settleShowdownPause(room);
  return !!r.ok;
}

function view(room, viewerSeat, extras = {}) {
  if (!isPokerRoom(room) || !room.poker) return null;
  const base = poker.viewFor(room.poker, viewerSeat);
  return {
    ...base,
    handSize: handSizeOf(room),
    tickets: extras.tickets || null,
    leaderboard: extras.leaderboard || null,
    summary: room.match && room.match.gameOver ? {
      stacks: room.poker.chips.slice(),
      knockouts: room.poker.knockouts.slice(),
      finishing: poker.finishingOrder(room.poker),
      personal: extras.personal || (Array.isArray(room.pokerSummary) && Number.isInteger(viewerSeat)
      ? (room.pokerSummary.find((row) => row.seat === viewerSeat) || null)
      : null),
      careerKnockouts: extras.careerKnockouts || 0,
    } : null,
    betting: bettingNow(room),
    yourAction: bettingNow(room) && room.poker.toAct === viewerSeat,
  };
}

function canPlayCards(room) {
  if (!isPokerRoom(room)) return true;
  return room.poker && room.poker.stage === 'play' && room.state && (room.state.phase === 'draw' || room.state.phase === 'discard' || room.state.phase === 'arrange');
}

module.exports = {
  isPokerRoom,
  handSizeOf,
  bettingNow,
  skippedSeat,
  startMatch,
  beginHand,
  resolveClose,
  continueAfterShowdown,
  endRun,
  persistRun,
  persistKnockouts,
  applyAction,
  applyMidRaise,
  runBettingBots,
  maybeBotMidRaise,
  view,
  canPlayCards,
  settleShowdownPause,
  activeChipSeats,
};
