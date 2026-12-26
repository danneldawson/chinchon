'use strict';

// Quick Play (Dec 20, 2026): pick one open hosted waiting table so a lobby
// player can fill a seat with one tap. Same rules for guests and members.
// Dec 23, 2026: an open hosted Red Table (shuffledPlay) is a valid candidate
// for signed-in players. Pass / full-access accounts are unlimited. A signed-in
// free account may take one Red Table Quick Play per Pacific calendar day.
// Guests skip Red Tables: they do not collect or lose XP.
// Hosting a Red Table still needs a Pass.
// One Killer Round rooms are ordinary hosted waiting tables: guests and
// non-Pass players may fill an open seat. Only hosting needs Premier Pass.

const HOST_ACTIVE_MS = 60 * 1000;
// Same day key as visitor counts: America/Los_Angeles, YYYY-MM-DD.
const DAY_ZONE = 'America/Los_Angeles';

function dayKey(ms = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: DAY_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

const EMPTY_MSG = Object.freeze({
  en: 'No open hosted tables right now — start a solo game, host your own table, or try again in a moment.',
  es: 'No hay mesas abiertas con anfitrión ahora mismo — juega solo, crea tu propia mesa o inténtalo de nuevo en un momento.',
});

function humanSeats(room) {
  return (room && room.players ? room.players : []).filter((p) => p && !p.isBot);
}

function roomCap(room) {
  return room && room.maxPlayers ? room.maxPlayers : 7;
}

function openSeats(room) {
  // Waiting Red Tables seat humans beside bots, and a join never replaces a
  // bot. Count remaining physical seats so a table filled with humans + bots
  // is not treated as open. Regular hosted waiting rooms stay humans-only.
  if (room && room.shuffledPlay) {
    return Math.max(0, roomCap(room) - (room.players || []).length);
  }
  return Math.max(0, roomCap(room) - humanSeats(room).length);
}

function hostSeat(room) {
  if (!room) return null;
  return (room.players || []).find((p) => p && p.id === room.hostId && !p.isBot) || null;
}

function hostIsActive(room, now = Date.now()) {
  const host = hostSeat(room);
  if (!host) return false;
  return now - (host.lastSeen || 0) < HOST_ACTIVE_MS;
}

function isHiddenOrPrivate(room) {
  if (!room) return true;
  if (room.hidden) return true;
  if (room.visibility === 'hidden') return true;
  // R48 rooms stay private for code publishing. A hosted waiting table is
  // open for Quick Play unless it is marked closed (openHosted === false).
  if ((room.visibility || 'private') === 'private' && room.openHosted === false) return true;
  return false;
}

function isAcceptingPlayers(room, now = Date.now()) {
  if (!room || room.gone) return false;
  if (room.mode === 'solo') return false;
  if (room.pausedAt) return false;
  if (room.started) {
    // Rematch window: existing join-rematch rules accept players while pending.
    if (!(room.match && room.match.gameOver && room.pending)) return false;
  } else if (!room.pending) {
    return false;
  }
  if (room.pending && !room.pending.hold && now >= room.pending.until) return false;
  return true;
}

function allowsShuffled(opts = {}) {
  if (opts.allowShuffled === false) return false;
  if (opts.hasAccount === false) return false;
  return true;
}

function isQuickPlayCandidate(room, { now = Date.now(), lobbyToken = null, allowShuffled, hasAccount } = {}) {
  if (!isAcceptingPlayers(room, now)) return false;
  if (room.shuffledPlay && !allowsShuffled({ allowShuffled, hasAccount })) return false;
  if (isHiddenOrPrivate(room)) return false;
  if (!hostIsActive(room, now)) return false;
  if (openSeats(room) < 1) return false;
  if (lobbyToken && (room.banned || []).includes(lobbyToken)) return false;
  if (lobbyToken && humanSeats(room).some((p) => p.lobbyToken === lobbyToken)) return false;
  return true;
}

function waitingSince(room) {
  if (typeof room.createdAt === 'number' && room.createdAt > 0) return room.createdAt;
  if (room.pending && typeof room.pending.until === 'number') return room.pending.until;
  return 0;
}

// Closest to full first, then the oldest waiting table.
function compareCandidates(a, b) {
  const fill = openSeats(a) - openSeats(b);
  if (fill !== 0) return fill;
  return waitingSince(a) - waitingSince(b);
}

function listQuickPlayRooms(roomList, opts = {}) {
  const rooms = Array.isArray(roomList) ? roomList : [...(roomList || [])];
  return rooms.filter((room) => isQuickPlayCandidate(room, opts)).sort(compareCandidates);
}

function pickQuickPlayRoom(roomList, opts = {}) {
  return listQuickPlayRooms(roomList, opts)[0] || null;
}

function openHostedSeatCount(roomList, opts = {}) {
  return listQuickPlayRooms(roomList, opts).reduce((n, room) => n + openSeats(room), 0);
}

module.exports = {
  HOST_ACTIVE_MS,
  DAY_ZONE,
  dayKey,
  EMPTY_MSG,
  humanSeats,
  roomCap,
  openSeats,
  hostSeat,
  hostIsActive,
  isHiddenOrPrivate,
  isAcceptingPlayers,
  allowsShuffled,
  isQuickPlayCandidate,
  compareCandidates,
  listQuickPlayRooms,
  pickQuickPlayRoom,
  openHostedSeatCount,
};
