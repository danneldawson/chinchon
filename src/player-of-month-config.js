'use strict';

// Player of the Month rules (Jan 1, 2027). Keep every tunable in this file
// so a later ruling can change the board without hunting through the server.

const { ADMIN_ACCOUNT_ID } = require('./accounts');

const CONFIG = {
  timeZone: 'America/Los_Angeles',
  // Counting starts with the January 2027 deploy. December 2026 and earlier never close.
  firstMonth: '2027-01',
  topN: 3,
  rankBy: 'monthlyPlayXp',
  // Prize for the crowned winner. Account XP only; never monthly Golden Crown XP.
  crownPrizeXp: 1500,
  // Any finished game counts, including solo vs bots. Test-level boosts and
  // other non-play bonuses never enter the monthly total.
  countSoloGames: true,
  // Signed-in accounts only. Bots and guests never enter the monthly log.
  // The owner is keyed by account id because the display name and handle change.
  excludeAccountIds: [ADMIN_ACCOUNT_ID],
  tiebreak: {
    // After the month closes at 00:00 PT, a tie proposes 3 times the next day.
    // Each tied player chooses exactly 2. No response or no-show forfeits to 2nd.
    slotCount: 3,
    chooseCount: 2,
    slotGapHours: 3,
    respondHoursBefore: 1,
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
