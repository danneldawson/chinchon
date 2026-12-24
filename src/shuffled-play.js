'use strict';

// Shuffled Play (Dec 20, 2026): All-access Pass members roll a random mode,
// deck, back and table size across the full Chinchon seat range.
// The felt is never rolled: every Shuffled Play table is Red Hot red.
// Every table reserves at least 2 live human seats.

const matchMod = require('./match');
const gameModes = require('./game-modes');
const shop = require('../public/deck-levels.js');

const MIN_SEATS = matchMod.MIN_PLAYERS; // 2
const MAX_SEATS = matchMod.MAX_PLAYERS; // 7
const MIN_HUMANS = 2;
const MODES = Object.freeze([gameModes.CLASSIC, gameModes.MINUS10, gameModes.CHINCHON]);
const SCORE_MIN = 45;
const SCORE_MAX = 126;
const ABANDON_XP = 250;
// Host may re-roll a waiting Red Table once, at no XP cost.
const MAX_RESHUFFLES = 1;
// Shuffled Play win XP is one of these five values, independent of mode.
const WIN_XP_TIERS = Object.freeze([500, 750, 1000, 1250, 1500]);
const FELT = 'red-hot';
// Engine bot skills, rolled per Shuffled Play table: easy / normal / hard.
const BOT_DIFFICULTIES = Object.freeze([
  { id: 'easy', skill: 'cautious', en: 'Easy', es: 'Fácil' },
  { id: 'normal', skill: 'balanced', en: 'Normal', es: 'Normal' },
  { id: 'hard', skill: 'aggressive', en: 'Hard', es: 'Difícil' },
]);

const PASS_MSG = Object.freeze({
  en: 'Premier Pass only — not available for free accounts.',
  es: 'Solo con Pase Premier — no disponible para cuentas gratuitas.',
});

const WAIT_MSG = Object.freeze({
  en: 'Waiting for at least 1 more live player...',
  es: 'Esperando al menos 1 jugador real más...',
});

const HOST_LEFT_MSG = Object.freeze({
  en: 'The host left the Red Table. You were returned to the lobby with no XP lost.',
  es: 'El anfitrión dejó la mesa al rojo vivo. Volviste al lobby sin perder XP.',
});

function pick(list, rng) {
  return list[Math.floor(rng() * list.length)];
}

function catalogIds(kind) {
  return shop.itemsOfKind(kind).map((x) => x.id);
}

// Size is 2..7. Always reserve 2 human seats, so botCount <= size - 2.
// A 2-seat table rolls 0 bots and waits for a second live player.
function rollMix(size, rng) {
  const seats = Math.max(MIN_SEATS, Math.min(MAX_SEATS, size));
  const maxBots = Math.max(0, seats - MIN_HUMANS);
  const bots = maxBots === 0 ? 0 : Math.floor(rng() * (maxBots + 1));
  return { size: seats, bots, openSeats: seats - 1 - bots, humanSeats: seats - bots };
}

function rollShuffledPlay(rng = Math.random) {
  const size = MIN_SEATS + Math.floor(rng() * (MAX_SEATS - MIN_SEATS + 1));
  const mix = rollMix(size, rng);
  return shuffledRollFromMix(mix, rng);
}

function reservedHumansForReshuffle(minHumans) {
  const n = Number(minHumans);
  const seated = Number.isFinite(n) && n > 0 ? Math.floor(n) : MIN_HUMANS;
  return Math.max(MIN_HUMANS, seated);
}

// Re-roll a waiting Red Table. Size never drops below the humans already
// seated, and bots never take a seat those humans still need.
function rollShuffledPlayForRoom({ minHumans = MIN_HUMANS } = {}, rng = Math.random) {
  const seated = Number(minHumans);
  const humans = Number.isFinite(seated) && seated > 0 ? Math.floor(seated) : MIN_HUMANS;
  const reserved = reservedHumansForReshuffle(humans);
  const minSize = Math.min(MAX_SEATS, Math.max(MIN_SEATS, humans));
  const size = minSize + Math.floor(rng() * (MAX_SEATS - minSize + 1));
  const seats = Math.max(minSize, Math.min(MAX_SEATS, size));
  const maxBots = Math.max(0, seats - reserved);
  const bots = maxBots === 0 ? 0 : Math.floor(rng() * (maxBots + 1));
  return shuffledRollFromMix({
    size: seats,
    bots,
    openSeats: seats - 1 - bots,
    humanSeats: seats - bots,
  }, rng);
}

function shuffledRollFromMix(mix, rng) {
  return {
    gameMode: pick(MODES, rng),
    deck: pick(catalogIds('deck'), rng),
    back: pick(catalogIds('back'), rng),
    table: FELT,
    size: mix.size,
    bots: mix.bots,
    openSeats: mix.openSeats,
    humanSeats: mix.humanSeats,
    targetScore: SCORE_MIN + Math.floor(rng() * (SCORE_MAX - SCORE_MIN + 1)),
    botDifficulty: pick(BOT_DIFFICULTIES, rng).id,
    winXp: rollWinXp(rng),
  };
}

function rollWinXp(rng = Math.random) {
  return pick(WIN_XP_TIERS, rng);
}

function isWinXpTier(n) {
  return WIN_XP_TIERS.includes(n);
}

function difficultyOf(id) {
  return BOT_DIFFICULTIES.find((d) => d.id === id) || BOT_DIFFICULTIES[1];
}

function isShuffledRoom(room) {
  return !!(room && room.shuffledPlay && room.mode === 'multi' && !room.gone);
}

function liveHumans(room) {
  return (room && room.players ? room.players : []).filter((p) => p && !p.isBot);
}

function isJoinableShuffledRoom(room, { now = Date.now(), lobbyToken = null } = {}) {
  if (!isShuffledRoom(room) || room.started) return false;
  if (!room.pending) return false;
  if (room.pending && !room.pending.hold && now >= room.pending.until) return false;
  const host = (room.players || []).find((p) => p && p.id === room.hostId && !p.isBot);
  if (!host || now - (host.lastSeen || 0) >= 60 * 1000) return false;
  const max = room.maxPlayers || MAX_SEATS;
  if ((room.players || []).length >= max) return false;
  if (lobbyToken && (room.banned || []).includes(lobbyToken)) return false;
  if (lobbyToken && (room.players || []).some((p) => !p.isBot && p.lobbyToken === lobbyToken)) return false;
  return liveHumans(room).length >= 1;
}

function pickShuffledRoom(roomList, opts = {}) {
  const rooms = Array.isArray(roomList) ? roomList : [...(roomList || [])];
  const open = rooms.filter((room) => isJoinableShuffledRoom(room, opts));
  open.sort((a, b) => {
    const space = ((a.maxPlayers || MAX_SEATS) - a.players.length) - ((b.maxPlayers || MAX_SEATS) - b.players.length);
    if (space !== 0) return space;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
  return open[0] || null;
}

module.exports = {
  MIN_SEATS,
  MAX_SEATS,
  MIN_HUMANS,
  MODES,
  SCORE_MIN,
  SCORE_MAX,
  ABANDON_XP,
  MAX_RESHUFFLES,
  WIN_XP_TIERS,
  FELT,
  BOT_DIFFICULTIES,
  difficultyOf,
  PASS_MSG,
  WAIT_MSG,
  HOST_LEFT_MSG,
  catalogIds,
  rollMix,
  rollShuffledPlay,
  rollShuffledPlayForRoom,
  rollWinXp,
  isWinXpTier,
  isShuffledRoom,
  liveHumans,
  isJoinableShuffledRoom,
  pickShuffledRoom,
};
