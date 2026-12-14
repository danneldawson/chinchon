'use strict';
// The waiting room, made livelier (Nov 29, 2026, Dannel). Pure room helpers,
// no I/O, so the server stays the only authority and tests can drive them:
//   - seat cards: name, host, ready, and level + XP bar when the seat has them
//     (player.level / player.xp arrive with accounts; guests show neither);
//   - ready-up: each seated human taps Ready; bots always count as ready;
//   - join notices: "NAME joined", kept a few seconds so every client toasts once;
//   - quick reactions: preset ids only (no free text), rate limited per seat.

const REACTIONS = ['vamos', 'suerte', 'ole', 'laugh', 'heart', 'clap'];
const REACTION_COOLDOWN_MS = 2000; // one reaction per player every 2s
const REACTION_SHOW_MS = 4000;     // kept on the server a little longer than the 2s pop
const JOIN_NOTICE_MS = 6000;
const XP_PER_LEVEL = 1000;         // "level every 1,000" (Nov 29, 2026)

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

function seatedHumans(room) {
  return (room.players || []).filter((p) => !p.isBot && !p.spectator);
}

// Every seated human has tapped Ready (bots count as ready). Needs at least
// two humans, so a lone host can never start a room by readying alone.
function allHumansReady(room) {
  const humans = seatedHumans(room);
  return humans.length >= 2 && humans.every((p) => !!p.ready);
}

function setReady(room, player, ready) {
  if (!player || player.isBot) return { error: 'only players can ready up', status: 403 };
  if (player.spectator) return { error: 'spectators do not ready up', status: 403 };
  if (room.started) return { error: 'already started', status: 400 };
  player.ready = !!ready;
  return { ok: true, ready: player.ready, allReady: allHumansReady(room) };
}

// The XP bar: progress inside the current level, 0..1. Accounts may send
// their own xpIntoLevel / xpForLevel; otherwise level every XP_PER_LEVEL.
function xpProgress(p) {
  if (!isNum(p.xp)) return null;
  if (isNum(p.xpIntoLevel) && isNum(p.xpForLevel) && p.xpForLevel > 0) {
    return Math.max(0, Math.min(1, p.xpIntoLevel / p.xpForLevel));
  }
  return (Math.max(0, p.xp) % XP_PER_LEVEL) / XP_PER_LEVEL;
}

function seatCards(room, viewerId) {
  return (room.players || []).map((p) => {
    const card = {
      seat: p.seat,
      name: p.name,
      ...(!p.isBot && !p.accountId ? { guest: true } : {}), // R59
      isBot: !!p.isBot,
      isHost: p.id === room.hostId,
      isYou: p.id === viewerId,
      spectator: !!p.spectator,
      ready: p.isBot ? true : !!p.ready,
    };
    if (!p.isBot && isNum(p.level)) card.level = Math.max(0, Math.floor(p.level));
    if (!p.isBot && isNum(p.xp)) { card.xp = Math.max(0, Math.floor(p.xp)); card.xpPct = Math.round(xpProgress(p) * 100); }
    return card;
  });
}

function nextSeq(room) {
  room.lobbySeq = (room.lobbySeq || 0) + 1;
  return room.lobbySeq;
}

function prune(list, keepMs, now) {
  return (list || []).filter((n) => now - n.at < keepMs);
}

// A new player sat down in the waiting room.
function noteJoin(room, player, now = Date.now()) {
  if (!player || room.started) return;
  room.joinNotices = prune(room.joinNotices, JOIN_NOTICE_MS, now);
  room.joinNotices.push({ seq: nextSeq(room), seat: player.seat, name: player.name, at: now });
  if (room.joinNotices.length > 10) room.joinNotices = room.joinNotices.slice(-10);
}

function addReaction(room, player, id, now = Date.now()) {
  if (!player || player.isBot) return { error: 'only players can react', status: 403 };
  if (!REACTIONS.includes(id)) return { error: 'unknown reaction', status: 400 };
  room.reactionAt = room.reactionAt || {};
  const last = room.reactionAt[player.id];
  if (isNum(last) && now - last < REACTION_COOLDOWN_MS) {
    return { error: 'slow down', status: 429, retryInMs: REACTION_COOLDOWN_MS - (now - last) };
  }
  room.reactionAt[player.id] = now;
  room.reactions = prune(room.reactions, REACTION_SHOW_MS, now);
  const r = { seq: nextSeq(room), seat: player.seat, id, at: now };
  room.reactions.push(r);
  if (room.reactions.length > 20) room.reactions = room.reactions.slice(-20);
  return { ok: true, reaction: { seq: r.seq, seat: r.seat, id } };
}

// What every pre-start poll carries. Only fresh notices/reactions go out.
function waitingRoomView(room, viewerId, now = Date.now()) {
  const viewer = (room.players || []).find((p) => p.id === viewerId);
  const humans = seatedHumans(room);
  return {
    seatCards: seatCards(room, viewerId),
    youReady: !!(viewer && viewer.ready),
    readyCount: humans.filter((p) => p.ready).length,
    humanCount: humans.length,
    allReady: allHumansReady(room),
    joinNotices: prune(room.joinNotices, JOIN_NOTICE_MS, now).map(({ seq, seat, name }) => {
      const p = (room.players || [])[seat];
      return { seq, seat, name, ...(p && !p.isBot && !p.accountId ? { guest: true } : {}) };
    }),
    reactions: prune(room.reactions, REACTION_SHOW_MS, now).map(({ seq, seat, id }) => ({ seq, seat, id })),
  };
}

module.exports = {
  REACTIONS, REACTION_COOLDOWN_MS, REACTION_SHOW_MS, JOIN_NOTICE_MS, XP_PER_LEVEL,
  seatedHumans, allHumansReady, setReady, xpProgress, seatCards, noteJoin, addReaction, waitingRoomView,
};
