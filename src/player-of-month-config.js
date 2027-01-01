'use strict';

// Player of the Month rules (Jan 1, 2027). Keep every tunable in this file
// so a later ruling can change the board without hunting through the server.

const { ADMIN_ACCOUNT_ID } = require('./accounts');

const CONFIG = {
  timeZone: 'America/Los_Angeles',
  topN: 5,
  rankBy: 'monthlyPlayXp',
  // Any finished game counts, including solo vs bots. Test-level boosts and
  // other non-play bonuses never enter the monthly total.
  countSoloGames: true,
  // Signed-in accounts only. Bots and guests never enter the monthly log.
  // The owner is keyed by account id because the display name and handle change.
  excludeAccountIds: [ADMIN_ACCOUNT_ID],
  tiebreak: {
    // Last-day Tiebreak (Jan 1, 2027): freeze at 00:00 PT, two proposed hours,
    // then most wins and reached-first if the match does not decide it.
    slotGapHours: 2,
    localFromHour: 10,
    localToHour: 22,
    forfeitMinutes: 10,
    fallback: 'mostWins',
    // Engine: the dealer plays last, the next seat (mano) leads. The high-XP
    // tied player hosts and deals; they cannot also be mano.
    hostDeals: true,
  },
  photo: {
    maxBytes: 2 * 1024 * 1024,
    sizePx: 256,
    jpegQuality: 82,
    allowedKinds: ['jpeg', 'png', 'webp'],
    uploadsPerHour: 8,
    uploadGapMs: 4000,
  },
};

function isExcludedAccountId(accountId) {
  return CONFIG.excludeAccountIds.includes(String(accountId || ''));
}

module.exports = { CONFIG, isExcludedAccountId };
