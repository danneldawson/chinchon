'use strict';

// XP and levels (Dannel, Nov 29, 2026). Pure functions, no I/O.
//   - Every signed-in human who finishes a game (loses, or is knocked out
//     along the way) gets 100 XP.
//   - The winner gets 250 XP instead.
//   - A Chinchon close ends the game on the spot: the closer gets 500 XP and
//     everyone else at the table gets 100.
//   - A new level every 1,000 XP (0-999 = level 0, 1,000 = level 1, ...).
// Guests (no account) and bots never get XP. A game that ends with no winner
// (the away auto-end) awards nothing, and a tutorial awards nothing.

const XP_FINISH = 100;
const XP_WIN = 250;
const XP_CHINCHON = 500;
const XP_PER_LEVEL = 1000;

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

// match: { gameOver, winner, chinchonWinner, players: [...] } (src/match.js).
// seats: the room's players, same index as match.players ({ isBot, accountId }).
// Returns [{ seat, accountId, xp, reason }] for each signed-in human, or []
// when nothing should be awarded.
function matchAwards(match, seats, opts = {}) {
  if (!match || !match.gameOver || opts.tutorial) return [];
  const winner = Number.isInteger(match.winner) ? match.winner : null;
  if (winner === null) return [];
  const out = [];
  (seats || []).forEach((seat, i) => {
    if (!seat || seat.isBot || !seat.accountId || seat.spectator) return;
    if (!match.players || !match.players[i]) return; // seat is not in this match
    let xp = XP_FINISH;
    let reason = 'finish';
    if (i === winner) {
      xp = match.chinchonWinner ? XP_CHINCHON : XP_WIN;
      reason = match.chinchonWinner ? 'chinchon' : 'win';
    }
    out.push({ seat: i, accountId: seat.accountId, xp, reason });
  });
  return out;
}

module.exports = { XP_FINISH, XP_WIN, XP_CHINCHON, XP_PER_LEVEL, levelFor, levelProgress, matchAwards };
