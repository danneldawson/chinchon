'use strict';

const { resolveRound } = require('./layoff');
const modes = require('./game-modes');

const ELIMINATION_SCORE = 101;
const MIN_SCORE = -50; // totals can dip negative via clean closes, but never below this
const MIN_PLAYERS = 2;
const HISTORY_MAX = 200; // rounds kept in match.history
const MAX_PLAYERS = 7;

// A player is out at 101 or more in Classic (exactly 100 survives). Minus 10
// knocks a player out at 51 or more. No buyback in either mode.
function isEliminated(total, gameMode) {
  return total >= modes.eliminationScore(gameMode);
}

function createMatch(playerNames, gameMode) {
  if (playerNames.length < MIN_PLAYERS || playerNames.length > MAX_PLAYERS) {
    throw new Error(`Chinchon takes ${MIN_PLAYERS} to ${MAX_PLAYERS} players`);
  }
  return {
    players: playerNames.map((name) => ({ name, total: 0, out: false })),
    round: 0,
    winner: null,
    chinchonWinner: false,
    history: [], // one entry per applied round (see applyRound)
    eliminatedOrder: [], // seat indices in the order they were knocked out (first = earliest)
    gameOver: false,
    gameMode: modes.normalize(gameMode),
  };
}

function activePlayers(match) {
  return match.players.filter((p) => !p.out);
}

function matchMode(match) {
  return modes.normalize(match && match.gameMode);
}

// Apply one resolved round's scores to the match totals.
function applyRound(match, roundResult) {
  match.round += 1;
  const mode = matchMode(match);

  // Dec 9, 2026 (Dannel: "make sure it accounts for my -10"): a short log of
  // every round, so the scoreboard can show what each round added.
  if (!Array.isArray(match.history)) match.history = [];
  const logRound = () => {
    match.history.push({
      round: match.round,
      closer: Number.isInteger(roundResult.closerIndex) ? roundResult.closerIndex : null,
      chinchon: !!roundResult.chinchon,
      scores: match.players.map((p, i) => (wasOut[i] ? null : (roundResult.scores[i] == null ? 0 : roundResult.scores[i]))),
      totals: match.players.map((p) => p.total),
    });
    if (match.history.length > HISTORY_MAX) match.history.splice(0, match.history.length - HISTORY_MAX);
  };
  const wasOut = match.players.map((p) => p.out);

  // Classic: Chinchon ends the match outright, whatever the scores are.
  // Minus 10: a 7-card meld is scored as a -10 close like any other clean close.
  // Chinchon mode: a 7-card close scores 0 and the match continues.
  if (roundResult.chinchon && modes.chinchonWinsMatch(mode)) {
    logRound();
    match.winner = roundResult.winner;
    match.chinchonWinner = true;
    match.gameOver = true;
    return match;
  }

  const scores = Array.isArray(roundResult.scores) ? roundResult.scores : [];
  scores.forEach((score, i) => {
    if (match.players[i].out) return;
    // Scores can go negative via -10 clean closes; floor at MIN_SCORE = -50.
    match.players[i].total = Math.max(MIN_SCORE, match.players[i].total + score);
    if (isEliminated(match.players[i].total, mode)) {
      match.players[i].out = true;
      match.eliminatedOrder.push(i); // earliest elimination first
    }
  });
  logRound();

  const remaining = activePlayers(match);
  if (modes.winsAtFloor(mode)) {
    const atFloor = remaining.filter((p) => p.total <= MIN_SCORE);
    if (atFloor.length) {
      const best = atFloor.reduce((a, b) => (a.total <= b.total ? a : b));
      match.winner = match.players.indexOf(best);
      match.gameOver = true;
      return match;
    }
  }
  if (remaining.length === 1) {
    match.winner = match.players.indexOf(remaining[0]);
    match.gameOver = true;
  } else if (remaining.length === 0) {
    // R47 makes this reachable again: a closer may go over 100 on their own
    // close, so everyone can be eliminated in the same round. The Nov 8
    // "lowest total wins" fallback was withdrawn only because R46 made it
    // impossible; it is restored so the match still has one winner (R35).
    // On a tie the reduce keeps the earlier seat (`<=` keeps `a`).
    const best = match.players.reduce((a, b) => (a.total <= b.total ? a : b));
    match.winner = match.players.indexOf(best);
    match.gameOver = true;
  }

  return match;
}

// Convenience: resolve a round from hands and immediately apply it.
function playRound(match, hands, closerIndex) {
  const active = match.players.map((p, i) => i).filter((i) => !match.players[i].out);
  const result = resolveRound(hands, closerIndex, active, null, matchMode(match));
  if (!result.valid) return { match, result }; // false close, nothing applied
  applyRound(match, result);
  return { match, result };
}

module.exports = {
  ELIMINATION_SCORE,
  MIN_PLAYERS,
  MAX_PLAYERS,
  MIN_SCORE,
  isEliminated,
  createMatch,
  activePlayers,
  applyRound,
  playRound,
};
