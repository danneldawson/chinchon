'use strict';
// Live Host limits (Dec 13, 2026, Dannel). Pure helpers, no I/O.
//
// Without the one-time "Host live tables up to 7 players" unlock (catalog id
// 'bigger-rooms', kind 'unlock', 200 coins since Dec 15, 2026; was 500), a host may open private rooms of
// at most FREE_ROOM_MAX players and may only sit at the free lobby table
// (FREE_ROOM_MAX seats). With it: rooms of up to BIG_ROOM_MAX and every table.
// Only the host needs it; people who join play free. With coins switched off
// nothing is gated.

// Dec 15, 2026 (Dannel): rooms of 2 to 4 players are free for everyone.
const FREE_ROOM_MAX = 4;
const BIG_ROOM_MAX = 7; // R9: 2 to 7 players
const UNLOCK_ID = 'bigger-rooms';
// Solo bots (Dec 14, 2026, Dannel): 1 bot free; the 'more-bots' unlock lets a
// player pick 1 to SOLO_MAX_BOTS (R9: at most 7 players, so 6 bots and you).
const SOLO_FREE_BOTS = 1;
const SOLO_MAX_BOTS = BIG_ROOM_MAX - 1;
const MORE_BOTS_ID = 'more-bots';
// Minus 10 and Chinchon (Dec 19, 2026): one 300-coin Extras unlock. Classic
// stays free. Only the host needs the pack; people who join play free.
const GAME_MODES_ID = 'game-modes';

// coinsOn: the coin system is running. owned: item ids the account owns.
// full: a full-access (tester) account.
function canHostBig({ coinsOn, owned, full } = {}) {
  if (!coinsOn) return true;
  if (full) return true;
  return Array.isArray(owned) && owned.includes(UNLOCK_ID);
}

// The largest room this host may open.
function roomMaxFor(canBig) {
  return canBig ? BIG_ROOM_MAX : FREE_ROOM_MAX;
}

// A requested room size. Missing means "as big as you may". Returns
// { ok, max } or { error, status, code, limit }.
function checkRoomSize(requested, canBig) {
  const limit = roomMaxFor(canBig);
  if (requested === undefined || requested === null || requested === '') return { ok: true, max: limit };
  const n = parseInt(requested, 10);
  if (!Number.isFinite(n) || n < 2 || n > BIG_ROOM_MAX) return { error: 'bad room size', status: 400, code: 'bad-size', limit };
  if (n > limit) return { error: 'needs the live host unlock', status: 403, code: 'needs-live-host', limit };
  return { ok: true, max: n };
}

// A lobby table bigger than the free size needs the unlock.
function tableNeedsUnlock(cap) {
  return Number(cap) > FREE_ROOM_MAX;
}

// May one more person take a NEW seat in this room? Rooms made before the
// limit existed have no maxPlayers and keep the old cap of 7 humans.
function roomHasSpace(room) {
  const max = room && room.maxPlayers ? room.maxPlayers : BIG_ROOM_MAX;
  return room.players.length < max;
}

// May this player pick more than one solo bot? Same gate as Live Host: coins
// off, a full-access account (or the pass), or the unlock bought.
function canMoreBots({ coinsOn, owned, full } = {}) {
  if (!coinsOn) return true;
  if (full) return true;
  return Array.isArray(owned) && owned.includes(MORE_BOTS_ID);
}

// May this player start Minus 10 or Chinchon? Same gate as the other Extras
// unlocks: coins off, full access (or the pass), or the pack bought.
function canExtraModes({ coinsOn, owned, full } = {}) {
  if (!coinsOn) return true;
  if (full) return true;
  return Array.isArray(owned) && owned.includes(GAME_MODES_ID);
}

function modeNeedsUnlock(gameMode) {
  return gameMode === 'minus10' || gameMode === 'chinchon';
}

// Smoking Break hosting needs Premier Pass or full access. Joiners play free.
function modeNeedsPass(gameMode) {
  return gameMode === 'smokingBreak';
}

// One Killer Round: Premier Pass or full access only. The Extra Game Modes
// pack does not open it. Coins off leaves every mode open for tests.
function modeNeedsPremier(gameMode) {
  return gameMode === 'oneKillerRound';
}

function canHostKillerRound({ coinsOn, full, pass } = {}) {
  if (!coinsOn) return true;
  return !!(full || pass);
}

// Bots for a new solo game: the request clamped to what this player may have
// (1 free, up to SOLO_MAX_BOTS with the unlock). Missing or bad means 1. Never
// refuses, so an older page that still asks for 2 gets a game with 1.
function soloBotsFor(requested, canMore) {
  const limit = canMore ? SOLO_MAX_BOTS : SOLO_FREE_BOTS;
  const n = parseInt(requested, 10);
  if (!Number.isFinite(n) || n < 1) return SOLO_FREE_BOTS;
  return Math.min(n, limit);
}

module.exports = { FREE_ROOM_MAX, BIG_ROOM_MAX, UNLOCK_ID, SOLO_FREE_BOTS, SOLO_MAX_BOTS, MORE_BOTS_ID, GAME_MODES_ID, canMoreBots, canExtraModes, modeNeedsUnlock, modeNeedsPass, modeNeedsPremier, canHostKillerRound, soloBotsFor, canHostBig, roomMaxFor, checkRoomSize, tableNeedsUnlock, roomHasSpace };
