'use strict';

const modes = require('./game-modes');

// XP and levels (Dannel, Nov 29, 2026). Pure functions, no I/O.
// Classic (Dec 20, 2026):
//   - Every signed-in human who finishes a game (loses, or is knocked out
//     along the way) gets 250 XP.
//   - The winner gets 500 XP instead.
//   - A Chinchon close ends the game on the spot: the closer gets 1,000 XP and
//     everyone else at the table gets 250.
// Minus 10 and Chinchon (Dec 19, 2026), same two hooks, mutually exclusive:
//   - Finish / play the full match: 250 XP.
//   - Win: 750 XP instead. A 7-card close does not end those matches, so the
//     Classic 1,000 Chinchon-close award does not apply.
// One Killer Round (Dec 25, 2026): winner 250 XP, everyone else 0.
//   - A new level every 1,000 XP (0-999 = level 0, 1,000 = level 1, ...).
// Guests (no account) and bots never get XP. A game that ends with no winner
// (the away auto-end) awards nothing, and a tutorial awards nothing.

const XP_FINISH = 250;
const XP_WIN = 500;
const XP_CHINCHON = 1000;
const XP_FINISH_MODES = 250;
const XP_WIN_MODES = 750;
const XP_WIN_KILLER = 250;
const XP_FINISH_KILLER = 0;
const XP_PER_LEVEL = 1000;

function extraMode(gameMode) {
  const mode = modes.normalize(gameMode);
  return mode === modes.MINUS10 || mode === modes.CHINCHON;
}

function killerMode(gameMode) {
  return modes.isOneKillerRound(gameMode);
}

// Amounts for one finished match. Missing / unknown mode stays Classic.
function amountsFor(gameMode) {
  if (killerMode(gameMode)) {
    return { finish: XP_FINISH_KILLER, win: XP_WIN_KILLER, chinchon: XP_WIN_KILLER };
  }
  if (extraMode(gameMode)) {
    return { finish: XP_FINISH_MODES, win: XP_WIN_MODES, chinchon: XP_WIN_MODES };
  }
  return { finish: XP_FINISH, win: XP_WIN, chinchon: XP_CHINCHON };
}

function levelFor(xp) {
  const n = Math.floor(Number(xp) || 0);
  return n > 0 ? Math.floor(n / XP_PER_LEVEL) : 0;
}

// Progress inside the current level, for the UI bar.
function levelProgress(xp) {
  const total = Math.max(0, Math.floor(Number(xp) || 0));
  const level = levelFor(total);
  return { xp: total, level, intoLevel: total - level * XP_PER_LEVEL, perLevel: XP_PER_LEVEL, nextLevelAt: (level + 1) * XP_PER_LEVEL };
}

// XP one signed-in seat earns for this finished match. Winner and finish
// amounts never stack: the winner gets the win (or Classic Chinchon) amount.
function gainForMatch(match, won) {
  const amounts = amountsFor(match && match.gameMode);
  if (!won) return amounts.finish;
  if (killerMode(match && match.gameMode)) return amounts.win;
  if (!extraMode(match && match.gameMode) && match && match.chinchonWinner) return amounts.chinchon;
  return amounts.win;
}

// match: { gameOver, winner, chinchonWinner, gameMode, players: [...] } (src/match.js).
// seats: the room's players, same index as match.players ({ isBot, accountId }).
// Returns [{ seat, accountId, xp, reason }] for each signed-in human, or []
// when nothing should be awarded.
function matchAwards(match, seats, opts = {}) {
  if (!match || !match.gameOver || opts.tutorial) return [];
  const winner = Number.isInteger(match.winner) ? match.winner : null;
  if (winner === null) return [];
  const extra = extraMode(match.gameMode);
  const killer = killerMode(match.gameMode);
  const amounts = amountsFor(match.gameMode);
  const out = [];
  (seats || []).forEach((seat, i) => {
    if (!seat || seat.isBot || !seat.accountId || seat.spectator) return;
    if (!match.players || !match.players[i]) return; // seat is not in this match
    let xp = amounts.finish;
    let reason = 'finish';
    if (i === winner) {
      if (!killer && Number.isInteger(opts.winXp) && opts.winXp > 0) {
        // Shuffled Play: the table rolled one of the five win-XP tiers.
        xp = opts.winXp;
        reason = (!extra && match.chinchonWinner) ? 'chinchon' : 'win';
      } else if (killer) {
        xp = amounts.win;
        reason = 'win';
      } else if (!extra && match.chinchonWinner) {
        xp = amounts.chinchon;
        reason = 'chinchon';
      } else {
        xp = amounts.win;
        reason = 'win';
      }
    }
    // One Killer Round: non-winners earn 0, so they are omitted from the award list.
    if (killer && xp <= 0) return;
    out.push({ seat: i, accountId: seat.accountId, xp, reason });
  });
  return out;
}

module.exports = {
  XP_FINISH, XP_WIN, XP_CHINCHON, XP_FINISH_MODES, XP_WIN_MODES, XP_WIN_KILLER, XP_FINISH_KILLER, XP_PER_LEVEL,
  extraMode, killerMode, amountsFor, gainForMatch, levelFor, levelProgress, matchAwards,
};
