'use strict';

// Chinchon — browser server (zero dependencies).
//
// Hosts playable rooms over HTTP. Reuses the existing engine EXACTLY as-is
// (turn.js, scoring.js, match.js, bot.js, layoff-interactive.js, cards.js).
//
// RULES ENFORCED HERE (from docs/knowledge/history/BROWSER-PLAN.md):
//   - MULTI mode: 2-7 humans. A second human joining keeps the table humans-only.
//     If the R40 countdown ends with only the host seated, one default bot
//     (Wanape.Bot) is added and the match starts (R65, Dec 28, 2026).
//   - SOLO mode: 1 human + bots (1-6). Bots auto-play their turns. Chinchon
//     needs at least 2 players, so a solo game is forced to have >= 1 bot.
//   - bot.js is only ever called for seats flagged isBot === true.

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { WORDS } = require('./src/room-words');
const { validateVoiceLink } = require('./src/voice-link');

const turn = require('./src/turn');
const scoring = require('./src/scoring');
const matchMod = require('./src/match');
const gameModes = require('./src/game-modes');
const poker = require('./src/poker');
const pokerRoom = require('./src/poker-room');
const pokerStoreMod = require('./src/poker-store');
const bot = require('./src/bot');
const layoffInteractive = require('./src/layoff-interactive');
const steps = require('./src/steps');
const visitorsMod = require('./src/visitors');
const lobbyRoom = require('./src/lobby-room'); // waiting-room seat cards, ready-up, reactions (Nov 29, 2026)
const hostLimits = require('./src/host-limits'); // Live Host unlock: room and table sizes (R54, Dec 13, 2026)
const lobbyTable = require('./src/lobby-table'); // "Up for a game" sign-up tables (R49, Dec 4, 2026; four tables + auto-start R50, Dec 13, 2026)
const quickPlay = require('./src/quick-play'); // lobby Quick Play: fill an open hosted seat (Dec 20, 2026)
const shuffledPlay = require('./src/shuffled-play'); // member-only Shuffled Play (Dec 20, 2026)
const xpMod = require('./src/xp');
const accountsMod = require('./src/accounts');
const oauthMod = require('./src/oauth');
const handlesMod = require('./src/handles');
const countriesMod = require('./src/countries');
const announcementsMod = require('./src/announcements');
const promoCodesMod = require('./src/promo-codes');
const translateMod = require('./src/translate');
const mailerMod = require('./src/mailer');
const guided = require('./src/guided-tutorial'); // scripted three-lesson tutorial (Dec 13, 2026)
const potmMod = require('./src/player-of-month');
const potmPhotoMod = require('./src/player-photo');
const potmConfig = require('./src/player-of-month-config');

// Accounts (Nov 29, 2026): email code sign-in, one permanent name, XP. Stored
// in accounts.json beside rooms.json (Railway volume). Guests play as before.
// Suspensions (Dec 13, 2026): suspensions.json beside accounts.json; admin-only
// routes in src/suspension-routes.js; enforced by enforceSuspension() below.
const suspensionsMod = require('./src/suspensions');
const suspensions = suspensionsMod.createSuspensionStore({ file: suspensionsMod.suspensionsFileFromEnv() });
const adminAuth = require('./src/admin-auth').createAdminAuth();
const accounts = accountsMod.createStore({ file: accountsMod.accountsFileFromEnv(), testLevels: accountsMod.testLevelsFromEnv(), suspensions });
const pokerStore = pokerStoreMod.createPokerStore({ file: pokerStoreMod.pokerFileFromEnv() });
const announcements = announcementsMod.createStore({ file: announcementsMod.announcementsFileFromEnv() });
if (announcements.file) announcements.load();
const promoCodes = promoCodesMod.createStore({ file: promoCodesMod.promoCodesFileFromEnv() });
promoCodes.load();
const playerOfMonth = potmMod.createStore({ file: potmMod.playerOfMonthFileFromEnv() });
if (playerOfMonth.file) playerOfMonth.load();
const playerPhotos = potmPhotoMod.createPhotoStore({ dir: potmPhotoMod.photoDirFromEnv() });
const mailer = mailerMod.createMailer();
let translateFetch = (...args) => globalThis.fetch(...args);
function isOwnerAccount(accountId) {
  return !!(accountId && accounts.isAdminAccount(accountId));
}
const SESSION_COOKIE = 'chinchon_sid';
const IN_ROOM_MSG = {
  en: 'You are still seated at another table. Finish or leave it first.',
  es: 'Todavia estas sentado en otra mesa. Terminala o sal primero.',
};

// Coins (Dec 11, 2026): bought only, spent in the shop (src/coins.js). The
// kill switch CHINCHON_COINS=off hides the shop and every buy route; free
// items still work. Without Node 24 (node:sqlite) coins stay off and the game
// runs as before. Buying packs also needs STRIPE_SECRET_KEY.
const coinsMod = require('./src/coins');
const stripeMod = require('./src/stripe');
const backupsMod = require('./src/backups');
const shop = require('./public/deck-levels.js');
const passRules = require('./src/pass');
const publicPages = require('./src/public-pages');
const COINS_ON = String(process.env.CHINCHON_COINS || '').toLowerCase() !== 'off';
let coins = null;
if (COINS_ON) {
  try {
    coins = coinsMod.createCoinStore({ file: coinsMod.coinsFileFromEnv() });
  } catch (e) {
    console.error('[coins] off:', e && e.message);
    coins = null;
  }
}
function coinsEnabled() { return !!coins; }
function stripeKey() { return process.env.STRIPE_SECRET_KEY || ''; }
function buyEnabled() { return coinsEnabled() && !!stripeKey(); }

const dealRng = Math.random;

// ----------------------------------------------------------------- global lobby
// A single shared lobby for the whole app. Anyone can enter with a username,
// see who's present, and use the general chat. No 7-cap here (it's a waiting
// area; rooms created from it still cap at 7). Rooms list their live state
// (The Active matches feed was removed on Nov 29, 2026.)

const LOBBY_CHAT_CAP = 25;
// Rematch / play-again window after a match ends: 15s (R66, Dec 29, 2026).
// Was 90s. Solo and multi rooms share this timer. The client countdown uses
// pending.secondsLeft from the server, so it follows this constant.
const REMATCH_COUNTDOWN_MS = 15000;
// Pre-start countdown for a new multi room: 60s (house rule R40, Oct 2, 2026).
// The rematch window above is a separate timer.
const MULTI_COUNTDOWN_MS = 60000;
const DISCARD_HISTORY_N = 5; // discards exposed to clients for the table's discard tray
const lobby = {
  members: new Map(), // token -> { token, name, at, lastSeen, lobbyCode }
  chat: [],
  // Tokens the sweeper removed for being idle (token -> when), so that tab is
  // told "removed: idle" and goes back to the start screen instead of
  // silently re-entering (Nov 3, 2026). Capped. Persisted with the lobby
  // snapshot when CHINCHON_STATE_FILE is set, and restored on boot.
  idleRemoved: new Map(),
  // The four "Up for a game" tables (R49 Dec 4, 2026; R50 Dec 13, 2026: seats
  // 7, 6, 5 and 4, each deals by itself when full). In memory only: a restart
  // clears them and players simply tap again.
  board: lobbyTable.createBoard(),
  // Bumped whenever the member list changes, so a poller can be told "nothing
  // changed" with a tiny reply (R50 load fix).
  rev: 0,
  // token -> { code, seatId, at }: where a table Start seated each player. The
  // player's next lobby poll collects it (once) and walks into the room.
  placed: new Map(),
  // Dec 13, 2026: lobby token -> { at, message } for tabs whose account was
  // just suspended, so the tab is told why (once its next poll arrives).
  suspended: new Map(),
  // Remaining Red Table humans whose host closed the table (token -> { at, code }).
  hostLeftClosed: new Map(),
};
const PLACED_TTL_MS = 2 * 60 * 1000;
const closedShuffled = new Map(); // code -> { at, hostLeft: true }
const CLOSED_SHUFFLED_TTL_MS = 2 * 60 * 1000;

// Cleanup timings (see sweepRooms). "Idle" = no /api poll from that human.
const CLEANUP = {
  SWEEP_INTERVAL_MS: 60 * 1000,          // how often the sweeper runs
  LOBBY_IDLE_MS: 30 * 60 * 1000,         // lobby member idle this long is removed
  WAITING_SEAT_IDLE_MS: 10 * 60 * 1000,  // departed seat in a not-yet-started room is removed
  ROOM_IDLE_MS: 15 * 60 * 1000,          // waiting / finished / rematch room with every human idle this long goes
  FINISHED_TTL_MS: 15 * 60 * 1000,       // finished match (no rematch pending) goes this long after game over
  GAME_IDLE_MS: 15 * 60 * 1000,          // multiplayer game in progress with every human idle this long goes
  SOLO_IDLE_MS: 30 * 60 * 1000,          // solo game in progress with its human idle this long goes
  SOLO_PAUSE_MS: 24 * 60 * 60 * 1000,    // paused solo game stays this long from the pause timestamp
  // Nov 3, 2026 (Dannel: "past games and abandoned tables and users stay
  // lingering"). A tab left open keeps polling, so "no poll" alone never fires
  // for it. lastActive is stamped only by real input (a tap/key reported with
  // the poll as act=1, or any seat action). A room whose humans have all had no
  // input this long goes even if a tab is still open.
  INPUT_IDLE_MS: 30 * 60 * 1000,
  LOBBY_SYSTEM_TTL_MS: 2 * 60 * 60 * 1000, // lobby "Room X started." lines older than this go
  LOBBY_CHAT_TTL_MS: 24 * 60 * 60 * 1000,  // any lobby chat line older than this goes
};

// Solo pause (human vs bots): freeze the table for up to 24 hours. Multiplayer
// rooms never use this path.
const SOLO_PAUSE_MS = CLEANUP.SOLO_PAUSE_MS;
const SOLO_PAUSE_MSG = Object.freeze({
  en: 'This solo game is paused.',
  es: 'Esta partida en solitario esta en pausa.',
});
const SOLO_PAUSE_ONLY_MSG = Object.freeze({
  en: 'Only a solo game can be paused.',
  es: 'Solo se puede pausar una partida en solitario.',
});

function soloPauseActive(room, now = Date.now()) {
  if (!room || room.mode !== 'solo' || !room.started) return false;
  if (room.match && room.match.gameOver) return false;
  const at = room.pausedAt;
  return typeof at === 'number' && at > 0 && now - at < SOLO_PAUSE_MS;
}

function soloPauseExpired(room, now = Date.now()) {
  if (!room || room.mode !== 'solo') return false;
  const at = room.pausedAt;
  return typeof at === 'number' && at > 0 && now - at >= SOLO_PAUSE_MS;
}

function expireSoloPause(room, now = Date.now()) {
  if (!soloPauseExpired(room, now)) return false;
  rooms.delete(room.code);
  lobby.rev++;
  return true;
}

function pauseView(room, now = Date.now()) {
  const paused = soloPauseActive(room, now);
  const liveSolo = !!(room && room.mode === 'solo' && room.started && !(room.match && room.match.gameOver));
  return {
    paused,
    canPause: liveSolo && !paused,
    pausedAt: paused ? room.pausedAt : null,
    pauseExpiresAt: paused ? room.pausedAt + SOLO_PAUSE_MS : null,
  };
}

function pausedSoloFor(token, now = Date.now()) {
  if (!token) return null;
  for (const room of rooms.values()) {
    if (!soloPauseActive(room, now)) continue;
    const seat = room.players.find((p) => !p.isBot && p.lobbyToken === token);
    if (!seat) continue;
    return {
      code: room.code,
      seatId: seat.id,
      gameMode: room.gameMode || 'classic',
      pausedAt: room.pausedAt,
      expiresAt: room.pausedAt + SOLO_PAUSE_MS,
    };
  }
  return null;
}

function resumeSoloRoom(room, now = Date.now()) {
  room.pausedAt = null;
  room.waiting = null;
  for (const p of room.players) {
    if (p.isBot) continue;
    p.lastSeen = now;
    p.lastActive = now;
  }
  if (Number.isFinite(room.turnClockRemainingMs)) {
    room.turnDeadline = now + room.turnClockRemainingMs;
    room.turnClockRemainingMs = null;
  }
  syncTurnClock(room, now);
}

function pausedActionReply(res) {
  return sendJson(res, 409, { error: SOLO_PAUSE_MSG.en, code: 'solo-paused', message: SOLO_PAUSE_MSG });
}

function lobbyEnter(name, priorToken, accountId) {
  // An idle-removed tab must not mint a fresh member. A person who types
  // their name again sends no prior token, so they can come back.
  if (priorToken && lobby.idleRemoved.has(priorToken)) return { removed: 'idle', error: 'idle' };
  // Registered names are locked to their email: never re-validated (Dec 13, 2026).
  const checked = accountId ? { name: String(name == null ? '' : name).trim() } : checkPlayerName(name);
  if (checked.error) return { error: checked.error, nameError: true };
  const clean = checked.name;
  // Dec 9, 2026 (Dannel): a signed-in player always shows their own name, never
  // "Dannel3". Their older lobby entries (another tab, an old session, or a
  // guest entry with their name from before they registered) are replaced.
  if (accountId) {
    for (const [t, m] of [...lobby.members]) {
      if (m.accountId === accountId || (!m.accountId && m.name.toLowerCase() === clean.toLowerCase())) {
        lobby.members.delete(t);
        lobby.rev++;
        lobbyTable.boardLeave(lobby.board, t);
      }
    }
  }
  const taken = new Set([...lobby.members.values()].map((m) => m.name.toLowerCase()));
  let finalName = clean;
  let n = 2;
  while (taken.has(finalName.toLowerCase())) finalName = `${clean}${n++}`;
  const token = newSessionToken();
  const lobbyCode = String(Math.floor(100 + Math.random() * 900)); // 3-digit unique-ish code
  lobby.rev++;
  lobby.members.set(token, { token, name: finalName, at: Date.now(), lastSeen: Date.now(), lastActive: Date.now(), lobbyCode, ...(accountId ? { accountId } : { guest: true }) });
  lobby.idleRemoved.delete(token);
  return { token, name: finalName, lobbyCode };
}

function findMemberByLobbyCode(lobbyCode) {
  for (const m of lobby.members.values()) {
    if (m.lobbyCode === String(lobbyCode)) return m;
  }
  return null;
}

function lobbyChatPush(name, text, member) {
  const t = String(text || '').trim().slice(0, 160);
  if (!t) return;
  // R59: keep the sender's lobby token so the guest label follows their
  // current state (it goes once they sign in).
  lobby.chat.push({ name, text: t, at: Date.now(), system: false, ...(member ? { token: member.token, guest: isGuestMember(member), handle: mentionHandleFor({ accountId: member.accountId, name: member.name }) } : {}) });
  if (lobby.chat.length > LOBBY_CHAT_CAP) lobby.chat = lobby.chat.slice(-LOBBY_CHAT_CAP);
}

function lobbySystem(text, room) {
  // `room` tags the line with its room code so the sweeper can drop it once
  // that room is gone (no more "Room ARMY started." weeks later).
  lobby.chat.push({ name: 'CHINCHON', text, at: Date.now(), system: true, ...(room ? { room } : {}) });
  if (lobby.chat.length > LOBBY_CHAT_CAP) lobby.chat = lobby.chat.slice(-LOBBY_CHAT_CAP);
}

// Deploy-safety signal (GET /api/activity). A restart must never kick anyone
// out of a match, so before every push we ask: is any room "active"? Active =
// its game has started (including a results/rematch screen) or its countdown
// is running, AND at least one human seat was seen in the last ACTIVE_HUMAN_MS
// (clients poll every ~1.5s, so a present player is always fresh).
// Visibility does not matter: public, private and solo rooms all count.
// Read-only and anonymous: no seat ids, tokens, names or cards, and private
// room codes are withheld (a code is enough to join a room).
const ACTIVE_HUMAN_MS = 60 * 1000;
function roomPhase(room) {
  if (!room.started) return 'countdown';
  if (room.match && room.match.gameOver) return room.pending ? 'rematch-countdown' : 'gameover';
  if (room.layoff && room.state && room.state.phase === 'layoff') return 'layoff';
  return (room.state && room.state.phase) || 'playing';
}
function activitySummary(now = Date.now()) {
  const list = [];
  let activeHumans = 0;
  for (const room of rooms.values()) {
    if (room.gone) continue;
    if (!room.started && !room.pending) continue;
    const humans = humanSeats(room).filter((p) => now - (p.lastSeen || 0) < ACTIVE_HUMAN_MS).length;
    if (!humans) continue;
    activeHumans += humans;
    list.push({
      code: room.visibility === 'public' ? room.code : null,
      mode: room.mode,
      visibility: room.visibility || 'private',
      phase: roomPhase(room),
      humans,
    });
  }
  return { activeRooms: list.length, activeHumans, rooms: list, checkedAt: new Date(now).toISOString() };
}

// Is this lobby token seated in a room that is still live (waiting room or a
// game that has not finished)? Such a player cannot be on the table.
function inLiveRoom(token) {
  if (!token) return false;
  for (const room of rooms.values()) {
    if (room.gone || (room.match && room.match.gameOver)) continue;
    if (room.players.some((pl) => !pl.isBot && pl.lobbyToken === token)) return true;
  }
  return false;
}
// Dec 31, 2026 (Dannel: "it says premier pass members only"): the live room a
// lobby member still sits in, so the Red Table can put them back in their seat.
function liveSeatOf(token) {
  if (!token) return null;
  for (const room of rooms.values()) {
    if (room.gone || (room.match && room.match.gameOver)) continue;
    const player = room.players.find((pl) => !pl.isBot && pl.lobbyToken === token);
    if (player) return { room, player };
  }
  return null;
}
function pruneTable(now = Date.now()) {
  for (const [tok, pl] of lobby.placed) if (now - pl.at > PLACED_TTL_MS) lobby.placed.delete(tok);
  return lobbyTable.boardPrune(lobby.board, lobby.members, now, inLiveRoom);
}
// R50 (Dec 13, 2026, Dannel: "fix the railway load"): the lobby is polled by
// every open tab, so a poll that finds nothing new gets a tiny reply, and the
// names list is capped. LOBBY_NAMES_SHOWN names are listed (you are always
// among them); total still counts everyone.
const LOBBY_NAMES_SHOWN = 60;
// A short fingerprint of everything a lobby poll shows that is the same for
// every viewer. It changes when anyone enters or leaves, when a chat line is
// added or dropped, or when anyone sits down, moves or stands up.
function lobbyRevision() {
  const last = lobby.chat.length ? lobby.chat[lobby.chat.length - 1].at : 0;
  const raw = [lobby.rev, lobby.members.size, lobby.chat.length, last, lobbyTable.boardSignature(lobby.board), quickPlay.openHostedSeatCount(rooms.values())].join('|');
  let h = 5381;
  for (let i = 0; i < raw.length; i++) h = ((h * 33) ^ raw.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
function handleForAccountId(accountId) {
  if (!accountId) return null;
  const a = accounts.get(accountId);
  if (!a) return null;
  return a.handle || accounts.ensureHandle(accountId);
}
function mentionHandleFor({ accountId, name, isBot }) {
  if (isBot) return null;
  const owned = handleForAccountId(accountId);
  if (owned) return owned;
  return name ? handlesMod.guestHandle(name) : null;
}
function countryForAccountId(accountId) {
  if (!accountId) return null;
  const a = accounts.get(accountId);
  return a && countriesMod.isCountry(a.country) ? countriesMod.normalizeCountry(a.country) : null;
}
function countryForPlayer(p) {
  if (!p || p.isBot) return null;
  return countryForAccountId(p.accountId);
}
function waitingRoomWithHandles(room, seatId) {
  const view = lobbyRoom.waitingRoomView(room, seatId);
  if (view && Array.isArray(view.seatCards)) {
    view.seatCards = view.seatCards.map((c) => {
      const p = (room.players || []).find((x) => x.seat === c.seat);
      return { ...c, handle: p ? mentionHandleFor(p) : null, accountId: p && p.accountId ? p.accountId : null, goldenCrown: wearsGoldenCrown(p && p.accountId), podiumMedal: podiumMedal(p && p.accountId) };
    });
  }
  return view;
}
function lobbyNames(token) {
  const all = [...lobby.members.values()];
  const row = (m) => ({ name: m.name, handle: mentionHandleFor({ accountId: m.accountId, name: m.name }), ...G(isGuestMember(m)) });
  if (all.length <= LOBBY_NAMES_SHOWN) return all.map(row);
  const shown = all.slice(0, LOBBY_NAMES_SHOWN);
  const me = token && lobby.members.get(token);
  if (me && !shown.includes(me)) shown[shown.length - 1] = me;
  return shown.map(row);
}
function isGuestMember(m) {
  return !!m && !m.accountId && m.guest !== false;
}
function roomChatOut(room) {
  return (room.chat || []).map((c) => {
    const { seatId, guest, ...rest } = c;
    const p = seatId ? room.players.find((x) => x.id === seatId) : null;
    const g = p ? isGuestSeat(p) : !!guest;
    const handle = p ? mentionHandleFor(p) : (c.handle || null);
    return { ...rest, ...(g ? { guest: true } : {}), ...(handle ? { handle } : {}) };
  });
}
function lobbyChatOut(c) {
  if (!c || c.system) { const { token, ...rest } = c || {}; return rest; }
  const { token, guest, ...rest } = c;
  const m = token ? lobby.members.get(token) : null;
  const g = m ? isGuestMember(m) : !!guest;
  const handle = m ? mentionHandleFor({ accountId: m.accountId, name: m.name }) : (c.handle || null);
  return { ...rest, ...(g ? { guest: true } : {}), ...(handle ? { handle } : {}) };
}
function lobbyState(token, canBig) {
  pruneTable();
  return {
    build: assetVersion(),
    v: lobbyRevision(),
    members: lobbyNames(token),
    ...podiumPayload(),
    total: lobby.members.size,
    youIn: !!(token && lobby.members.has(token)),
    chat: lobby.chat.map(lobbyChatOut),
    ...lobbyTable.boardView(lobby.board, lobby.members, token, { canBig }),
    // Nov 29, 2026 (Dannel): the Active matches section is gone from the
    // lobby, so the lobby state no longer carries a matches feed.
    pausedSolo: pausedSoloFor(token),
    openHostedSeats: quickPlay.openHostedSeatCount(rooms.values(), {
      lobbyToken: token,
      allowShuffled: allowShuffledQuickPlay(token && lobby.members.get(token) && lobby.members.get(token).accountId),
    }),
    shuffledPlay: shuffledPlayAllowed(token),
    gameModeCatalog: gameModes.catalog(),
    hostLeftNotice: hostLeftNoticeFor(token),
    announcements: announcements.list(),
    canEditAnnouncements: !!(token && lobby.members.get(token) && lobby.members.get(token).accountId && isOwnerAccount(lobby.members.get(token).accountId)),
  };
}

function shuffledPlayAllowed(token) {
  const member = token && lobby.members.get(token);
  const accountId = member && member.accountId;
  return canUseShuffledPlay(accountId);
}

// Injectable clock for the once-a-day Red Table Quick Play cap (tests).
let quickPlayNow = () => Date.now();
function setQuickPlayNow(fn) {
  quickPlayNow = typeof fn === 'function' ? fn : () => Date.now();
}

// Guests never take a Red Table. Pass / full-access accounts are unlimited.
// A signed-in free account gets one Red Table Quick Play per Pacific day.
function allowShuffledQuickPlay(accountId) {
  if (!accountId) return false;
  if (canUseShuffledPlay(accountId)) return true;
  return accounts.lastRedTableQuickPlayDay(accountId) !== quickPlay.dayKey(quickPlayNow());
}

function recordRedTableQuickPlay(accountId) {
  if (!accountId || canUseShuffledPlay(accountId)) return;
  accounts.markRedTableQuickPlayDay(accountId, quickPlay.dayKey(quickPlayNow()));
}

function seatHoldsPlayer(room, { accountId = null, lobbyToken = null } = {}) {
  if (!room || !Array.isArray(room.players)) return false;
  return room.players.some((p) => p && !p.isBot && (
    (accountId && p.accountId === accountId) || (lobbyToken && p.lobbyToken === lobbyToken)
  ));
}

function rejectShuffledWithoutPass(req, res, room, body = {}) {
  if (!room || !room.shuffledPlay) return false;
  if (room.potmTiebreak) return false;
  const me = requestAccount(req);
  if (me && canUseShuffledPlay(me.id)) return false;
  // A signed-in free account already seated by Quick Play keeps that seat
  // through the waiting room and the match. Hosting still needs a Pass.
  if (seatHoldsPlayer(room, { accountId: me && me.id, lobbyToken: body && body.lobbyToken })) return false;
  sendJson(res, 403, { error: shuffledPlay.PASS_MSG.en, code: 'needs-pass', message: shuffledPlay.PASS_MSG });
  return true;
}

// Deal a table's group (R49 Start, R50 auto-start): one private multi room,
// humans only (R48), seated in table order with the first name as host, dealt
// at once with no waiting room and no countdown. Everyone except `exceptToken`
// (the player whose tap triggered it, who gets the room straight in the reply)
// finds their seat in their next lobby poll. Returns the room, or null if
// fewer than 2 of the names are still in the lobby.
function dealTable(entries, exceptToken) {
  const live = entries.filter((e) => lobby.members.has(e.token));
  if (live.length < 2) return null;
  const hostEntry = live[0];
  const hostMember = lobby.members.get(hostEntry.token);
  const deck = requestedDeckForNewHost(hostEntry.deck, hostEntry.accountId ? { accountId: hostEntry.accountId } : null);
  const room = createRoom({ mode: 'multi', name: hostMember.name, lobbyToken: hostMember.token, visibility: 'private', deck });
  if (hostEntry.accountId) room.players[0].accountId = hostEntry.accountId;
  live.slice(1).forEach((e) => {
    const m = lobby.members.get(e.token);
    room.players.push({ id: newSeatId(), name: m.name, seat: room.players.length, isBot: false, connected: true, lastSeen: Date.now(), lastActive: Date.now(), lobbyToken: e.token, sessionToken: newSessionToken(), accountId: e.accountId || null });
  });
  startFreshMatch(room);
  const now = Date.now();
  room.players.forEach((pl) => { if (pl.lobbyToken !== exceptToken) lobby.placed.set(pl.lobbyToken, { code: room.code, seatId: pl.id, at: now }); });
  lobby.rev++;
  return room;
}

// Rejoin by SeatID: look up the lobby member, then find their active room/seat.
function lobbyRejoin(lobbyCode) {
  const member = findMemberByLobbyCode(lobbyCode);
  if (!member) return { error: 'no such SeatID' };
  for (const room of rooms.values()) {
    // Same identity check as every other way back into a seat.
    const claim = verifySeatClaim(room, { lobbyToken: member.token });
    if (claim.ok) {
      return { code: room.code, seatId: claim.seat.id, name: member.name };
    }
  }
  return { error: 'no active game for this SeatID' };
}

// View of a room's pending rematch for clients (counts down live).
function pendingView(room) {
  const pending = room.pending;
  return {
    code: room.code,
    secondsLeft: pending.hold ? null : Math.max(0, Math.ceil((pending.until - Date.now()) / 1000)),
    hold: !!pending.hold,
    hostName: pending.hostName,
    ...G(guestOfSeat(room, room.players.findIndex((p) => p.id === pending.startedBy))),
  };
}



// Elimination lives on room.match.players[i].out (set by matchMod.applyRound);
// room.players never carries `out`. Nov 8, 2026: reading players[i].out here was
// always undefined, so an eliminated seat was dealt back in. Always use these.
function seatIsOut(room, i) {
  return !!(room.match && room.match.players[i] && room.match.players[i].out);
}
function playingSeats(room) {
  return room.players.map((_, i) => i).filter((i) => !seatIsOut(room, i) && !room.players[i].spectator);
}

// Nov 8, 2026 (Dannel: "The message box with bots can be removed, they never
// respond"): room chat only shows when at least two humans are seated. Bots
// never chat. Spectating humans still count, as /api/room/chat lets any
// non-bot seat post. Recomputed on every poll, so a mid-game join shows it.
function roomChatEnabled(room) {
  return (room.players || []).filter((p) => !p.isBot).length >= 2;
}

// Cards a seat still holds. During the lay-off, melds laid face-up and cards
// attached elsewhere have left the hand: they live in room.layoff.remaining,
// while state.hands keeps the pre-close 7 (Nov 8, Dannel).
function seatHandCount(room, i) {
  const lo = room.layoff;
  if (lo && lo.remaining && Array.isArray(lo.remaining[i])) return lo.remaining[i].length;
  // After the lay-off (round end, game over) the hand is what was left over,
  // not the pre-close 7 (Nov 27, Dannel: fans kept showing seven).
  const ph = room.state && room.state.phase;
  if ((ph === 'roundEnd' || ph === 'over') && Array.isArray(room.lastRound)) {
    const r = room.lastRound.find((x) => x.seat === i);
    if (r && r.playing) return r.cards.length;
  }
  const h = room.state && room.state.hands && room.state.hands[i];
  return h ? h.length : 0;
}

function addFamilyBot(room) {
  const taken = new Set(room.players.map((p) => p.name));
  const bot = pickFamilyBots(1, Math.random, [...taken])[0];
  if (!bot) return false;
  room.players.push({
    id: newSeatId(), name: bot.name, seat: room.players.length, isBot: true, connected: true,
    lastSeen: Date.now(), lobbyToken: null, bot, botMood: shuffledBotMood(room, bot), sessionToken: null,
  });
  return true;
}

function fillShuffledBots(room, { finishing = false } = {}) {
  if (!room || !room.shuffledPlay) return;
  const max = room.maxPlayers || shuffledPlay.MAX_SEATS;
  const botCap = Math.max(0, max - shuffledPlay.MIN_HUMANS);
  // Waiting keeps 2 human seats open. A host Start fills every remaining seat.
  const want = finishing ? Math.max(0, max - humanSeats(room).length) : Math.min(botCap, room.shuffledBots || 0);
  while (room.players.filter((p) => p.isBot).length < want && room.players.length < max) {
    if (!addFamilyBot(room)) break;
  }
}

function shuffledReshufflesLeft(room) {
  if (!room || !room.shuffledPlay) return 0;
  const used = Number(room.reshufflesUsed) || 0;
  return Math.max(0, shuffledPlay.MAX_RESHUFFLES - used);
}

function shuffledReshuffleView(room, viewer) {
  const waiting = !!(room && room.shuffledPlay && !room.started && room.pending);
  const left = waiting ? shuffledReshufflesLeft(room) : 0;
  return {
    reshufflesLeft: room && room.shuffledPlay ? left : null,
    canReshuffle: !!(waiting && left > 0 && viewer && viewer.id === room.hostId && !viewer.isBot),
  };
}

function trimShuffledWaitingBots(room, want) {
  const target = Math.max(0, want || 0);
  for (let i = room.players.length - 1; i >= 0; i--) {
    if (room.players.filter((p) => p.isBot).length <= target) break;
    if (room.players[i] && room.players[i].isBot) room.players.splice(i, 1);
  }
  room.players.forEach((p, i) => { p.seat = i; });
}

function applyShuffledWaitingRoll(room, roll) {
  room.gameMode = gameModes.normalize(roll.gameMode);
  room.cardDeck = cardDeckOf(roll.deck);
  room.cardBack = roll.back;
  room.maxPlayers = roll.size;
  room.eliminationScore = roll.targetScore;
  room.botDifficulty = roll.botDifficulty;
  room.winXp = roll.winXp;
  if (room.cardDeck === 'hispania') ensureHispaniaBack(room);
  const humans = humanSeats(room).length;
  const max = room.maxPlayers || shuffledPlay.MAX_SEATS;
  const reserved = Math.max(shuffledPlay.MIN_HUMANS, humans);
  const wantBots = Math.min(
    Math.max(0, roll.bots || 0),
    Math.max(0, max - reserved),
    Math.max(0, max - humans),
  );
  room.shuffledBots = wantBots;
  trimShuffledWaitingBots(room, wantBots);
  fillShuffledBots(room);
  room.players.forEach((p, i) => { p.seat = i; });
  rollRoomBotMoods(room);
}

// Seat the free Play solo default bot (Wanape.Bot) in a waiting multi room.
function addWaitingFillBot(room) {
  if (!room || room.players.some((p) => p.isBot)) return false;
  const fb = CHIN_ONE;
  room.players.push({
    id: newSeatId(), name: fb.name, seat: room.players.length, isBot: true,
    connected: true, lastSeen: Date.now(), lobbyToken: null, bot: fb,
    botMood: rollBotMood(fb), sessionToken: null,
  });
  return true;
}

function startFreshMatch(room) {
  const humans = humanSeats(room);
  // Shuffled Play never starts with only one live human. Keep the waiting
  // room open for another live player instead of filling the table with bots.
  if (room.shuffledPlay && humans.length < shuffledPlay.MIN_HUMANS) {
    if (room.pending) room.pending.until = Date.now() + MULTI_COUNTDOWN_MS;
    return true;
  }
  if (room.potmTiebreak) {
    const need = (room.potmTiedIds || []).length;
    const seatedIds = humans.map((p) => p.accountId).filter(Boolean);
    if (seatedIds.length < need || !(room.potmTiedIds || []).every((id) => seatedIds.includes(id))) {
      if (room.pending) room.pending.hold = true;
      return true;
    }
  }
  if (room.shuffledPlay && !room.potmTiebreak) fillShuffledBots(room, { finishing: true });
  // R65 (Dec 28, 2026): a lone host at countdown expiry gets one default bot
  // (Wanape.Bot, the free Play solo bot) and the match starts in the room's
  // chosen mode and deck. A second human joining before expiry still plays
  // humans-only. Host Start still needs 2 humans (R48). Red Table keeps
  // waiting for another live player (handled above).
  if (room.mode === 'multi' && humans.length === 1 && !room.shuffledPlay) {
    addWaitingFillBot(room);
  }
  // No human left: delete the room. After the fill above a lone host has 2 seats.
  if (room.mode === 'multi' && (humanSeats(room).length < 1 || room.players.length < 2)) {
    room.gone = true;
    rooms.delete(room.code);
    return false;
  }
  // Solo mode rooms are started immediately in createRoom, so we should never get here.
  room.match = matchMod.createMatch(room.players.map((p) => p.name), roomGameMode(room), roomEliminationScore(room));
  // Tiebreak: the high-XP host deals. The engine's mano is the next seat, so
  // the dealer cannot also lead.
  const dealerSeat = room.potmTiebreak ? Math.max(0, room.players.findIndex((p) => p.id === room.hostId)) : null;
  room.state = turn.startRound(room.players.length, dealRng, dealerSeat);
  stampGameMode(room);
  stampElimination(room);
  rotateHispaniaBack(room);
  room.pending = null;
  room.started = true;
  room.startedAt = Date.now();
  if (gameModes.isPoker(roomGameMode(room))) {
    room.cardDeck = 'classic';
    pokerRoom.startMatch(room);
    consumePokerTickets(room);
    pokerRoom.beginHand(room, { dealRng });
  }
  lobbySystem(`Room ${room.code} started.`, room.code);
  runBotTurns(room);
  return true;
}

function startPendingMatch(room) {
  // A suspended player's seat never carries into a rematch (Dec 13, 2026).
  for (const s of room.players.filter((pl) => pl.suspended)) removePlayer(room, s.id);
  // Rematch: keep a bot-filled table (1 human + bot). A humans-only room that
  // dropped below 2 humans still closes, as before.
  if (room.mode === 'multi' && humanSeats(room).length < 1) { room.gone = true; rooms.delete(room.code); return; }
  if (room.mode === 'multi' && humanSeats(room).length < 2 && !room.players.some((p) => p.isBot)) {
    room.gone = true;
    rooms.delete(room.code);
    return;
  }
  room.match = matchMod.createMatch(room.players.map((pl) => pl.name), roomGameMode(room), roomEliminationScore(room));
  // Rematch: keep rotating the deal from the previous match (R12), so seat 0
  // is not always first. A missing previous dealer falls back to the default.
  const active = room.players.map((_, i) => i);
  room.state = turn.startMatchRound(room.players.length, dealRng, room.state, active);
  stampGameMode(room);
  stampElimination(room);
  rotateHispaniaBack(room);
  room.layoff = null;
  room.pending = null;
  room.startedAt = Date.now();
  room.started = true;
  room.recentTakenRanks = [];
  room.pokerPersisted = false;
  rollRoomBotMoods(room);
  if (gameModes.isPoker(roomGameMode(room))) {
    room.cardDeck = 'classic';
    pokerRoom.startMatch(room);
    consumePokerTickets(room);
    pokerRoom.beginHand(room, { dealRng });
  }
  // Chat is kept across rematches (same room, same players) — no clearing.
  lobbySystem(`Room ${room.code} started a new match.`, room.code);
  runBotTurns(room);
}


const rooms = new Map();

function makeCode() {
  // A real 4-letter word, English or Spanish, so the code can be read aloud
  // across a table and typed by hand (list rules live in src/room-words.js).
  let s;
  do {
    s = WORDS[Math.floor(Math.random() * WORDS.length)];
  } while (rooms.has(s));
  return s;
}

// Every seat id currently in play. /api/room/by-seat looks a seat up WITHOUT a
// room code, so seat ids must be unique across all live rooms, not just within
// one.
function liveSeatIds() {
  const ids = new Set();
  for (const room of rooms.values()) for (const pl of room.players) ids.add(pl.id);
  return ids;
}

// A seat id is what a player reads out or types to rejoin, so it is a short
// 3-digit number (100-999). Re-roll on the rare collision.
function newSeatId() {
  const taken = liveSeatIds();
  let id;
  let guard = 0;
  do {
    id = String(Math.floor(100 + Math.random() * 900));
  } while (taken.has(id) && ++guard < 5000);
  return id;
}

// Internal secrets — a seat's reclaim token and a lobby member's identity — are
// never shown to players, so they stay long and unguessable. A 3-digit secret
// would fall to a few hundred guesses.
function newSessionToken() {
  return Math.random().toString(36).slice(2, 10);
}

// ----------------------------------------------------------- family bots
// The family bots. Solo games draw opponents from this roster, fewest
// persisted games first. Each keeps its own name, look, and play-style;
// language mirrors the last chat message (handled client-side).
const { FAMILY_BOTS, CHIN_ONE, isBotName, rollBotMood, createBotRecords, pickFamilyBotsByGames } = require('./src/family-bots');
const botRecords = createBotRecords();
function shuffledBotMood(room, bot) {
  const mood = rollBotMood(bot);
  if (room && room.shuffledPlay && room.botDifficulty) {
    mood.skill = shuffledPlay.difficultyOf(room.botDifficulty).skill;
  }
  return mood;
}
function rollRoomBotMoods(room) {
  for (const p of room.players) {
    if (p && p.isBot && p.bot) p.botMood = shuffledBotMood(room, p.bot);
  }
}
function noteTakenDiscard(room, card) {
  if (!room || !card || card.rank == null) return;
  if (!Array.isArray(room.recentTakenRanks)) room.recentTakenRanks = [];
  room.recentTakenRanks.push(card.rank);
  if (room.recentTakenRanks.length > 4) room.recentTakenRanks.shift();
}
function botOptsFor(room, p) {
  if (p && p.isBot && p.bot && !p.bot.beginner) {
    const rec = botRecords.get(p.bot.name);
    const mood = p.botMood || (p.botMood = shuffledBotMood(room, p.bot));
    const skill = room && room.shuffledPlay && room.botDifficulty ? shuffledPlay.difficultyOf(room.botDifficulty).skill : mood.skill;
    return { skill, level: rec ? rec.level : 0, risky: !!mood.risky, lostKid: !!p.bot.lostKid, beginner: false, recentTakenRanks: room.recentTakenRanks || [] };
  }
  return { skill: seatSkill(p), level: 0, risky: false, lostKid: false, beginner: !!(p && p.bot && p.bot.beginner), recentTakenRanks: [] };
}
const { checkPlayerName, NAME_MSGS } = require('./src/player-names');

// Pick n distinct family bots: fewest persisted games first, ties broken
// at random so every bot gets play over time. Records survive restarts in
// the rooms snapshot (`familyBots`).
function pickFamilyBots(n, rng = Math.random, exclude = []) {
  return pickFamilyBotsByGames(n, { records: botRecords, rng, exclude });
}

// Visual deck for the room. card.deckId (0 or 1) is which physical copy a
// card came from in the 80-card shoe; it is not a theme. An unknown or missing
// value falls back to Stained Glass (Dec 28, 2026 default). A saved explicit
// deck, including classic (Doce), is kept. Legacy "birra" also falls back to
// Stained Glass.
//
// The host chooses the deck in the waiting room. Everyone at the table uses
// that one deck. Unlock checks apply only when the host picks; guests never
// have their own unlocks consulted for rendering. At open, Stained Glass and
// Doce (classic) are free for everyone.
const CARD_DECKS = ['stained-glass', 'classic', 'hispania', 'americana'];
const DEFAULT_CARD_DECK = shop.DEFAULTS.deck;
const DEFAULT_UNLOCKED_DECKS = shop.freeItems('deck');
// Hispania table backs: 20 Spanish regional flags. One slug is shared by every
// player at the table and rotates on each deal and each mid-hand stock reshuffle.
const HISPANIA_BACKS = Object.freeze([
  'andalucia', 'aragon', 'asturias', 'canarias', 'cantabria',
  'castilla-la-mancha', 'castilla-y-leon', 'cataluna', 'ceuta',
  'comunidad-valenciana', 'extremadura', 'galicia', 'islas-baleares',
  'la-rioja', 'llivia', 'madrid', 'melilla', 'murcia', 'navarra', 'pais-vasco',
]);

function isCardDeck(value) {
  return CARD_DECKS.includes(value);
}

function cardDeckOf(value) {
  return isCardDeck(value) ? value : DEFAULT_CARD_DECK;
}

// Chin-Poquer Phase 1: this mode always uses the Classic deck.
function deckForGameMode(gameMode, deck) {
  return gameModes.isPoker(gameMode) ? 'classic' : cardDeckOf(deck);
}

function roomCardDeck(room) {
  if (room && gameModes.isPoker(room.gameMode || (room.match && room.match.gameMode))) return 'classic';
  return cardDeckOf(room && room.cardDeck);
}

function hispaniaBackOf(value) {
  return HISPANIA_BACKS.includes(value) ? value : null;
}

function nextHispaniaBack(prev, rng = Math.random) {
  const pool = hispaniaBackOf(prev) ? HISPANIA_BACKS.filter((s) => s !== prev) : HISPANIA_BACKS.slice();
  return pool[Math.floor(rng() * pool.length)];
}

function hispaniaBackView(room) {
  return cardDeckOf(room && room.cardDeck) === 'hispania' ? hispaniaBackOf(room.hispaniaBack) : null;
}

function ensureHispaniaBack(room, rng = Math.random) {
  if (!room || cardDeckOf(room.cardDeck) !== 'hispania') return null;
  if (!hispaniaBackOf(room.hispaniaBack)) room.hispaniaBack = nextHispaniaBack(null, rng);
  return room.hispaniaBack;
}

function rotateHispaniaBack(room, rng = Math.random) {
  if (!room || cardDeckOf(room.cardDeck) !== 'hispania') return null;
  room.hispaniaBack = nextHispaniaBack(room.hispaniaBack, rng);
  return room.hispaniaBack;
}

// Items an account owns (bought with coins). Empty for guests or with coins off.
function ownedItemsOf(accountId) {
  return coins && accountId ? coins.owned(accountId) : [];
}
// R59 (Dec 13, 2026): is this account's yearly All-access pass active now?
function passActiveOf(accountId) {
  return !!(coins && accountId && passRules.isPassActive(coins.passFor(accountId)));
}

// Red Hot Shuffled Play: Yearly All-access Pass members, plus full-access
// accounts (Dannel, Lorena, and anyone who redeemed a family access code).
function canUseShuffledPlay(accountId) {
  return !!(accountId && (accounts.hasFullAccess(accountId) || passActiveOf(accountId)));
}

// R54 (Dec 13, 2026): may this account host rooms over the free size and sit at
// the 7, 6 and 5 seat tables? Guests (no account) may not while coins are on.
// With coins off nothing is gated.
function canHostBigFor(accountId) {
  return hostLimits.canHostBig({
    coinsOn: coinsEnabled(),
    owned: ownedItemsOf(accountId),
    full: !!(accountId && accounts.hasFullAccess(accountId)) || passRules.passCovers('unlock', passActiveOf(accountId)),
  });
}
// Solo with more than one bot needs the 'more-bots' unlock (Dec 14, 2026).
function canMoreBotsFor(accountId) {
  return hostLimits.canMoreBots({
    coinsOn: coinsEnabled(),
    owned: ownedItemsOf(accountId),
    full: !!(accountId && accounts.hasFullAccess(accountId)) || passRules.passCovers('unlock', passActiveOf(accountId)),
  });
}
// Minus 10 and Chinchon need the 'game-modes' unlock (Dec 19, 2026).
function canExtraModesFor(accountId) {
  return hostLimits.canExtraModes({
    coinsOn: coinsEnabled(),
    owned: ownedItemsOf(accountId),
    full: !!(accountId && accounts.hasFullAccess(accountId)) || passRules.passCovers('unlock', passActiveOf(accountId)),
  });
}
// Smoking Break host: Premier Pass or full access. Joiners, including guests, play free.
function canHostSmokingBreak(accountId) {
  return !!(accountId && (accounts.hasFullAccess(accountId) || passActiveOf(accountId)));
}
// One Killer Round: Premier Pass or full access. Joiners never need it.
function canHostKillerRoundFor(accountId) {
  return hostLimits.canHostKillerRound({
    coinsOn: coinsEnabled(),
    full: !!(accountId && accounts.hasFullAccess(accountId)),
    pass: passActiveOf(accountId),
  });
}
// Bilingual messages for the limit (the page shows message[lang]).
const LIVE_HOST_MSG = Object.freeze({
  en: 'Rooms of 5 to 7 players and the 7, 6 and 5 seat tables need "Host live tables of 5 to 7 players" (in the shop, Live Host).',
  es: 'Las salas de 5 a 7 jugadores y las mesas de 7, 6 y 5 necesitan "Organiza mesas en vivo de 5 a 7 jugadores" (en la tienda, Anfitrion en vivo).',
});
const ROOM_FULL_MSG = Object.freeze({ en: 'This room is full.', es: 'Esta sala esta llena.' });
const GAME_MODES_MSG = Object.freeze({
  en: 'Minus 10 and Chinchon need "Extra Game Modes" (in the shop, Extras). Classic is free.',
  es: 'Menos 10 y Chinchon necesitan "Modos de Juego" (en la tienda, Extras). Clasico es gratis.',
});
const POKER_GUEST_MSG = Object.freeze({
  en: 'Sign up for a free account to play Chin-Poquer with free Tickets and Chips.',
  es: 'Crea una cuenta gratis para jugar Chin-Poquer con tickets y fichas gratis.',
});
const POKER_TICKETS_MSG = Object.freeze({
  en: "Out of today's free tickets — refills tomorrow.",
  es: 'Se acabaron los tickets gratis de hoy — se recargan manana.',
});
function pokerStartGate(me) {
  if (!me) return { status: 403, error: 'needs account', code: 'needs-account', message: POKER_GUEST_MSG };
  const st = accounts.pokerStatus(me.id);
  if (!st || st.tickets < 1) return { status: 403, error: 'no tickets', code: 'no-tickets', message: POKER_TICKETS_MSG, tickets: 0 };
  return null;
}
function consumePokerTickets(room) {
  if (!room || room.pokerTicketsConsumed) return;
  for (const p of room.players || []) {
    if (!p || p.isBot || !p.accountId) continue;
    accounts.consumePokerTicket(p.accountId);
  }
  room.pokerTicketsConsumed = true;
}
function pokerExtrasFor(viewer) {
  const accountId = viewer && viewer.accountId;
  const st = accountId ? accounts.pokerStatus(accountId) : null;
  return {
    tickets: st,
    leaderboard: pokerStore.top(),
    personal: st,
    careerKnockouts: st ? st.knockouts : 0,
  };
}
const SMOKING_BREAK_MSG = Object.freeze({
  en: 'Smoking Break needs Premier Pass. Anyone can join a Smoking Break table.',
  es: 'Pausa de Cigarro necesita el Pase Premier. Cualquiera puede unirse a una mesa de Pausa de Cigarro.',
});
const KILLER_ROUND_MSG = Object.freeze({
  en: 'One Killer Round needs Premier Pass. Anyone can join a hosted table.',
  es: 'Ronda Mortal necesita Pase Premier. Cualquiera puede unirse a una mesa con anfitrion.',
});
const TURN_CLOCK_TICK_MS = 250;
// The lobby account behind a lobby token: the signed-in account when its name
// matches the lobby name (the same rule the table join uses), else none.
// R59: a guest who signs in (same lobby entry, same name as the locked
// account name) stops being a guest: the prefix goes. Only the entry's own
// name matching the account counts, so nobody else's entry is relabelled.
// R59: same for a seat in a room, when the signed-in account's locked name is
// the seat's name (a guest who signed in, or a seat made before signing in).
function linkSignedInSeat(req, room, seatId) {
  const p = room.players.find((x) => x.id === seatId);
  if (!p || p.isBot || p.accountId) return;
  const me = requestAccount(req);
  if (!me || me.name.toLowerCase() !== String(p.name).toLowerCase()) return;
  p.accountId = me.id;
  const m = p.lobbyToken ? lobby.members.get(p.lobbyToken) : null;
  if (m && !m.accountId && String(m.name).toLowerCase() === me.name.toLowerCase()) { m.accountId = me.id; delete m.guest; lobby.rev++; }
}
function linkSignedIn(req, member) {
  if (!member || member.accountId) return;
  const me = requestAccount(req);
  if (!me || me.name.toLowerCase() !== String(member.name).toLowerCase()) return;
  member.accountId = me.id;
  delete member.guest;
  for (const room of rooms.values()) {
    for (const p of room.players) {
      if (!p.isBot && !p.accountId && p.lobbyToken === member.token) p.accountId = me.id;
    }
  }
  lobby.rev++;
}
// A username change updates the live lobby entry and any seat already tied
// to this account, so the table and chat keep showing the same identity.
function renameAccountPresence(accountId, name) {
  if (!accountId || !name) return;
  for (const member of lobby.members.values()) {
    if (member.accountId === accountId) member.name = name;
  }
  for (const room of rooms.values()) {
    for (const p of room.players || []) {
      if (p.accountId === accountId) p.name = name;
    }
  }
}
function lobbyAccountId(req, member) {
  const me = requestAccount(req);
  return me && member && me.name.toLowerCase() === member.name.toLowerCase() ? me.id : null;
}

// Which decks a player may pick (Dec 11, 2026: levels unlock nothing). Free
// decks, decks the account bought with coins, every deck for a full-access
// account, plus any explicit unlockedDecks grant on the seat.
function unlockedDecksFor(player) {
  const granted = Array.isArray(player && player.unlockedDecks) ? player.unlockedDecks : DEFAULT_UNLOCKED_DECKS;
  const accountId = player && player.accountId;
  const full = !!(accountId && accounts.hasFullAccess(accountId)) || passRules.passCovers('deck', passActiveOf(accountId));
  const allowed = new Set(shop.unlockedDecks(ownedItemsOf(accountId), full).filter(isCardDeck));
  for (const d of granted) {
    if (isCardDeck(d)) allowed.add(d);
  }
  return CARD_DECKS.filter((d) => allowed.has(d));
}

// HTTP room creation: a new host only gets a paid deck if they have
// already unlocked it. Unknown, locked, or retired (birra) values fall back
// to Stained Glass so a room still opens.
function requestedDeckForNewHost(deck, player) {
  const value = cardDeckOf(deck);
  return unlockedDecksFor(player).includes(value) ? value : DEFAULT_CARD_DECK;
}

function roomGameMode(room) {
  return gameModes.normalize(room && (room.gameMode || (room.match && room.match.gameMode)));
}

function stampGameMode(room) {
  if (!room) return 'classic';
  room.gameMode = gameModes.normalize(room.gameMode);
  if (room.match) room.match.gameMode = room.gameMode;
  if (room.state) room.state.gameMode = room.gameMode;
  return room.gameMode;
}

function roomEliminationScore(room) {
  if (room && Number.isInteger(room.eliminationScore)) return room.eliminationScore;
  if (room && room.match && Number.isInteger(room.match.eliminationScore)) return room.match.eliminationScore;
  return gameModes.eliminationScore(roomGameMode(room));
}

function stampElimination(room) {
  if (!room || !room.match) return roomEliminationScore(room);
  room.match.eliminationScore = roomEliminationScore(room);
  return room.match.eliminationScore;
}

function clearTurnClock(room) {
  if (!room) return;
  room.turnDeadline = null;
  room.turnClockKey = null;
  room.turnClockRemainingMs = null;
  room.turnClockHoldUntil = null;
  room.turnClockCloseGraceUsed = false;
}

function turnClockKeyOf(room) {
  const st = room && room.state;
  if (!st) return null;
  const round = room.match && Number.isInteger(room.match.round) ? room.match.round : 0;
  return `${st.turn}:${st.phase}:${round}:${(st.discard && st.discard.length) || 0}:${(st.stock && st.stock.length) || 0}`;
}

function humanTurnClockActive(room) {
  if (!room || !room.started || !room.state) return false;
  if (room.match && room.match.gameOver) return false;
  if (!gameModes.hasTurnClock(roomGameMode(room))) return false;
  const ph = room.state.phase;
  if (ph !== 'draw' && ph !== 'discard') return false;
  const seat = room.state.turn;
  const p = room.players[seat];
  if (!p || p.isBot || p.standIn || p.spectator) return false;
  if (seatIsOut(room, seat)) return false;
  return true;
}

function freezeTurnClock(room, now = Date.now()) {
  if (!room) return;
  if (typeof room.turnDeadline === 'number' && room.turnDeadline > 0) {
    room.turnClockRemainingMs = Math.max(0, room.turnDeadline - now);
  }
}

function actingSeatId(room) {
  const seat = room && room.state && room.state.turn;
  const p = room && room.players && room.players[seat];
  return p && p.id ? p.id : null;
}

function armTurnClock(room, now = Date.now()) {
  if (!room || !humanTurnClockActive(room)) return false;
  if (typeof room.turnDeadline === 'number' && room.turnDeadline > 0) return false;
  const remain = Number.isFinite(room.turnClockRemainingMs) ? room.turnClockRemainingMs : gameModes.TURN_CLOCK_MS;
  room.turnDeadline = now + remain;
  room.turnClockRemainingMs = null;
  room.turnClockHoldUntil = null;
  return true;
}

function syncTurnClock(room, now = Date.now(), opts = {}) {
  if (!humanTurnClockActive(room)) {
    clearTurnClock(room);
    return;
  }
  if (soloPauseActive(room, now)) {
    if (room.turnClockRemainingMs == null && typeof room.turnDeadline === 'number') {
      freezeTurnClock(room, room.pausedAt || now);
    }
    return;
  }
  const key = turnClockKeyOf(room);
  if (room.turnClockKey !== key) {
    // New human draw/discard: hold the 17s clock until this player can act
    // (client finished bot replay / deal / shuffle) or the hold fallback ends.
    room.turnClockKey = key;
    room.turnDeadline = null;
    room.turnClockRemainingMs = null;
    room.turnClockHoldUntil = now + gameModes.TURN_CLOCK_HOLD_MS;
    room.turnClockCloseGraceUsed = false;
  }
  if (typeof room.turnDeadline === 'number' && room.turnDeadline > 0) return;
  const ready = !!(opts && opts.clockReady && opts.seatId && opts.seatId === actingSeatId(room));
  const holdOver = typeof room.turnClockHoldUntil === 'number' && now >= room.turnClockHoldUntil;
  if (ready || holdOver) armTurnClock(room, now);
}

function arrangingClose(room) {
  const st = room && room.state;
  if (!st) return false;
  if (st.phase === 'arrange' && st.closerIndex != null) return true;
  return closingSeatOf(room) === st.turn && st.phase === 'discard';
}

function autoPlayTurnTimeout(room) {
  const state = room && room.state;
  if (!state) return false;
  const seat = state.turn;
  if (state.phase === 'draw') {
    const drawn = turn.drawFromStock(state);
    if (drawn.reshuffled) {
      room.lastReshuffle = Date.now();
      rotateHispaniaBack(room);
    }
    if (!drawn.ok) return false;
    steps.pushStep(room, { type: 'draw', seat, from: 'stock', card: drawn.card });
    const card = drawn.card;
    syncTotals(room);
    const res = turn.discardCard(state, card, false);
    if (!res.ok) return false;
    steps.recordDiscard(room, seat, card, res);
    return true;
  }
  if (state.phase === 'discard') {
    syncTotals(room);
    const res = turn.timeoutDiscardPlay(state);
    if (!res.ok) return false;
    room.closing = null;
    steps.recordDiscard(room, seat, res.card, res);
    if (res.closed) beginLayoffForRoom(room);
    return true;
  }
  return false;
}

function expireTurnClock(room, now = Date.now(), opts = {}) {
  if (!room) return false;
  if (soloPauseActive(room, now)) {
    syncTurnClock(room, now, opts);
    return false;
  }
  syncTurnClock(room, now, opts);
  if (!humanTurnClockActive(room)) return false;
  if (!(typeof room.turnDeadline === 'number' && now >= room.turnDeadline)) return false;
  // Close/arrange in progress: one extra turn-length to finish laying the
  // close, then timeout auto-close (if legal) or a non-wild discard.
  if (arrangingClose(room) && !room.turnClockCloseGraceUsed) {
    room.turnClockCloseGraceUsed = true;
    room.turnDeadline = now + gameModes.TURN_CLOCK_MS;
    return false;
  }
  const seat = room.state.turn;
  const played = autoPlayTurnTimeout(room);
  if (played) {
    room.lastTurnTimeout = { seat, at: now, key: `${seat}:${now}:${room.turnClockKey || ''}` };
    runBotTurns(room);
  } else syncTurnClock(room, Date.now(), opts);
  return played;
}

function sweepTurnClocks(now = Date.now()) {
  for (const room of rooms.values()) expireTurnClock(room, now);
}

function turnClockView(room, now = Date.now(), opts = {}) {
  if (!room || !gameModes.hasTurnClock(roomGameMode(room))) {
    return { turnDeadline: null, turnSeconds: null, lastTurnTimeout: null };
  }
  expireTurnClock(room, now, opts);
  let deadline = typeof room.turnDeadline === 'number' ? room.turnDeadline : null;
  if (soloPauseActive(room, now) && Number.isFinite(room.turnClockRemainingMs)) {
    deadline = now + room.turnClockRemainingMs;
  }
  if (!humanTurnClockActive(room) && !soloPauseActive(room, now)) deadline = null;
  return {
    turnDeadline: deadline,
    turnSeconds: gameModes.TURN_SECONDS,
    lastTurnTimeout: room.lastTurnTimeout || null,
  };
}

function createRoom({ mode, name, bots, lobbyToken, visibility, countdownMs, deck, maxPlayers, family, gameMode, handSize }) {
  const rulesMode = gameModes.normalize(gameMode);
  const pokerHandSize = gameModes.isPoker(rulesMode) ? poker.normalizeHandSize(handSize) : 7;
  const cardDeck = deckForGameMode(rulesMode, deck);
  const code = makeCode();
  const players = [];

  if (mode === 'solo') {
    // Solo = human + random family bots: 1 by default; 1 to 6 with the
    // 'more-bots' unlock (Dec 14, 2026; checked in /api/room/new). Starts at once.
    const nBots = Math.max(1, Math.min(hostLimits.SOLO_MAX_BOTS, parseInt(bots, 10) || 1));
    players.push({ id: newSeatId(), name: name || 'You', seat: 0, isBot: false, connected: true, lastSeen: Date.now(), lastActive: Date.now(), lobbyToken: lobbyToken || null, sessionToken: newSessionToken() });
    // Dec 16, 2026: without The Unpredictable Family (or with coins off and no
    // flag) solo is ChinOne.Bot; with it, random family bots.
    const fam = family === false ? [CHIN_ONE] : pickFamilyBots(nBots);
    fam.forEach((fb, i) => {
      players.push({ id: newSeatId(), name: fb.name, seat: i + 1, isBot: true, connected: true, lastSeen: Date.now(), lobbyToken: null, bot: fb, botMood: rollBotMood(fb), sessionToken: null });
    });
    const host = players[0];
    const match = matchMod.createMatch(players.map((p) => p.name), rulesMode);
    const state = turn.startRound(players.length, dealRng);
    state.gameMode = rulesMode;
    const room = { code, mode, gameMode: rulesMode, pokerHandSize, players, match, state, started: true, startedAt: Date.now(), hostId: host.id, chat: [], pending: null, banned: [], visibility: 'private', cardDeck, openHosted: false, createdAt: Date.now(), recentTakenRanks: [] };
    rotateHispaniaBack(room);
    if (gameModes.isPoker(rulesMode)) {
      pokerRoom.startMatch(room);
      pokerRoom.beginHand(room, { dealRng });
    }
    rooms.set(code, room);
    return room;
  }

  // Multi: host only, waits for countdown. Bots are not added at create time;
  // a lone host at countdown expiry gets one default bot (R65).
  const host = { id: newSeatId(), name: name || 'Host', seat: 0, isBot: false, connected: true, lastSeen: Date.now(), lastActive: Date.now(), lobbyToken: lobbyToken || null, sessionToken: newSessionToken() };
  players.push(host);

  let pending = null;
  let started = false;
  let match = null;
  let state = null;
  let startedAt = null;
  // R48 (Dec 4, 2026): one kind of multi room. Always private (join by code or
  // link, code never published); the `visibility` argument is ignored.
  const vis = 'private';

  const until = Date.now() + (countdownMs || MULTI_COUNTDOWN_MS);
  pending = { until, hold: false, hostName: host.name, startedBy: host.id, type: 'fresh', visibility: vis };

  const room = { code, mode, gameMode: rulesMode, pokerHandSize, players, match, state, started, startedAt, hostId: host.id, chat: [], pending, banned: [], visibility: vis, cardDeck, openHosted: true, createdAt: Date.now() };
  // R54: the most players this room takes (set by /api/room/new from the host's
  // live host unlock). Rooms without it (tables, older saves) keep the cap of 7.
  if (maxPlayers) room.maxPlayers = maxPlayers;
  ensureHispaniaBack(room);
  rooms.set(code, room);
  return room;
}

// Advance the round state by auto-playing any bot seats. Returns when the
// next actor is a human, or the round phase is no longer 'draw'/'discard'.
function runBotTurns(room) {
  if (soloPauseActive(room)) return;
  try {
    const { state, players } = room;
    syncTotals(room);
    let guard = 0;
    let noStockStreak = 0;
    if (pokerRoom.isPokerRoom(room)) {
      pokerRoom.runBettingBots(room);
      if (room.poker && room.poker.stage === 'showdown') return;
      if (room.match && room.match.gameOver) return;
    }
    while (state && (state.phase === 'draw' || state.phase === 'discard') && guard < 500) {
      guard++;
      if (pokerRoom.bettingNow(room)) {
        pokerRoom.runBettingBots(room);
        if (pokerRoom.bettingNow(room)) return;
        if (room.poker && room.poker.stage === 'showdown') return;
      }
      if (pokerRoom.isPokerRoom(room) && room.poker && room.poker.stage !== 'play') return;
      const seat = state.turn;
      const p = players[seat];
      // A dropped human covered by a stand-in (see evaluateStandIn) plays here
      // exactly like a bot: same engine calls, so every ruling applies.
      if (!p || !(p.isBot || p.standIn)) return; // hand back to a human
      if (seatIsOut(room, seat) || pokerRoom.skippedSeat(room, seat)) { state.turn = turn.nextActiveTurn(state); continue; }
      if (pokerRoom.isPokerRoom(room) && state.phase === 'draw') {
        pokerRoom.maybeBotMidRaise(room, seat);
        if (pokerRoom.bettingNow(room)) {
          pokerRoom.runBettingBots(room);
          if (pokerRoom.bettingNow(room) || (room.poker && room.poker.stage === 'showdown')) return;
        }
      }

      const bOpts = botOptsFor(room, p);
      // Bot draw. Recorded after it happens; the turn itself is not delayed.
      if (state.phase === 'draw') {
        const src = bot.chooseDraw(state, bOpts.skill, bOpts);
        const fromDiscard = src === 'discard' && noStockStreak < 12 && !!turn.topOfDiscard(state);
        const r = fromDiscard ? turn.drawFromDiscard(state) : turn.drawFromStock(state);
        noStockStreak = fromDiscard ? noStockStreak + 1 : 0;
        if (!fromDiscard && r.reshuffled) {
          room.lastReshuffle = Date.now();
          rotateHispaniaBack(room);
        }
        if (!r.ok) return; // stock exhausted; round over
        if (fromDiscard) noteTakenDiscard(room, r.card);
        steps.pushStep(room, { type: 'draw', seat, from: fromDiscard ? 'discard' : 'stock', card: r.card });
      }
      // Bot discard / close.
      if (state.phase === 'discard') {
        syncTotals(room);
        const decision = bot.chooseTurn(state, bOpts.skill, bOpts);
        const res = turn.discardCard(state, decision.card, decision.close);
        if (!res.ok) return;
        steps.recordDiscard(room, seat, decision.card, res);
      }
    }
    // If the round just closed, set up an interactive lay-off (Slice 2). Bots
    // auto-play their lay-off turns; humans act via /api/layoff/*.
    if (state && state.phase === 'closed') {
      if (pokerRoom.isPokerRoom(room)) pokerRoom.resolveClose(room, accounts);
      else beginLayoffForRoom(room);
    }
    // If a lay-off is in progress and it's a bot's turn, auto-play it.
    if (room.layoff && room.layoff.phase === 'layoff') {
      runBotLayoffTurns(room);
    }
  } finally {
    syncTurnClock(room);
  }
}

function topOfDiscardOk(state) {
  const top = turn.topOfDiscard(state);
  return top && bot.improvesHand(state.hands[state.turn], top);
}

// ----------------------------------------------------------- reconnection
// No WebSocket: a client stamps lastSeen on every /api/state poll (~1.2s).
const AWAY_MS = 120000;        // no poll in 2 min => considered away (lenient: wifi blips / backgrounded tabs don't flip to amber)
const AWAY_END_MS = 8 * 60 * 1000; // a player away this long => match ends (auto continue-without)
const HOST_GRACE_MS = 60000;    // host away this long => promote next-oldest
const CONNECTED_MS = 45000;     // a seat that polled within this is "connected" (green)
// Crash rejoin (Nov 29, 2026, Dannel). A human seat with no poll for DROPPED_MS
// counts as dropped: its owner may reclaim it by room code + name from another
// device, and the table shows it as away. Once it has been silent for
// STANDIN_WAIT_MS and it is that seat's turn, a stand-in bot plays its turns
// (same engine, same rulings) until the owner polls again.
const DROPPED_MS = 20000;
const STANDIN_WAIT_MS = 60000;
const STANDIN_SKILL = 'cautious'; // safe moves: only closes on a Chinchon or a clean -10

function seatSkill(p) {
  if (p && p.bot) return p.bot.skill;
  return p && p.standIn ? STANDIN_SKILL : 'balanced';
}
function isDropped(p, now = Date.now()) {
  return !!p && !p.isBot && now - (p.lastSeen || 0) > DROPPED_MS;
}
// Another human (not this seat) is at the table right now. The stand-in only
// plays for an absent player while someone is there to play against; a room
// everyone has left just waits (and is swept as before).
function othersLive(room, seat, now = Date.now()) {
  return room.players.some((o, i) => i !== seat && !o.isBot && !o.spectator && !o.standIn && !isDropped(o, now));
}
// The seat that must act now: the turn in draw/discard, the lay-off's current
// player during a lay-off, otherwise nobody.
function actingSeat(room) {
  const st = room.state;
  if (!room.started || !st || (room.match && room.match.gameOver)) return null;
  if (pokerRoom.bettingNow(room)) return room.poker.toAct;
  if (st.phase === 'draw' || st.phase === 'discard') return st.turn;
  if (st.phase === 'arrange' && st.closerIndex != null) return st.closerIndex;
  if (st.phase === 'layoff' && room.layoff && room.layoff.phase === 'layoff') return layoffInteractive.currentPlayer(room.layoff);
  return null;
}
function standInDueAt(room, seat) {
  const p = room.players[seat];
  const hold = room.waiting && room.waiting.seat === seat && room.waiting.holdUntil ? room.waiting.holdUntil : 0;
  return Math.max((p.lastSeen || 0) + STANDIN_WAIT_MS, hold);
}
// Hand a dropped player's turn to a stand-in bot once STANDIN_WAIT_MS has
// passed (or the host's "Wait longer" hold has run out), then play every
// stand-in turn now due. Called on every poll/action via evaluateWaiting.
// Never eliminates, never makes anyone a spectator: the seat keeps its hand
// and score; only normal scoring can put it out.
function evaluateStandIn(room, now = Date.now()) {
  if (soloPauseActive(room, now)) return false;
  const seat = actingSeat(room);
  if (seat == null) return false;
  const p = room.players[seat];
  if (!p || p.isBot || p.spectator || seatIsOut(room, seat)) return false;
  if (!othersLive(room, seat, now)) return false;
  if (!p.standIn) {
    if (now < standInDueAt(room, seat)) return false;
    startStandIn(room, seat, now);
  }
  playStandIns(room);
  return true;
}
function startStandIn(room, seat, now = Date.now()) {
  const p = room.players[seat];
  p.standIn = true;
  p.standInSince = now;
  markStandInRound(room, seat);
  // Dec 14, 2026 (Dannel): the table is told the player dropped and a bot plays.
  noteBack(room, p, now, 'standin');
  if (room.waiting && room.waiting.seat === seat) room.waiting = null;
}
function playStandIns(room) {
  const ph = room.state && room.state.phase;
  if (ph === 'arrange') standInArrange(room);
  else if (ph === 'draw' || ph === 'discard') runBotTurns(room);
  else if (ph === 'layoff') runBotLayoffTurns(room);
}
// Best legal close the engine would lay for this kept hand. Used when a
// stand-in finishes arrange, and when a false-close mode Confirm arrives
// with no combinations laid but the seven still close.
function engineCloseDeclaration(hand, total, mode) {
  const best = scoring.canClose(hand, total, mode);
  const groups = best.ok ? (best.split.chinchon ? [hand.slice()] : best.split.melds) : [];
  const verdict = groups.length ? scoring.validateDeclaredClose(hand, groups, total, mode) : { ok: false, reason: best.reason };
  return { best, groups, verdict };
}
// The owner dropped after "Discard & close" but before laying out the seven.
// The close is already committed and legal (checked at the discard), so the
// stand-in lays the engine's best split, exactly as the close-confirm route
// would for that declaration.
function standInArrange(room) {
  const st = room.state;
  const seat = st.closerIndex;
  const p = room.players[seat];
  if (!p || !p.standIn || st.phase !== 'arrange') return false;
  const hand = st.hands[seat];
  const total = room.match.players[seat].total;
  const modeNow = roomGameMode(room);
  const { best, groups, verdict } = engineCloseDeclaration(hand, total, modeNow);
  room.closing = null;
  if (!verdict.ok && gameModes.falseCloseOnBadConfirm(modeNow)) {
    room.pendingCloseChoice = null;
    st.falseClose = { seat, hand: [...hand], reason: verdict.reason || best.reason, untilRoundEnd: true };
    st.closerIndex = null;
    st.phase = 'draw';
    st.turn = turn.nextActiveTurn(st);
    steps.pushStep(room, { type: 'falseClose', seat, hand: [...hand] });
    runBotTurns(room);
    return true;
  }
  room.pendingCloseChoice = verdict.ok ? verdict : null;
  st.phase = 'closed';
  steps.pushStep(room, { type: 'close', seat, melds: verdict.ok ? groups : [] });
  beginLayoffForRoom(room);
  return true;
}
// "NAME is back" (Dannel, Nov 29, 2026): when a dropped player (or one the
// stand-in was covering) comes back mid-game, everyone at the table gets a
// short notice. Fired once per return: the first poll or reclaim that ends
// the absence records it; later polls find the seat live and add nothing.
const BACK_NOTICE_MS = 8000;  // served this long after the return
const BACK_NOTICE_CAP = 10;
function wasAwayFromGame(room, p, now = Date.now()) {
  if (!p || p.isBot || !room.started || !room.match || room.match.gameOver) return false;
  return !!p.standIn || isDropped(p, now);
}
function noteBack(room, p, now = Date.now(), kind = 'back') {
  if (!Array.isArray(room.backNotices)) room.backNotices = [];
  room.backSeq = (room.backSeq || 0) + 1;
  room.backNotices.push({ seq: room.backSeq, kind, seat: room.players.indexOf(p), name: p.name, at: now }); // guest flag added when served (R59)
  if (room.backNotices.length > BACK_NOTICE_CAP) room.backNotices.splice(0, room.backNotices.length - BACK_NOTICE_CAP);
}
function backNoticesFor(room, now = Date.now()) {
  return (room.backNotices || []).filter((n) => now - n.at < BACK_NOTICE_MS).map((n) => ({ seq: n.seq, kind: n.kind || 'back', seat: n.seat, name: n.name, ...G(guestOfSeat(room, n.seat)) }));
}
// Dec 14, 2026 (Dannel: "put a limit because people could leave their bots just
// to gain XP all the time"): once a stand-in has played STANDIN_XP_ROUNDS rounds
// of a match for a seat (counted at each round's end, back or not), the bot still
// plays on but that seat earns no XP for the match, even if the player returns.
const STANDIN_XP_ROUNDS = 3;
function markStandInRound(room, seat) {
  const m = room.match;
  if (!m) return;
  m.standInThisRound = m.standInThisRound || {};
  m.standInThisRound[seat] = true;
}
function countStandInRounds(room) {
  const m = room.match;
  if (!m) return;
  const now = m.standInThisRound || {};
  m.standInRounds = m.standInRounds || {};
  room.players.forEach((p, i) => {
    if (!p || p.isBot || !(now[i] || p.standIn)) return;
    m.standInRounds[i] = (m.standInRounds[i] || 0) + 1;
  });
  m.standInThisRound = {};
}
function lostXpToStandIn(match, seat) {
  return !!(match && match.standInRounds && (match.standInRounds[seat] || 0) >= STANDIN_XP_ROUNDS);
}

// The owner is back: control returns at once (the next poll sees their turn).
function endStandIn(p) {
  if (p && p.standIn) { p.standIn = false; p.standInSince = null; }
}

// ---- Seat reclaim: ONE identity check --------------------------------------
// Every way of getting back into a seat (same-device auto rejoin, room code +
// name from another device, the SeatID rejoin, the lobby's rejoin) asks this
// one function who you are. Proofs are tried in order; each says whether it
// only works on a dropped seat. Accounts (email / Google sign-in) slot in here
// later as one more proof, e.g.
//   { via: 'account', match: (seat, proof) => !!proof.accountId && seat.accountId === proof.accountId, needsDropped: false }
function sameName(a, b) {
  const x = String(a || '').trim().toLowerCase();
  return !!x && x === String(b || '').trim().toLowerCase();
}
const SEAT_PROOFS = [
  // This device: the seat's secret session token (saved with the seat).
  { via: 'token', match: (seat, proof) => !!proof.seatId && !!proof.token && seat.id === proof.seatId && seat.sessionToken === proof.token, needsDropped: false },
  // This device's lobby identity (long secret kept in localStorage).
  { via: 'lobby', match: (seat, proof) => !!proof.lobbyToken && seat.lobbyToken === proof.lobbyToken, needsDropped: false },
  // The SeatID (shown to the owner, typed to rejoin; pre-existing contract).
  // A token that is presented must still be the seat's: a stale one means the
  // seat was taken over on another device, or the code now names a new room.
  { via: 'seatId', match: (seat, proof) => !!proof.seatId && seat.id === proof.seatId && (!proof.token || seat.sessionToken === proof.token), needsDropped: false },
  // Signed in (Nov 29, 2026): the seat belongs to this account. The account
  // is proven by the emailed code, so it works from any device, live or not.
  { via: 'account', match: (seat, proof) => !!proof.accountId && seat.accountId === proof.accountId, needsDropped: false },
  // Another device: the same name, only for a seat that has dropped, so
  // nobody can take over a player who is still at the table. A signed-in
  // player's seat is never handed out by name alone (guests keep this path).
  { via: 'name', match: (seat, proof) => !!proof.name && !seat.accountId && sameName(seat.name, proof.name), needsDropped: true },
];
// proof: { seatId?, token?, lobbyToken?, accountId?, name? }. Returns
//   { ok: true, seat, via }  or  { ok: false, error: 'banned' | 'seat-live' | 'no-seat' }.
function verifySeatClaim(room, proof = {}, now = Date.now()) {
  if (!room) return { ok: false, error: 'no-seat' };
  if (proof.lobbyToken && Array.isArray(room.banned) && room.banned.includes(proof.lobbyToken)) return { ok: false, error: 'banned' };
  let live = false;
  for (const rule of SEAT_PROOFS) {
    for (const seat of room.players) {
      if (seat.isBot || seat.suspended || !rule.match(seat, proof)) continue;
      if (rule.needsDropped && !isDropped(seat, now)) { live = true; continue; }
      return { ok: true, seat, via: rule.via };
    }
  }
  return { ok: false, error: live ? 'seat-live' : 'no-seat' };
}
// Put the claimant in the seat. A claim from another device (by name) rotates
// the seat token so a stale tab on the old device is displaced on its next poll.
function applySeatClaim(room, seat, via, now = Date.now()) {
  const back = wasAwayFromGame(room, seat, now);
  if (via === 'name' || via === 'account') seat.sessionToken = newSessionToken();
  seat.lastSeen = now; seat.connected = true; seat.lastActive = now;
  endStandIn(seat);
  if (room.waiting && room.players[room.waiting.seat] === seat) room.waiting = null;
  if (back) noteBack(room, seat, now);
  return seat;
}
// Join refusals (Dec 14, 2026): EN/ES, no accents in the Spanish UI.
const SOLO_PRIVATE_MSG = Object.freeze({ en: 'This is a private solo game. You cannot join it.', es: 'Esta es una partida privada en solitario. No puedes unirte.' });
const GAME_STARTED_MSG = Object.freeze({ en: 'This game has already started.', es: 'Esta partida ya ha empezado.' });
const SEAT_LIVE_MSG = {
  en: 'That player is still at the table. You can take the seat back only once it has dropped.',
  es: 'Ese jugador sigue en la mesa. Solo puedes recuperar el asiento cuando se haya desconectado.',
};

function stampSeen(room, seatId, act = false) {
  const p = room.players.find((x) => x.id === seatId);
  if (p && !p.suspended) {
    const back = wasAwayFromGame(room, p);
    p.lastSeen = Date.now(); p.connected = true;
    endStandIn(p); // back: they take their own turns again
    if (back) noteBack(room, p);
    // Only a reported tap/key (act=1) is input. A poll by itself, including
    // the first one after the seat is created, does not move lastActive.
    if (act) p.lastActive = p.lastSeen;
  }
}
// Any seat action (draw, discard, close, chat, rematch...) is real input.
function markActive(room, seatId) {
  const p = seatId && room.players.find((x) => x.id === seatId);
  if (p && !p.isBot && !p.suspended) p.lastActive = Date.now();
}
function isAway(p) {
  if (!p) return true;
  if (p.isBot) return false;
  return Date.now() - (p.lastSeen || 0) > AWAY_MS;
}
function humanSeats(room) {
  return room.players.filter((p) => !p.isBot);
}
// Nov 29, 2026: "continue" no longer turns the away player into a spectator.
// The host may hand the turn to the stand-in bot straight away instead of
// waiting out the 60 seconds; the seat keeps its hand and comes back the
// moment its owner does.
function canContinue(room) {
  return !!room.waiting;
}
// What the table sees while it waits on a dropped player: who, and how many
// seconds until the stand-in bot plays for them.
function waitingView(room, now = Date.now()) {
  const w = room.waiting;
  if (!w || !room.players[w.seat]) return null;
  return {
    seat: w.seat,
    name: room.players[w.seat].name,
    ...G(isGuestSeat(room.players[w.seat])),
    canContinue: canContinue(room),
    secondsLeft: Math.max(0, Math.ceil((standInDueAt(room, w.seat) - now) / 1000)),
  };
}
// Promote the next-oldest joined human to host after the grace window.
function promoteHost(room) {
  const cands = humanSeats(room).filter((p) => p.id !== room.hostId && !p.spectator);
  if (!cands.length) return;
  cands.sort((a, b) => a.seat - b.seat);
  room.hostId = cands[0].id;
  room.hostGraceSince = null;
  room.waiting = null;
}
// Called on every poll/action: update waiting state, host grace, rejoins.
function evaluateWaiting(room, now = Date.now(), opts = {}) {
  if (!room.started || !room.state) return;
  // A paused solo game freezes stand-in, away-end and host-grace clocks.
  if (soloPauseActive(room, now)) {
    syncTurnClock(room, now, opts);
    return;
  }
  expireTurnClock(room, now, opts);
  evaluateStandIn(room, now);
  const phase = room.state.phase;
  if (phase !== 'draw' && phase !== 'discard') { room.waiting = null; }
  if (room.waiting) {
    const wp = room.players[room.waiting.seat];
    // Back, or covered by the stand-in: nobody is waited on any more.
    if (!wp || wp.standIn || wp.spectator || !isDropped(wp, now) || room.state.turn !== room.waiting.seat) room.waiting = null;
  }
  const host = room.players.find((p) => p.id === room.hostId);
  if (host && !host.isBot && isAway(host) && !host.spectator) {
    if (!room.hostGraceSince) room.hostGraceSince = Date.now();
    else if (Date.now() - room.hostGraceSince > HOST_GRACE_MS) promoteHost(room);
  } else {
    room.hostGraceSince = null;
  }
  // Waiting starts as soon as the player on turn has dropped (DROPPED_MS), so
  // the table sees who it is waiting on before the stand-in takes over.
  if (!room.waiting && (phase === 'draw' || phase === 'discard')) {
    const cur = room.players[room.state.turn];
    if (cur && !cur.isBot && !cur.standIn && isDropped(cur, now) && !cur.spectator) {
      room.waiting = { seat: room.state.turn, since: now };
    }
  }
  // Auto-end: if any player has been away longer than AWAY_END_MS (8 min), the
  // match ends. We don't skip them — we just wait until they return or the
  // timeout hits, then stop the game.
  if (room.started && room.state && !room.match.gameOver) {
    // A seat the stand-in covers (or can cover: someone else is here) never
    // ends the match; it plays on until normal scoring decides it.
    const goneTooLong = room.players.some((p, i) => !p.isBot && !p.spectator && !p.standIn
      && now - (p.lastSeen || 0) > AWAY_END_MS && !othersLive(room, i, now));
    if (goneTooLong) {
      if (room.shuffledPlay) {
        for (const p of room.players) {
          if (!p.isBot && !p.spectator && now - (p.lastSeen || 0) > AWAY_END_MS) chargeShuffledAbandon(room, p);
        }
      }
      room.match.gameOver = true;
      room.state.phase = 'over';
    }
  }
}

// Periodic cleanup: drop rooms nobody is actively in so they don't pile up in
// memory or in the persisted state file. Rules (timings in CLEANUP below):
//   - waiting room (never dealt): seats whose player stopped polling for
//     WAITING_SEAT_IDLE_MS are removed (the host passes to the next player);
//     the room goes once no human is left, or every human has been idle for
//     ROOM_IDLE_MS.
//   - finished match (game over): goes FINISHED_TTL_MS after game over (time
//     to read the final scores), even if a tab is still open on the results.
//     A rematch countdown in progress keeps it, unless every human has been
//     idle for ROOM_IDLE_MS.
//   - game in progress: multiplayer goes once every human has been idle for
//     GAME_IDLE_MS; solo (one human vs bots) after SOLO_IDLE_MS.
// A room where a human polled recently is never touched mid-game.
// `now` and `opts` (any CLEANUP key) are injectable so tests can advance time
// without sleeping. Returns { rooms: [evicted codes], seats: removed seats }.
function noteGameOver(room, now = Date.now()) {
  const finished = !!(room.match && room.match.gameOver);
  if (finished && !room.gameOverAt) room.gameOverAt = now;
  else if (!finished && room.gameOverAt) room.gameOverAt = null;
}
function sweepRooms(now = Date.now(), opts = {}) {
  const c = { ...CLEANUP, ...opts };
  const out = { rooms: [], seats: 0 };
  const idleFor = (p) => now - (p.lastSeen || 0);
  const allIdle = (humans, ms) => !humans.some((p) => idleFor(p) < ms);
  // No input (tap, key or seat action) from any human for ms: an open tab
  // that only polls doesn't keep the room alive.
  // Input age uses lastActive only. A missing stamp is idle, not "just polled".
  const inputFor = (p) => now - (typeof p.lastActive === 'number' ? p.lastActive : 0);
  const allInactive = (humans, ms) => !humans.some((p) => inputFor(p) < ms);
  const evict = (code) => { rooms.delete(code); out.rooms.push(code); };
  for (const [code, room] of [...rooms]) {
    if (room.gone) { evict(code); continue; }
    noteGameOver(room, now);
    const finished = !!(room.match && room.match.gameOver);
    if (!room.started) {
      // Waiting room: drop departed seats first.
      const before = room.players.length;
      const hostId = room.hostId;
      room.players = room.players.filter((p) => p.isBot || idleFor(p) < c.WAITING_SEAT_IDLE_MS);
      const removed = before - room.players.length;
      if (removed) {
        out.seats += removed;
        room.players.forEach((p, i) => { p.seat = i; });
        if (room.shuffledPlay && !room.players.some((p) => p.id === hostId && !p.isBot)) {
          closeShuffledRoomByHost(room, { id: hostId, isBot: false });
          out.rooms.push(code);
          continue;
        }
        if (!room.players.some((p) => p.id === room.hostId)) {
          const next = room.players.find((p) => !p.isBot);
          room.hostId = next ? next.id : null;
        }
      }
      const humans = humanSeats(room);
      if (!humans.length || allIdle(humans, c.ROOM_IDLE_MS) || allInactive(humans, c.INPUT_IDLE_MS)) evict(code);
      continue;
    }
    const humans = humanSeats(room);
    if (finished) {
      const expired = !room.pending && now - room.gameOverAt >= c.FINISHED_TTL_MS;
      // A held / pending rematch used to keep a finished room forever while a
      // results tab stayed open; now it goes once nobody has tapped anything
      // for ROOM_IDLE_MS.
      if (expired || !humans.length || allIdle(humans, c.ROOM_IDLE_MS) || allInactive(humans, c.ROOM_IDLE_MS)) evict(code);
      continue;
    }
    // Paused solo: keep the room for 24h from the pause timestamp, even if
    // the human is idle or disconnected. After that the room goes.
    if (room.mode === 'solo' && typeof room.pausedAt === 'number' && room.pausedAt > 0) {
      const pauseMs = c.SOLO_PAUSE_MS || SOLO_PAUSE_MS;
      if (now - room.pausedAt >= pauseMs) { evict(code); lobby.rev++; }
      continue;
    }
    // Game in progress.
    const ms = room.mode === 'solo' ? c.SOLO_IDLE_MS : c.GAME_IDLE_MS;
    if (!humans.length || allIdle(humans, ms) || allInactive(humans, c.INPUT_IDLE_MS)) evict(code);
  }
  return out;
}

// Lobby chat: system lines about a room that no longer exists, system lines
// older than LOBBY_SYSTEM_TTL_MS, and any line older than LOBBY_CHAT_TTL_MS go.
// Returns how many lines were dropped.
function sweepLobbyChat(now = Date.now(), opts = {}) {
  const c = { ...CLEANUP, ...opts };
  const before = lobby.chat.length;
  lobby.chat = lobby.chat.filter((m) => {
    const age = now - (m.at || 0);
    if (age > c.LOBBY_CHAT_TTL_MS) return false;
    if (!m.system) return true;
    if (m.room && !rooms.has(m.room)) return false;
    return age <= c.LOBBY_SYSTEM_TTL_MS;
  });
  return before - lobby.chat.length;
}

// Periodic cleanup: drop lobby members with no input (tap, key, chat, enter)
// for CLEANUP.LOBBY_IDLE_MS (30 min), even if their lobby tab is still open
// (Nov 3, 2026, Dannel: "an idle user in the lobby for more than 30 min can be
// removed"). A seated player is kept only by their own lastActive at that
// table, and only while the match is still running. Another player's input
// does not shield them, and an open tab that only polls does not either.
const IDLE_REMOVED_CAP = 500;
function sweepLobby(now = Date.now(), opts = {}) {
  const ms = opts.LOBBY_IDLE_MS || CLEANUP.LOBBY_IDLE_MS;
  const seatsByToken = new Map();
  for (const room of rooms.values()) {
    const finished = !!(room.match && room.match.gameOver) || !!room.gone;
    for (const p of room.players) {
      if (p.isBot || !p.lobbyToken) continue;
      const e = seatsByToken.get(p.lobbyToken) || { shield: false, input: 0, poll: 0 };
      const input = typeof p.lastActive === 'number' ? p.lastActive : 0;
      // This seat only. A teammate's tap does not keep an idle name listed.
      if (!finished && input && now - input <= ms) e.shield = true;
      if (input > e.input) e.input = input;
      e.poll = Math.max(e.poll, p.lastSeen || 0);
      seatsByToken.set(p.lobbyToken, e);
    }
  }
  let removed = 0;
  for (const [token, member] of [...lobby.members]) {
    const seat = seatsByToken.get(token);
    if (seat && seat.shield) continue;
    // Gone (no poll: tab closed) or idle (polling, but no input): either way.
    // lastSeen is not input. A missing lastActive is idle.
    const lastPoll = Math.max(member.lastSeen || member.at || 0, seat ? seat.poll : 0);
    const memberInput = typeof member.lastActive === 'number' ? member.lastActive : 0;
    const lastInput = Math.max(memberInput, seat ? seat.input : 0);
    if (now - lastPoll > ms || !lastInput || now - lastInput > ms) {
      lobby.members.delete(token);
      lobby.rev++;
      lobby.idleRemoved.set(token, now);
      removed++;
    }
  }
  while (lobby.idleRemoved.size > IDLE_REMOVED_CAP) lobby.idleRemoved.delete(lobby.idleRemoved.keys().next().value);
  return removed;
}

// One cleanup pass (the server runs it every CLEANUP.SWEEP_INTERVAL_MS and
// once at boot after restoring the state file). Anything removed is written
// to CHINCHON_STATE_FILE right away, so evicted rooms don't come back after a
// restart. `file` is injectable for tests.
function runCleanup(now = Date.now(), opts = {}, file = STATE_FILE) {
  const r = sweepRooms(now, opts);
  const lobbyRemoved = sweepLobby(now, opts);
  const chatRemoved = sweepLobbyChat(now, opts);
  const changed = r.rooms.length > 0 || r.seats > 0 || lobbyRemoved > 0 || chatRemoved > 0;
  if (changed && file) safeSave(file);
  return { ...r, lobby: lobbyRemoved, chat: chatRemoved, saved: changed && !!file };
}

// ---------------------------------------------------------------- persistence
// Rooms and lobby members live in memory, so every restart (each push to main
// redeploys Railway) used to wipe all matches; the clients' next poll got 404
// "no such room" and bounced to the lobby. When CHINCHON_STATE_FILE is set (put
// it on a Railway volume, e.g. /data/rooms.json) we snapshot rooms + lobby to it:
//   - on SIGTERM/SIGINT (graceful shutdown),
//   - ~2s after any POST (debounced), and
//   - every 15s if anything was touched since the last save (covers a crash or
//     SIGKILL, and GET /api/state, which also mutates lastSeen/countdowns).
// Writes are atomic (temp file + rename). On boot the snapshot is restored and
// every absolute timestamp is shifted by the downtime, so countdowns and the
// away/idle timers resume where they were instead of jumping.
// Everything a room holds is plain JSON (arrays, objects, strings, numbers,
// booleans, null; cards are compared by id, never by identity), so
// JSON.stringify/parse round-trips it. The only Map is lobby.members, which is
// stored as an array of its values. Nothing at all happens when the env var is unset.
const STATE_FILE = process.env.CHINCHON_STATE_FILE || null;
const SAVE_DEBOUNCE_MS = 2000;
const SAVE_INTERVAL_MS = 15000;
const SNAPSHOT_VERSION = 1;
let stateDirty = false;
let saveDebounceTimer = null;

function snapshot() {
  return {
    version: SNAPSHOT_VERSION,
    savedAt: Date.now(),
    rooms: [...rooms.values()].filter((r) => !r.gone),
    lobby: { members: [...lobby.members.values()], chat: lobby.chat, idleRemoved: [...lobby.idleRemoved] },
    familyBots: botRecords.snapshot(),
  };
}

function saveRooms(file = STATE_FILE) {
  if (!file) return false;
  const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(snapshot()));
  fs.renameSync(tmp, file); // atomic on the same filesystem: readers never see half a file
  stateDirty = false;
  return true;
}

// Never throws (a full disk or missing volume must not take the server down).
function safeSave(file = STATE_FILE) {
  try { return saveRooms(file); } catch (e) { console.error('saveRooms failed:', e.message); return false; }
}

// Called for every API request. GETs only mark the state dirty (the 15s tick
// saves it); POSTs also schedule a debounced save.
function noteStateChange(isWrite) {
  if (!STATE_FILE) return;
  stateDirty = true;
  if (!isWrite || saveDebounceTimer) return;
  saveDebounceTimer = setTimeout(() => { saveDebounceTimer = null; safeSave(); }, SAVE_DEBOUNCE_MS);
  if (saveDebounceTimer.unref) saveDebounceTimer.unref();
}

function shiftTime(obj, key, gap) {
  if (obj && typeof obj[key] === 'number' && obj[key] > 0) obj[key] += gap;
}

// Restore a snapshot into the (empty, freshly booted) rooms map and lobby.
// Returns how many rooms were restored; a missing or corrupt file restores 0.
function loadRooms(file = STATE_FILE, now = Date.now()) {
  if (!file) return 0;
  let snap;
  try { snap = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return 0; }
  if (!snap || typeof snap !== 'object' || !Array.isArray(snap.rooms)) return 0;
  const gap = Math.max(0, now - (Number(snap.savedAt) || now));
  let n = 0;
  for (const room of snap.rooms) {
    if (!room || typeof room.code !== 'string' || !Array.isArray(room.players)) continue;
    shiftTime(room.pending, 'until', gap);
    shiftTime(room.waiting, 'since', gap);
    shiftTime(room, 'hostGraceSince', gap);
    shiftTime(room, 'startedAt', gap);
    shiftTime(room, 'gameOverAt', gap);
    shiftTime(room, 'pausedAt', gap);
    shiftTime(room, 'turnDeadline', gap);
    shiftTime(room, 'turnClockHoldUntil', gap);
    shiftTime(room.waiting, 'holdUntil', gap);
    if (Array.isArray(room.backNotices)) room.backNotices.forEach((n) => shiftTime(n, 'at', gap));
    for (const p of room.players) { shiftTime(p, 'lastSeen', gap); shiftTime(p, 'lastActive', gap); shiftTime(p, 'standInSince', gap); }
    if (!Array.isArray(room.chat)) room.chat = [];
    if (!Array.isArray(room.banned)) room.banned = [];
    if (room.voiceLink) {
      const v = validateVoiceLink(room.voiceLink.url);
      room.voiceLink = v.url ? { url: v.url, host: v.host } : null;
    }
    // Rooms saved before decks existed have no cardDeck; they take the current
    // default (Stained Glass). Legacy birra also falls back to Stained Glass.
    room.cardDeck = cardDeckOf(room.cardDeck);
    if (room.cardDeck === 'hispania') ensureHispaniaBack(room);
    // Snapshots without a game mode stay Classic.
    stampGameMode(room);
    if (room.shuffledPlay && !shuffledPlay.isWinXpTier(room.winXp)) room.winXp = shuffledPlay.rollWinXp();
    if (room.shuffledPlay && room.reshufflesUsed == null) room.reshufflesUsed = 0;
    rooms.set(room.code, room);
    n++;
  }
  const lob = snap.lobby;
  const members = Array.isArray(lob) ? lob : (lob && Array.isArray(lob.members) ? lob.members : []);
  for (const m of members) {
    if (!m || !m.token) continue;
    shiftTime(m, 'lastSeen', gap);
    shiftTime(m, 'lastActive', gap);
    shiftTime(m, 'at', gap);
    lobby.members.set(m.token, m);
  }
  if (lob && Array.isArray(lob.chat)) lobby.chat = lob.chat;
  if (snap.familyBots) botRecords.restore(snap.familyBots);
  // Nov 8, 2026: the idle-removed list used to live in memory only, so after
  // every restart (each deploy) an old tab still polling with its removed
  // token was no longer told "removed", self-healed by re-entering, and came
  // back as a fresh member with a new 30-min clock. Names lingered for days.
  if (lob && Array.isArray(lob.idleRemoved)) {
    for (const e of lob.idleRemoved) {
      if (Array.isArray(e) && e[0] && !lobby.members.has(e[0])) lobby.idleRemoved.set(e[0], (Number(e[1]) || 0) + gap);
    }
  }
  return n;
}

// Boot-time wiring for the real server process (not used by tests).
// Visitor counter (src/visitors.js): visitors.json beside the rooms file, saved on
// the same 15s tick and at shutdown. Hashes only; no IPs or names.
const visitors = visitorsMod.createVisitorLog({ file: visitorsMod.defaultFile() });

function startPersistence() {
  if (!STATE_FILE && !visitors.file) return null;
  const tick = setInterval(() => { if (STATE_FILE && stateDirty) safeSave(); visitors.save(); }, SAVE_INTERVAL_MS);
  if (tick.unref) tick.unref();
  return tick;
}

// Start an interactive lay-off from a closed round. Uses the melds the closer
// laid out themselves (room.pendingCloseChoice, a validated declaration) when a
// human closed; bots fall back to the engine's split.
function beginLayoffForRoom(room) {
  if (pokerRoom.isPokerRoom(room)) {
    pokerRoom.resolveClose(room, accounts);
    return;
  }
  const { state, players } = room;
  const active = playingSeats(room);
  const chosen = room.pendingCloseChoice || null;
  room.pendingCloseChoice = null;
  const lo = layoffInteractive.beginLayoff(state.hands, state.closerIndex, active, chosen, roomGameMode(room));
  if (!lo.valid) { state.phase = 'discard'; return; }
  // R44: the closer's melds were their turn; play moves straight on.
  // Dec 9, 2026 (Dannel): a human closer with a leftover gets a real lay-off
  // turn on the wrap (Lay, Ready, Not yet); bots keep the automatic last word.
  const closerP = players[state.closerIndex];
  layoffInteractive.openPastCloser(lo, { manualCloser: !!(closerP && !closerP.isBot && !closerP.standIn) });
  room.layoff = lo;
  room.state.phase = 'layoff';
  runBotLayoffTurns(room);
}

// Auto-play any bot seats during the lay-off. A bot lays its best melds, sheds
// every attachable leftover, then declares ready. Stops when it's a human's turn
// or the lay-off is done.
function runBotLayoffTurns(room) {
  if (soloPauseActive(room)) return;
  const { layoff: lo, players } = room;
  let guard = 0;
  while (lo && lo.phase === 'layoff' && guard < 200) {
    guard++;
    const seat = layoffInteractive.currentPlayer(lo);
    const p = players[seat];
    if (!p || !(p.isBot || p.standIn)) return; // hand back to a human
    if (seatIsOut(room, seat)) {
      layoffInteractive.declareReady(lo);
      steps.pushStep(room, { type: 'ready', seat, nextSeat: layoffInteractive.currentPlayer(lo) });
      continue;
    }

    // Bot lays its melds, then attaches leftovers, then readies.
    // Each of those is its own step so the table can show them one at a time.
    const plan = bot.planLayoff(lo, seat);
    for (const meld of plan.melds) {
      const r = layoffInteractive.layMeld(lo, meld);
      if (r.ok) steps.pushStep(room, { type: 'lay', seat, cards: meld });
    }
    // Greedily attach leftovers the engine says fit. Chinchon mode skips
    // this: players lay their own melds and keep leftover cards.
    if (lo.allowLayoffs !== false) {
      let progressed = true;
      while (progressed) {
        progressed = false;
        const split = scoring.bestSplit(lo.remaining[seat]);
        for (const card of split.leftovers) {
          const idx = bot.findAttach(lo.table, card, lo.locked);
          if (idx !== -1) {
            const r = layoffInteractive.attachCard(lo, card, idx);
            if (r.ok) {
              steps.pushStep(room, { type: 'attach', seat, card, meldIndex: idx });
              progressed = true;
              break;
            }
          }
        }
      }
    }
    layoffInteractive.declareReady(lo);
    steps.pushStep(room, { type: 'ready', seat, nextSeat: layoffInteractive.currentPlayer(lo) });
  }
  if (lo.phase === 'done') finishLayoff(room);
}

// Apply the finished lay-off scores to the match and deal the next round.
function finishLayoff(room) {
  const { layoff: lo, match, state } = room;
  // lo.scores is indexed by player seat (same shape as hands), so pass it
  // straight through. Nulls (shouldn't happen at 'done') become 0.
  const scores = lo.scores.map((s) => (s == null ? 0 : s));
  // Game over over the table (Nov 3, 2026): the last round's melds stay on
  // the felt under the final-scores panel, "messy, like a real table".
  room.lastTable = { table: lo.table, owners: lo.owners || null, locked: lo.locked || null, closerIndex: lo.closerIndex };
  // Nov 8, 2026 (Dannel: "show the cards that we're gonna get counted"): each
  // seat's cards still in hand once the lay-off is over, with the points they
  // score this round. Only ever served on roundEnd or game over.
  room.lastRound = roundReveal(room, lo, scores);
  countStandInRounds(room);
  matchMod.applyRound(match, {
    valid: true,
    chinchon: lo.chinchon,
    winner: lo.chinchon ? lo.winner : null,
    closerIndex: lo.closerIndex,
    scores,
  });
  // R44/R29: the closer's automatic last word may have shed the leftover onto
  // a meld laid during the lay-off (often a bot's). Record it as attach steps
  // so the table replays it instead of the card vanishing (Nov 8).
  if (lo.closerAuto && Array.isArray(lo.closerAuto.shed)) {
    for (const s of lo.closerAuto.shed) {
      steps.pushStep(room, { type: 'attach', seat: lo.closerIndex, card: s.card, meldIndex: s.meldIndex, auto: true });
    }
  }
  room.layoff = null;
  state.phase = 'over';
  if (match.gameOver) awardMatchXp(room);
  if (match.gameOver) { maybeRedeal(room); return; }
  // Nov 8, 2026 (Dannel): "I want to see what the bots have". The round no
  // longer redeals the instant the lay-off ends: it pauses on 'roundEnd' with
  // every meld on the felt until a player still in the game taps Next round.
  // A table with no such human (all bots left) deals straight on.
  if (roundEndHumans(room).length) {
    state.phase = 'roundEnd';
    room.roundEndAt = Date.now();
    return;
  }
  maybeRedeal(room);
}

// XP at game over: Classic (Dec 20, 2026) 250 for finishing, 500 for the win,
// 1,000 for a Chinchon close. Minus 10 and Chinchon (Dec 19, 2026): 250 for
// finishing, 750 for the win. Signed-in humans only; counted once per match.
function shuffledMatchLive(room) {
  return !!(room && room.shuffledPlay && room.started && room.match && !room.match.gameOver);
}

function chargeShuffledAbandon(room, seat) {
  if (!shuffledMatchLive(room) || !seat || seat.isBot || !seat.accountId) return null;
  // Tiebreak tables never charge the Red Table abandon penalty.
  if (room.potmTiebreak) return null;
  const key = `shuffled-abandon:${room.code}:${room.startedAt || 0}`;
  const before = accounts.get(seat.accountId);
  const beforeXp = before ? (before.xp || 0) : 0;
  const result = accounts.addXp(seat.accountId, -shuffledPlay.ABANDON_XP, key);
  const after = accounts.get(seat.accountId);
  const delta = after ? (after.xp || 0) - beforeXp : 0;
  if (result && !result.duplicate && delta) {
    playerOfMonth.recordPlayXp({ accountId: seat.accountId, delta, at: Date.now(), key });
  }
  return result;
}

function pruneClosedShuffled(now = Date.now()) {
  for (const [code, closed] of closedShuffled) {
    if (!closed || now - (closed.at || 0) > CLOSED_SHUFFLED_TTL_MS) closedShuffled.delete(code);
  }
  for (const [token, note] of lobby.hostLeftClosed) {
    if (!note || now - (note.at || 0) > CLOSED_SHUFFLED_TTL_MS) lobby.hostLeftClosed.delete(token);
  }
}

function hostLeftNoticeFor(token) {
  if (!token) return null;
  pruneClosedShuffled();
  const note = lobby.hostLeftClosed.get(token);
  if (!note) return null;
  lobby.hostLeftClosed.delete(token);
  return shuffledPlay.HOST_LEFT_MSG;
}

function closedShuffledReply(code) {
  pruneClosedShuffled();
  const closed = code && closedShuffled.get(code);
  if (!closed) return null;
  return {
    error: 'room expired',
    gone: true,
    code,
    hostLeft: true,
    abandonXp: 0,
    message: shuffledPlay.HOST_LEFT_MSG,
  };
}

// Host leaving a Red Table closes it. Other humans go back to the lobby with
// 0 XP lost; only the host pays ABANDON_XP, and only if the match was live.
function closeShuffledRoomByHost(room, hostSeat) {
  if (!room || !room.shuffledPlay) return null;
  const others = (room.players || []).filter((p) => p && !p.isBot && (!hostSeat || p.id !== hostSeat.id));
  const abandon = hostSeat ? chargeShuffledAbandon(room, hostSeat) : null;
  if (room.potmTiebreak && room.potmMonth) {
    playerOfMonth.forceFallback(room.potmMonth, Date.now(), potmLookup);
  }
  room.gone = true;
  closedShuffled.set(room.code, { at: Date.now(), hostLeft: true });
  rooms.delete(room.code);
  for (const p of others) {
    if (p.lobbyToken) lobby.hostLeftClosed.set(p.lobbyToken, { at: Date.now(), code: room.code });
  }
  lobby.rev++;
  return { abandon, others: others.length };
}

function potmLookup(accountId) {
  const a = accounts.get(accountId);
  if (!a) return null;
  return { name: a.name, handle: a.handle || null, level: accounts.levelOf(accountId) };
}
function potmRealXp(accountId) {
  const a = accounts.get(accountId);
  return a ? Math.max(0, Math.floor(Number(a.xp) || 0)) : 0;
}
function goldenCrownAccountId() {
  playerOfMonth.board({ lookup: potmLookup, realXpOf: potmRealXp });
  return playerOfMonth.reigningAccountId();
}
function wearsGoldenCrown(accountId) {
  return !!(accountId && accountId === goldenCrownAccountId());
}
function podiumMedal(accountId) {
  if (!accountId) return null;
  const podium = playerOfMonth.reigningPodium();
  if (accountId === podium.second) return 'silver';
  if (accountId === podium.third) return 'bronze';
  return null;
}
function podiumPayload() {
  const podium = playerOfMonth.reigningPodium();
  return {
    goldenCrownAccountId: podium.first,
    silverBadgeAccountId: podium.second,
    bronzeBadgeAccountId: podium.third,
  };
}
function recordMonthlyMatch(room, key, awards) {
  if (!room || room.potmTiebreak || !room.match) return;
  const xpByAccount = {};
  for (const a of awards || []) {
    if (a && a.accountId) xpByAccount[a.accountId] = a.xp;
  }
  playerOfMonth.recordMatch({
    matchKey: key,
    at: Date.now(),
    winnerSeat: room.match.winner,
    seats: room.players.map((pl, i) => ({
      accountId: pl.accountId,
      isBot: !!pl.isBot,
      spectator: !!pl.spectator,
      skip: !!(pl.suspended || lostXpToStandIn(room.match, i)),
    })),
    xpByAccount,
  });
}

function awardMatchXp(room) {
  const match = room.match;
  if (!match || !match.gameOver || match.xp) return match && match.xp;
  if (pokerRoom.isPokerRoom(room)) {
    pokerRoom.persistRun(room, accounts, pokerStore);
    match.xp = [];
    return match.xp;
  }
  const key = `${room.code}:${room.startedAt || 0}`;
  // Tiebreak crowns the winner and writes no lifetime or monthly XP.
  if (room.potmTiebreak) {
    match.xp = [];
    if (Number.isInteger(match.winner) && room.players[match.winner] && room.players[match.winner].accountId) {
      playerOfMonth.crownTiebreakWinner(room.potmMonth, room.players[match.winner].accountId);
      payGoldenCrownPrizes();
    }
    if (!match.botXp) match.botXp = botRecords.recordMatch(match, room.players);
    return match.xp;
  }
  // A suspended player's seat earns no XP; nor does a seat a stand-in bot
  // played STANDIN_XP_ROUNDS rounds for (Dec 14, 2026).
  const awardOpts = {};
  if (room.shuffledPlay && shuffledPlay.isWinXpTier(room.winXp)) awardOpts.winXp = room.winXp;
  const awards = xpMod.matchAwards(match, room.players.map((pl, i) => (pl.suspended || lostXpToStandIn(match, i) ? { ...pl, accountId: null } : pl)), awardOpts);
  match.xp = awards.map((a) => {
    const r = accounts.addXp(a.accountId, a.xp, key) || {};
    return { seat: a.seat, accountId: a.accountId, xp: a.xp, reason: a.reason, total: r.xp || 0, level: r.level || 0, levelUp: !!r.levelUp };
  });
  recordMonthlyMatch(room, key, awards);
  if (!match.botXp) match.botXp = botRecords.recordMatch(match, room.players);
  return match.xp;
}

function viewerXp(match, viewer) {
  if (!match || !Array.isArray(match.xp) || !viewer || !viewer.accountId) return null;
  const r = match.xp.find((x) => x.accountId === viewer.accountId);
  return r ? { xp: r.xp, reason: r.reason, total: r.total, level: r.level, levelUp: r.levelUp } : null;
}

// Table HUD: the win XP for this room's mode, from the same amounts the
// match-end award uses. Classic also sends the Chinchon-close win (1,000).
function xpWinView(gameMode, room) {
  const amounts = xpMod.amountsFor(gameMode);
  if (room && room.shuffledPlay && shuffledPlay.isWinXpTier(room.winXp)) {
    return { xpToWin: room.winXp, xpChinchonWin: room.winXp };
  }
  return {
    xpToWin: amounts.win,
    xpChinchonWin: (xpMod.extraMode(gameMode) || xpMod.killerMode(gameMode)) ? null : amounts.chinchon,
  };
}

function roundReveal(room, lo, scores) {
  return room.players.map((p, i) => {
    const playing = lo.order ? lo.order.includes(i) : true;
    if (!playing) return { seat: i, name: p.name, ...(countryForPlayer(p) ? { country: countryForPlayer(p) } : {}), ...G(isGuestSeat(p)), playing: false, cards: [], points: null };
    let cards = (lo.remaining && lo.remaining[i]) || [];
    // A closer who never acted keeps the pre-close hand in remaining; what
    // they hold is the declared leftover.
    if (i === lo.closerIndex && cards.length === 7 && Array.isArray(lo.closerLeftovers)) cards = lo.closerLeftovers;
    return { seat: i, name: p.name, ...(countryForPlayer(p) ? { country: countryForPlayer(p) } : {}), ...G(isGuestSeat(p)), playing: true, closer: i === lo.closerIndex, cards: cards.slice(), points: scores[i] };
  });
}

// Keep the round state's copy of the totals current (cheap; called before any
// close). Totals are no longer used to block a close (R47).
function syncTotals(room) {
  if (room.state && room.match) room.state.totals = room.match.players.map((p) => p.total);
  stampGameMode(room);
}

// Humans still in the match: they may move a paused round on.
function roundEndHumans(room) {
  return playingSeats(room).filter((i) => !room.players[i].isBot);
}

// Leave the round-end pause and deal the next round.
function continueRound(room) {
  if (soloPauseActive(room)) return false;
  if (!room.state || room.state.phase !== 'roundEnd') return false;
  room.state.phase = 'over';
  room.roundEndAt = null;
  if (pokerRoom.isPokerRoom(room)) {
    pokerRoom.continueAfterShowdown(room);
    if (room.match && room.match.gameOver) {
      pokerRoom.persistRun(room, accounts, pokerStore);
    } else {
      runBotTurns(room);
    }
    return true;
  }
  maybeRedeal(room);
  return true;
}

// After a round resolves, deal the next one if the match isn't over.
function maybeRedeal(room) {
  const { match, players, state } = room;
  if (match.gameOver) { room.state.phase = 'over'; return; }
  room.lastRound = null; // a new deal: last round's counted cards are history
  const active = playingSeats(room);
  // The deal (and so the first turn) moves one seat to the left (R12).
  room.state = turn.startNextRound(state, players.length, Math.random, active);
  stampGameMode(room);
  rotateHispaniaBack(room);
  runBotTurns(room);
}

// Test hook helper (see /api/test/rig): swap the requested cards into a seat's
// hand from wherever they are (stock, discard, other hands). Every card stays in
// play exactly once.
function rigHand(state, seat, cardIds) {
  const hand = state.hands[seat];
  if (!hand || !Array.isArray(cardIds) || cardIds.length > hand.length) return false;
  const piles = [state.stock, state.discard, ...state.hands.filter((_, i) => i !== seat)];
  const want = cardIds.filter((id) => !hand.some((c) => c.id === id));
  const spare = hand.filter((c) => !cardIds.includes(c.id));
  for (const id of want) {
    const pile = piles.find((pl) => pl.some((c) => c.id === id));
    if (!pile) return false;
    const i = pile.findIndex((c) => c.id === id);
    const out = spare.shift();
    const incoming = pile[i];
    pile[i] = out;
    hand[hand.indexOf(out)] = incoming;
  }
  return true;
}

// ----------------------------------------------------------- serialization

// Rules gate for the Close button: can this 8-card hand close at all, with any
// discard? Only a yes/no ever leaves the server -- never a decomposition, so the
// player still has to find and lay out their own melds (no hints).
// The hand here is 8 cards (drawn, not yet discarded), so every possible
// discard is tried. It uses allCloseSplits, the most permissive check, so the
// button never hides a close the declared-close validator would accept.
function closeAvailable(hand, total = null, mode = null, handSize = 7) {
  if (gameModes.isPoker(mode) && poker.normalizeHandSize(handSize) === 5) {
    if (!Array.isArray(hand) || hand.length !== 6) return false;
    for (let i = 0; i < hand.length; i++) {
      const kept = [...hand.slice(0, i), ...hand.slice(i + 1)];
      if (poker.canCloseFive(kept).ok) return true;
    }
    return false;
  }
  if (!Array.isArray(hand) || hand.length !== scoring.HAND_SIZE + 1) return false;
  // Minus 10: Close is always offered on the discard turn. The player decides.
  if (gameModes.closeAlwaysAvailable(mode)) return true;
  for (let i = 0; i < hand.length; i++) {
    const kept = [...hand.slice(0, i), ...hand.slice(i + 1)];
    if (scoring.allCloseSplits(kept, total, mode).length > 0) return true;
  }
  return false;
}

// Per-card gate for "Discard & close". Ids only, plus a short reason code when
// throwing that card does not leave a legal close of the other seven. No meld
// lists. null unless this is an 8-card discard turn.
function closeCardsFor(hand, total = null, mode = null, handSize = 7) {
  if (gameModes.isPoker(mode) && poker.normalizeHandSize(handSize) === 5) {
    if (!Array.isArray(hand) || hand.length !== 6) return null;
    return hand.map((card) => {
      const kept = hand.filter((c) => c.id !== card.id);
      const check = poker.canCloseFive(kept);
      if (check.ok) return { id: card.id, ok: true };
      return { id: card.id, ok: false, reason: 'no' };
    });
  }
  if (!Array.isArray(hand) || hand.length !== scoring.HAND_SIZE + 1) return null;
  return hand.map((card) => {
    if (gameModes.closeAlwaysAvailable(mode)) return { id: card.id, ok: true };
    const kept = hand.filter((c) => c.id !== card.id);
    const check = scoring.canClose(kept, total, mode);
    if (check.ok) return { id: card.id, ok: true };
    return { id: card.id, ok: false, reason: 'no' };
  });
}

function exposedHandFor(room, seat) {
  const fc = room && room.state && room.state.falseClose;
  if (!fc || fc.seat !== seat || !Array.isArray(fc.hand)) return null;
  return fc.hand;
}

// Nov 3, 2026 (Dannel: "place a distinctive marker when someone is in the
// process of closing"). A player in close mode tells the server; everyone sees
// a "Closing…" badge on that seat. It only counts while that player is still
// on their discard turn, so a close, a discard or a turn change clears it.
function closingSeatOf(room) {
  const c = room && room.closing;
  const st = room && room.state;
  if (!c || !st || room.layoff) return null;
  // After Discard & close the card is already gone and the close is committed.
  // The seat stays "Closing…" while they arrange the seven.
  if (st.phase === 'arrange' && st.closerIndex != null) return st.closerIndex;
  if (st.turn !== c.seat || st.phase !== 'discard') return null;
  // Same turn only: the hand changes with every draw and discard.
  if (handKeyOf(st.hands[c.seat]) !== c.handKey) return null;
  return c.seat;
}
function handKeyOf(hand) {
  return (hand || []).map((c) => c.id).sort().join(',');
}

// Build id from asset mtimes: busts ?v= on the page, and rides on every state
// so a tab opened before a redeploy knows to reload (Dannel, Nov 26).
function assetVersion() {
  try {
    const a = fs.statSync(path.join(PUBLIC_DIR, 'app.js')).mtimeMs;
    const s = fs.statSync(path.join(PUBLIC_DIR, 'style.css')).mtimeMs;
    let snd = 0;
    try { snd = fs.statSync(path.join(PUBLIC_DIR, 'sound.js')).mtimeMs; } catch { /* optional */ }
    return Math.round(a + s + snd).toString(36);
  } catch { return '1'; }
}

function roomViewer(room, seatId) {
  if (!room || !seatId) return null;
  const seated = (room.players || []).find((p) => p.id === seatId);
  if (seated) return seated;
  return (room.watchers || []).find((w) => w.id === seatId) || null;
}

// Live Tiebreak audience: connected watchers only, never the seated players.
function watchingCount(room, now = Date.now()) {
  if (!room || !room.potmTiebreak) return 0;
  return (room.watchers || []).filter((w) => w && now - (w.lastSeen || 0) < CONNECTED_MS).length;
}

function serialize(room, seatId, since, clockOpts) {
  // Auto-start a pending room once its window elapses (no hold). Handles both
  // rematch pending and a freshly created room's countdown.
  // MUST run before reading room.state — otherwise the first poll after the
  // timer still serializes the pre-start empty view (started:true, no cards).
  if (room.pending && !room.pending.hold && Date.now() >= room.pending.until) {
    if (room.pending.type === 'fresh') {
      const ok = startFreshMatch(room);
      if (!ok) return { gone: true, code: room.code }; // room deleted (no human left)
    } else {
      startPendingMatch(room);
    }
  }
  const { state, match, players } = room;
  if (room.gone) return { gone: true, code: room.code };
  noteGameOver(room);
  if (room.match && room.match.gameOver && pokerRoom.isPokerRoom(room)) {
    pokerRoom.persistRun(room, accounts, pokerStore);
  }
  if (!state) {
      const viewer = roomViewer(room, seatId);
      // No seat (or an unknown one) sees no private cards: -1 matches nobody.
      // It used to fall back to seat 0, which handed out that player's hand.
      const viewerSeat = viewer && !viewer.spectator ? viewer.seat : -1;
      const opponents = players.map((p, i) => ({
              seat: p.seat,
              name: p.name,
              handle: mentionHandleFor(p),
              ...G(isGuestSeat(p)),
              isBot: p.isBot,
              botEmoji: p.bot ? (p.bot.emoji || '') : '',
              botColor: p.bot ? p.bot.color : (/\\.Bot$/i.test(p.name || '') ? '#7c4dff' : ''),
              level: (p.accountId && !p.isBot) ? accounts.levelOf(p.accountId) : null,
              accountId: (!p.isBot && p.accountId) ? p.accountId : null,
              goldenCrown: wearsGoldenCrown(p.accountId),
    podiumMedal: podiumMedal(p.accountId),
              out: false,
              spectator: !!p.spectator,
              away: false,
              total: 0,
              handCount: 0,
              reveal: false,
              isYou: p.id === seatId,
            }));
      const scoreboard = players.map((p, i) => {
        const pc = players[i];
        const connected = pc.isBot ? true : (Date.now() - (pc.lastSeen || 0) < CONNECTED_MS);
        return {
          id: pc.id,
          name: p.name,
          ...(countryForPlayer(pc) ? { country: countryForPlayer(pc) } : {}),
          ...G(isGuestSeat(pc)),
          total: 0,
          out: false,
          isBot: pc.isBot,
          kickSeatId: (!!viewer && viewer.id === room.hostId && pc.id !== seatId) ? pc.id : null,
          eliminatedRank: 0,
          away: isAway(pc),
          dropped: isDropped(pc),
          standIn: !!pc.standIn,
          connected,
          spectator: !!pc.spectator,
        };
      });
      return {
        code: room.code,
        mode: room.mode,
        gameMode: roomGameMode(room),
        eliminationScore: roomEliminationScore(room),
        ...xpWinView(roomGameMode(room), room),
        cardDeck: roomCardDeck(room),
        hispaniaBack: hispaniaBackView(room),
        unlockedDecks: unlockedDecksFor(viewer),
        visibility: room.visibility || 'private', // always 'private' for new rooms (R48); older saved rooms may say 'public'
        started: room.started,
        shuffledPlay: !!room.shuffledPlay,
        botDifficulty: room.shuffledPlay ? room.botDifficulty || null : null,
        cardBack: room.shuffledPlay ? room.cardBack || null : null,
        botCount: room.shuffledPlay ? room.players.filter((p) => p.isBot).length : null,
        humanCount: room.shuffledPlay ? humanSeats(room).length : null,
        winXp: room.shuffledPlay && shuffledPlay.isWinXpTier(room.winXp) ? room.winXp : null,
        abandonXp: room.shuffledPlay ? shuffledPlay.ABANDON_XP : null,
        waitingForLive: !!(room.shuffledPlay && !room.started && humanSeats(room).length < shuffledPlay.MIN_HUMANS),
        waitLiveMessage: room.shuffledPlay ? shuffledPlay.WAIT_MSG : null,
        ...shuffledReshuffleView(room, viewer),
        gameOver: false,
        pending: room.pending ? pendingView(room) : null,
        chinchonWin: false,
        winner: null,
        winnerSeat: null,
        hostId: null,
        isHost: !!viewer && viewer.id === room.hostId,
        spectator: !!viewer && !!viewer.spectator,
        potmTiebreak: !!room.potmTiebreak,
        watchingCount: watchingCount(room),
        ...podiumPayload(),
        voiceLink: room.voiceLink || null,
        waiting: waitingView(room),
        ...pauseView(room),
        ...turnClockView(room, Date.now(), clockOpts),
        phase: null,
        turnSeat: null,
        isYourTurn: false,
        layoff: null,
        stockCount: 0,
        lastReshuffle: 0,
        discardTop: null,
        discardHistory: [],
        yourHand: [],
        lastDrawnId: null,
        yourDeadwood: [],
        canClose: false,
        falseClose: null,
        exposedHands: [],
        opponents,
        scoreboard,
        chat: roomChatOut(room),
        chatEnabled: roomChatEnabled(room),
        lobby: players.map((p) => ({ name: p.name, handle: mentionHandleFor(p), isBot: p.isBot, ...G(isGuestSeat(p)) })),
        aloneNotice: !!room.aloneNotice,
        sessionToken: viewer && viewer.sessionToken ? viewer.sessionToken : null,
        backNotices: backNoticesFor(room),
        ...waitingRoomWithHandles(room, seatId), // seat cards, ready, join toasts, reactions
        ...steps.stepsFor(room, since, viewerSeat),
      };
    }
  const viewer = roomViewer(room, seatId);
  // Dec 9, 2026: no seat, or a seat id not in this room, sees no private cards
  // (hand, lay-off cards, own stock draws). The old fallback was seat 0, so
  // anyone with the room code could read the first player's hand.
  // Watch-only spectators reuse the same rule: they never receive a hidden hand.
  const viewerSeat = viewer && !viewer.spectator ? viewer.seat : -1;
  const hand = viewerSeat >= 0 ? (state.hands[viewerSeat] || []) : [];

  const opponents = players.map((p, i) => ({
    seat: i,
    name: p.name,
    handle: mentionHandleFor(p),
    ...G(isGuestSeat(p)),
    isBot: p.isBot,
    botEmoji: p.bot ? (p.bot.emoji || '') : '',
    botColor: p.bot ? p.bot.color : (/\.Bot$/i.test(p.name || '') ? '#7c4dff' : ''),
    // Dec 9 (Dannel): a signed-in player's level shows under their name.
    // Dec 18 (Dannel): family bots show their level and seat card too (ChinOne never levels).
    level: (p.accountId && !p.isBot) ? accounts.levelOf(p.accountId) : (p.isBot && p.bot && !p.bot.beginner ? (botRecords.get(p.bot.name) || { level: 0 }).level : null),
    accountId: (!p.isBot && p.accountId) ? p.accountId : null,
    goldenCrown: wearsGoldenCrown(p.accountId),
    podiumMedal: podiumMedal(p.accountId),
    botCard: (p.isBot && p.bot && !p.bot.beginner) ? (() => { const rec = botRecords.get(p.bot.name) || { games: 0, wins: 0, xp: 0, level: 0 }; return { name: p.bot.name, emoji: p.bot.emoji, color: p.bot.color, level: rec.level, games: rec.games, wins: rec.wins, xp: rec.xp, bio: p.bot.bio || null }; })() : null,
    out: match.players[i].out,
    spectator: !!p.spectator,
    away: isAway(p),
    dropped: isDropped(p),
    standIn: !!p.standIn,
    total: match.players[i].total,
    handCount: seatHandCount(room, i),
    isYou: p.id === seatId,
    closing: closingSeatOf(room) === i,
    exposed: !!exposedHandFor(room, i),
    // Face-up cards for a currently exposed hand. Hidden hands stay hidden.
    exposedHand: (i !== viewerSeat && exposedHandFor(room, i)) ? exposedHandFor(room, i) : null,
    chips: room.poker ? room.poker.chips[i] : null,
    folded: !!(room.poker && room.poker.folded[i]),
    allIn: !!(room.poker && room.poker.allIn[i]),
  }));

  const modeNow = roomGameMode(room);
  const canCloseNow = state.turn === viewerSeat && state.phase === 'discard' && closeAvailable(hand, match.players[viewerSeat] ? match.players[viewerSeat].total : null, modeNow, pokerRoom.handSizeOf(room));

  // Lay-off view (Slice 2): only show each player their own remaining cards.
  let layoffView = null;
  let layoffYourTurn = false;
  if (room.layoff && room.layoff.phase === 'layoff') {
    const lo = room.layoff;
    const cur = layoffInteractive.currentPlayer(lo);
    layoffYourTurn = cur === viewerSeat;
    layoffView = {
      phase: 'layoff',
      table: lo.table,
      owners: lo.owners || lo.table.map(() => lo.closerIndex),
      locked: lo.locked || lo.table.map(() => false),
      allowLayoffs: lo.allowLayoffs !== false,
      currentSeat: cur,
      isYourTurn: layoffYourTurn,
      yourRemaining: lo.remaining[viewerSeat] || [],
      // Dec 15, 2026: two lay-off rounds; on your last turn the button counts you.
      // Dec 28, 2026: a 2-player hand has one pass, so the first turn is last.
      yourLastTurn: Array.isArray(lo.turns) ? (lo.turns[viewerSeat] || 0) >= layoffInteractive.layoffTurnsFor(lo) - 1 : true,
      order: lo.order,
      ready: lo.ready,
      scores: lo.scores,
      closerIndex: lo.closerIndex,
    };
  } else if (room.layoff && room.layoff.phase === 'done') {
    layoffView = {
      done: true,
      table: room.layoff.table,
      owners: room.layoff.owners || room.layoff.table.map(() => room.layoff.closerIndex),
      scores: room.layoff.scores,
      closerIndex: room.layoff.closerIndex,
    };
  }

  return {
    build: assetVersion(),
    code: room.code,
    mode: room.mode,
    gameMode: modeNow,
    gameModeLabel: gameModes.labels(modeNow),
    handSize: pokerRoom.isPokerRoom(room) ? pokerRoom.handSizeOf(room) : 7,
    shuffledPlay: !!room.shuffledPlay,
    eliminationScore: roomEliminationScore(room),
    ...xpWinView(modeNow, room),
    botDifficulty: room.shuffledPlay ? room.botDifficulty || null : null,
    cardBack: room.shuffledPlay ? room.cardBack || null : null,
    botCount: room.shuffledPlay ? players.filter((p) => p.isBot).length : null,
    humanCount: room.shuffledPlay ? humanSeats(room).length : null,
    winXp: room.shuffledPlay && shuffledPlay.isWinXpTier(room.winXp) ? room.winXp : null,
    abandonXp: room.shuffledPlay ? shuffledPlay.ABANDON_XP : null,
    ...shuffledReshuffleView(room, viewer),
    cardDeck: roomCardDeck(room),
    hispaniaBack: hispaniaBackView(room),
    unlockedDecks: unlockedDecksFor(viewer),
    started: room.started,
    gameOver: match.gameOver,
    tiebreak: !!(match.tiebreak && match.tiebreak.pending),
    pending: room.pending
      ? {
          ...pendingView(room),
          isStarter: !!viewer && viewer.id === room.pending.startedBy,
        }
      : null,
    chinchonWin: !!match.chinchonWinner,
    winner: match.winner !== null ? players[match.winner].name : null,
    winnerSeat: match.winner !== null ? match.winner : null,
    xpGained: viewerXp(match, viewer),
    hostId: null, // never broadcast — isHost below is the only signal clients need
    isHost: !!viewer && viewer.id === room.hostId,
    spectator: !!viewer && !!viewer.spectator,
    potmTiebreak: !!room.potmTiebreak,
    watchingCount: watchingCount(room),
    ...podiumPayload(),
    voiceLink: room.voiceLink || null,
    closingSeat: closingSeatOf(room),
    finalTable: (match.gameOver || state.phase === 'roundEnd') && room.lastTable ? room.lastTable : null,
    roundEnd: state.phase === 'roundEnd',
    roundReveal: (state.phase === 'roundEnd' || match.gameOver) && room.lastRound ? room.lastRound : null,
    canContinueRound: state.phase === 'roundEnd' && !!viewer && roundEndHumans(room).includes(viewer.seat) && !soloPauseActive(room),
    waiting: waitingView(room),
    ...pauseView(room),
    ...turnClockView(room, Date.now(), clockOpts),
    phase: state.phase,
    turnSeat: pokerRoom.bettingNow(room) ? room.poker.toAct : state.turn,
    isYourTurn: !soloPauseActive(room) && (
      (pokerRoom.bettingNow(room) && room.poker.toAct === viewerSeat)
      || (state.turn === viewerSeat && (state.phase === 'draw' || state.phase === 'discard' || state.phase === 'arrange') && pokerRoom.canPlayCards(room))
      || layoffYourTurn
    ),
    poker: pokerRoom.view(room, viewerSeat, pokerExtrasFor(viewer)),
    layoff: layoffView,
    stockCount: state.stock.length,
    lastReshuffle: room.lastReshuffle || 0,
    discardTop: turn.topOfDiscard(state),
    // Read-only: the last few face-up discards (oldest -> newest; the last one
    // is discardTop). Public information — every discard is thrown face up.
    discardHistory: state.discard.slice(-DISCARD_HISTORY_N),
    yourHand: hand,
    lastDrawnId: state.lastDrawn ? state.lastDrawn.id : null,
    yourDeadwood: pokerRoom.isPokerRoom(room) && pokerRoom.handSizeOf(room) === 5
      ? poker.handScore(hand, 5).deadwood
      : scoring.readoutDeadwood(hand),
    canClose: canCloseNow,
    // Which of YOUR 8 cards may be the closing discard. Absent for everyone else.
    closeCards: (state.turn === viewerSeat && state.phase === 'discard')
      ? closeCardsFor(hand, match.players[viewerSeat] ? match.players[viewerSeat].total : null, modeNow, pokerRoom.handSizeOf(room))
      : null,
    // R24: a false close shows that player's hand to everyone until their next
    // discard (Classic) or the end of the round (Minus 10).
    falseClose: state.falseClose
      ? { seat: state.falseClose.seat, name: players[state.falseClose.seat] ? players[state.falseClose.seat].name : '', ...G(guestOfSeat(room, state.falseClose.seat)), hand: state.falseClose.hand, untilRoundEnd: !!state.falseClose.untilRoundEnd }
      : null,
    exposedHands: state.falseClose
      ? [{ seat: state.falseClose.seat, hand: state.falseClose.hand }]
      : [],
    opponents,
    // Dec 9, 2026: what each round added, oldest first (public: totals are).
    roundHistory: (match.history || []).map((h) => ({ round: h.round, closer: h.closer, chinchon: h.chinchon, scores: h.scores, totals: h.totals })),
    scoreboard: match.players.map((p, i) => {
      const pc = players[i];
      const connected = pc.isBot ? true : (Date.now() - (pc.lastSeen || 0) < CONNECTED_MS);
      return {
        id: pc.id, // client uses this to verify it's still in the game (polls)
        name: p.name,
        ...(countryForPlayer(pc) ? { country: countryForPlayer(pc) } : {}),
        ...G(isGuestSeat(pc)),
        total: p.total,
        out: p.out,
        isBot: pc.isBot, // used by the client to hide Kick in bot games
        kickSeatId: (!!viewer && viewer.id === room.hostId && pc.id !== seatId) ? pc.id : null, // host-only: null for non-host viewers or self
        eliminatedRank: match.eliminatedOrder.indexOf(i) + 1, // 1=first out, 0=still in/winner
        away: isAway(pc),
        dropped: isDropped(pc),
        standIn: !!pc.standIn,
        connected,
        spectator: !!pc.spectator,
        chips: room.poker ? room.poker.chips[i] : null,
        folded: !!(room.poker && room.poker.folded[i]),
        allIn: !!(room.poker && room.poker.allIn[i]),
      };
    }),
    chat: roomChatOut(room),
    chatEnabled: roomChatEnabled(room),
    aloneNotice: !!room.aloneNotice,
    sessionToken: viewer && viewer.sessionToken ? viewer.sessionToken : null,
    backNotices: backNoticesFor(room),
    ...steps.stepsFor(room, since, viewerSeat),
  };
}

// Reserved suffix: only our official bots may use a name ending in ".Bot"
// (single word, e.g. "Professor.Bot"). Human/Cuchi players may not register
// such a name — it is reserved for track-keeping and deployment.
// Nov 29, 2026 (Dannel): every bot's name is reserved too, with or without
// the Bot suffix, any case or accents ("grisel", "Grisel Bot", "Grisél").
// A guest's typed name, checked by src/player-names.js. Answers the 400 body
// (with an en/es message) or null when the name is fine.
function guestNameError(name) {
  const c = checkPlayerName(name, { length: false });
  return c.error ? { error: NAME_MSGS[c.error].en, code: c.error, message: NAME_MSGS[c.error] } : null;
}
// A guest's typed name for a new seat, cleaned by the same rules (accents
// folded, spaces collapsed, a leading Guest/Invitado removed). The raw text
// when it does not pass (the caller has already refused those).
// R59 (Dec 13, 2026, Dannel): a player who is not signed in is a guest and is
// shown to others as "Guest <name>" / "Invitado <name>" in each viewer's
// language. The server stores the raw name and sends a guest flag; bots and
// signed-in players (seat/member with an accountId) are never guests.
function isGuestSeat(p) {
  return !!p && !p.isBot && !p.accountId;
}
function guestOfSeat(room, seat) {
  const p = room && room.players ? room.players[seat] : null;
  return isGuestSeat(p);
}
const G = (flag) => (flag ? { guest: true } : {});
function cleanGuestName(name) {
  if (name == null || name === '') return name;
  const c = checkPlayerName(name, { length: false });
  return c.error ? name : c.name;
}
function isReservedName(name) {
  return typeof name === 'string' && (/\.Bot$/i.test(name.trim()) || isBotName(name));
}

//   1. An explicit tunnel URL dropped into .tunnel-url (local dev via cloudflared).
//   2. The actual Host the request arrived on (correct for any deployed host
//      like Railway, which listens on a non-3000 port behind its own domain).
//   3. localhost fallback.
const TUNNEL_URL_FILE = path.join(__dirname, '.tunnel-url');
function publicBase(req) {
  try {
    const u = fs.readFileSync(TUNNEL_URL_FILE, 'utf8').trim();
    if (u) return u;
  } catch { /* no tunnel */ }
  if (req && req.headers && req.headers.host) {
    const proto = (req.socket && req.socket.encrypted) || (req.headers['x-forwarded-proto'] === 'https') ? 'https' : 'http';
    return `${proto}://${req.headers.host}`;
  }
  return `http://localhost:${process.env.PORT || 3000}`;
}

// HTTPS when the socket is TLS, or when Railway (or another proxy) forwarded
// the original request as https. Local http://127.0.0.1 stays HTTP so HSTS
// is never forced onto plain-HTTP tests.
function isHttps(req) {
  return !!(
    (req && req.socket && req.socket.encrypted) ||
    (req && req.headers && req.headers['x-forwarded-proto'] === 'https')
  );
}

// Standard browser security headers on every HTTP response. No CSP: Stripe
// Checkout, Google Ads gtag.js, and game audio must keep working. Microphone
// is left unrestricted so optional voice/call links stay usable.
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), geolocation=(), payment=(self)',
};
function applySecurityHeaders(req, res) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

// ----------------------------------------------------------------- request

const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  // Text types declare UTF-8 so accented Spanish never renders as mojibake.
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', // public/fonts: card rank numerals
  '.m4a': 'audio/mp4', // public/ambience.m4a and public/beats/*.m4a (HTML Audio needs this)
  '.mp3': 'audio/mpeg', // public/sounds/guided/*.mp3
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.json': 'application/json; charset=utf-8', // public/lobby-tips.json
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function sendHtml(req, res, status, html, extraHeaders) {
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-cache',
    ...(extraHeaders || {}),
  };
  const body = Buffer.from(String(html), 'utf8');
  const accept = String((req.headers && req.headers['accept-encoding']) || '');
  if (req.method !== 'HEAD' && body.length > 512) {
    try {
      if (/\bbr\b/.test(accept)) {
        const compressed = zlib.brotliCompressSync(body);
        headers['Content-Encoding'] = 'br';
        headers.Vary = 'Accept-Encoding';
        res.writeHead(status, headers);
        return res.end(compressed);
      }
      if (/\bgzip\b/.test(accept)) {
        const compressed = zlib.gzipSync(body);
        headers['Content-Encoding'] = 'gzip';
        headers.Vary = 'Accept-Encoding';
        res.writeHead(status, headers);
        return res.end(compressed);
      }
    } catch (_) { /* fall through to uncompressed HTML */ }
  }
  res.writeHead(status, headers);
  return res.end(req.method === 'HEAD' ? undefined : body);
}

function sendJson(res, code, obj, extraHeaders) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', ...(extraHeaders || {}) });
  res.end(body);
}

// iOS Safari's <audio> probes media with Range: bytes=0-1 and silently refuses
// to play when the server answers 200 with the whole file. Honour a single
// bytes range with 206 Partial Content; ignore a Range we cannot parse.
function parseBytesRange(header, size) {
  if (!header || typeof header !== 'string') return null;
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start;
  let end;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (!Number.isInteger(suffix) || suffix <= 0) return { unsatisfiable: true };
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Number(m[2]);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0) return null;
    if (start >= size) return { unsatisfiable: true };
    if (end < start) return null;
    if (end >= size) end = size - 1;
  }
  if (size === 0) return { unsatisfiable: true };
  return { start, end };
}

function sendPublicFile(req, res, filePath, data) {
  const type = MIME[path.extname(filePath)] || 'text/plain; charset=utf-8';
  const base = {
    'Content-Type': type,
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    'Accept-Ranges': 'bytes',
  };
  const parsed = parseBytesRange(req.headers && req.headers.range, data.length);
  if (parsed && parsed.unsatisfiable) {
    res.writeHead(416, { ...base, 'Content-Range': `bytes */${data.length}`, 'Content-Length': 0 });
    return res.end();
  }
  if (parsed) {
    const slice = data.subarray(parsed.start, parsed.end + 1);
    res.writeHead(206, {
      ...base,
      'Content-Length': slice.length,
      'Content-Range': `bytes ${parsed.start}-${parsed.end}/${data.length}`,
    });
    return res.end(slice);
  }
  res.writeHead(200, { ...base, 'Content-Length': data.length });
  res.end(data);
}

// Read a POST body as a JSON object. Anything that is not a JSON object
// (bad JSON, or valid JSON such as null, an array, a number or a string) reads
// as {}, so every handler can rely on body.x without a null check; each one
// already answers 400/404 for missing fields. A body over 1 MB is refused with
// 413 (via the catch in createServer) instead of hanging the request.
const MAX_BODY_CHARS = 1e6;
function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    let tooBig = false;
    req.on('data', (c) => {
      if (tooBig) return;
      n += c.length;
      if (n > maxBytes) {
        tooBig = true;
        reject(Object.assign(new Error('request body too large'), { status: 413 }));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => { if (!tooBig) resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let tooBig = false;
    req.on('data', (c) => {
      if (tooBig) return;
      data += c;
      if (data.length > MAX_BODY_CHARS) {
        tooBig = true;
        data = '';
        reject(Object.assign(new Error('request body too large'), { status: 413 }));
      }
    });
    req.on('end', () => {
      if (tooBig) return;
      let body = {};
      try { body = data ? JSON.parse(data) : {}; } catch { body = {}; }
      resolve(body && typeof body === 'object' && !Array.isArray(body) ? body : {});
    });
    req.on('error', (e) => reject(e));
  });
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function sessionCookie(req, token, maxAgeSec) {
  const https = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  return `${SESSION_COOKIE}=${token ? encodeURIComponent(token) : ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${https ? '; Secure' : ''}`;
}
function sessionTokenOf(req) {
  return parseCookies(req)[SESSION_COOKIE] || null;
}
// The signed-in account for this request, or null (a guest).
function requestAccount(req) {
  return accounts.accountForToken(sessionTokenOf(req));
}
// A guest may not use a name that belongs to an account (any case, accents
// ignored), so a registered name always means that one person.
function guestNameTaken(req, name) {
  return !!name && !requestAccount(req) && accounts.isRegisteredName(name);
}
const NAME_REGISTERED_MSG = { en: 'That name belongs to a signed-in player. Pick another, or sign in.', es: 'Ese nombre es de un jugador con cuenta. Elige otro o inicia sesion.' };

// Dec 13, 2026: a suspended email is told so, in both languages, with the end
// date when it is temporary. The reason is never sent.
function sendSuspended(res, suspension) {
  const message = suspensionsMod.playerMessage(suspension);
  return sendJson(res, 403, { error: 'suspended', until: message.until, message });
}

function readFormBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let tooBig = false;
    req.on('data', (c) => {
      if (tooBig) return;
      data += c;
      if (data.length > MAX_BODY_CHARS) {
        tooBig = true;
        data = '';
        reject(Object.assign(new Error('request body too large'), { status: 413 }));
      }
    });
    req.on('end', () => {
      if (tooBig) return;
      resolve(new URLSearchParams(data));
    });
    req.on('error', reject);
  });
}

function redirect302(res, location, cookies) {
  const headers = { Location: location, 'Cache-Control': 'no-store' };
  if (cookies && cookies.length) headers['Set-Cookie'] = cookies;
  res.writeHead(302, headers);
  res.end();
}

function handleAuth(req, res, p, method) {
  const ip = visitorsMod.clientIp(req) || '';
  if (method === 'GET' && p === '/api/auth/providers') {
    return sendJson(res, 200, { providers: oauthMod.configuredProviders() });
  }
  const oauthStartMatch = method === 'GET' && p.match(/^\/api\/auth\/oauth\/(google|apple|facebook)$/);
  if (oauthStartMatch) {
    const provider = oauthStartMatch[1];
    if (!oauthMod.providerConfig(provider)) {
      return redirect302(res, '/?auth_error=not_configured');
    }
    const state = oauthMod.makeState();
    const baseUrl = oauthMod.baseUrlFromReq(req);
    const authorizeUrl = oauthMod.buildAuthorizeUrl(provider, { state, baseUrl });
    return redirect302(res, authorizeUrl, [oauthMod.stateCookieHeader(req, provider, state, oauthMod.STATE_TTL_SEC)]);
  }
  const oauthCbMatch = (method === 'GET' || method === 'POST') && p.match(/^\/api\/auth\/oauth\/(google|apple|facebook)\/callback$/);
  if (oauthCbMatch) {
    const provider = oauthCbMatch[1];
    const clearState = oauthMod.stateCookieHeader(req, provider, '', 0);
    const paramsPromise = method === 'POST'
      ? readFormBody(req)
      : Promise.resolve(new URL(req.url, 'http://localhost').searchParams);
    return paramsPromise.then(async (params) => {
      const errParam = params.get('error');
      if (errParam) return redirect302(res, '/?auth_error=cancelled', [clearState]);
      const code = params.get('code') || '';
      const state = params.get('state') || '';
      const savedState = parseCookies(req)[oauthMod.STATE_COOKIE] || '';
      if (!code || !oauthMod.safeEqual(state, savedState)) {
        return redirect302(res, '/?auth_error=state', [clearState]);
      }
      const baseUrl = oauthMod.baseUrlFromReq(req);
      const exchanged = await oauthMod.exchangeCodeForEmail(provider, { code, baseUrl }).catch(() => ({ error: 'exchange-failed' }));
      if (!exchanged || !exchanged.ok) {
        const codeKey = (exchanged && exchanged.error === 'no-verified-email') ? 'no_email' : 'oauth_failed';
        return redirect302(res, `/?auth_error=${codeKey}`, [clearState]);
      }
      const r = accounts.signInWithVerifiedEmail(exchanged.email);
      if (r.error === 'suspended') return redirect302(res, '/?auth_error=suspended', [clearState]);
      if (!r.ok) return redirect302(res, '/?auth_error=oauth_failed', [clearState]);
      const maxAge = r.needsName ? 1800 : Math.floor(accountsMod.SESSION_TTL_MS / 1000);
      return redirect302(res, '/?auth=oauth', [clearState, sessionCookie(req, r.token, maxAge)]);
    }).catch(() => redirect302(res, '/?auth_error=oauth_failed', [clearState]));
  }
  if (method === 'GET' && p === '/api/auth/me') {
    const s = accounts.sessionOf(sessionTokenOf(req));
    if (s && s.accountId) {
      const a = accounts.get(s.accountId);
      // Birth year is private: only the signed-in owner sees it, and only here.
      const row = coinsEnabled() && coins ? coins.passFor(a.id) : null;
      const st = passRules.passState(row);
      const passActive = !!(st.active || accounts.hasFullAccess(a.id));
      const change = accounts.usernameChangeState(a.id, passActive);
      // Birth year and username-change timing are private: only the signed-in owner sees them, and only here.
      const account = {
        ...accounts.publicAccount(a), emailFull: a.email, birthYear: accounts.birthYearOf(a),
        usernameChangedAt: change.usernameChangedAt,
        canChangeUsername: change.canChangeUsername,
        nextUsernameChangeAt: change.nextUsernameChangeAt,
        pinSet: accounts.pinIsSet(a.id),
      };
      return sendJson(res, 200, {
        signedIn: true, account: { ...account, goldenCrown: wearsGoldenCrown(a.id), podiumMedal: podiumMedal(a.id) }, ...podiumPayload(), unlockedDecks: unlockedDecksFor({ accountId: a.id }),
        coins: coinsEnabled() ? coins.balance(a.id) : null,
        poker: accounts.pokerStatus(a.id),
        pokerLeaderboard: pokerStore.top(),
        membership: { active: st.active, status: st.status, renewsAt: st.renewsAt, endsAt: st.endsAt },
      });
    }
    return sendJson(res, 200, { signedIn: false, needsName: !!(s && s.email) });
  }
  if (method === 'POST' && p === '/api/auth/signup-check') {
    return readBody(req).then((body) => {
      const raw = body.input != null ? body.input : body.email;
      const r = accounts.signupPrecheck(raw);
      if (!r.ok) {
        const status = (r.error === 'email-exists' || r.error === 'user-exists') ? 409 : 400;
        return sendJson(res, status, { ok: false, error: r.error });
      }
      return sendJson(res, 200, r);
    });
  }
  if (method === 'POST' && p === '/api/auth/signin-start') {
    return readBody(req).then(async (body) => {
      const m = accounts.signinMethod(body.email);
      if (m.error === 'suspended') return sendSuspended(res, m.suspension);
      if (m.error) return sendJson(res, 400, { error: m.error });
      if (m.hasPin) {
        return sendJson(res, 200, { ok: true, method: 'pin', maskedEmail: m.viaHandle ? m.maskedEmail : undefined });
      }
      const r = accounts.requestCode(body.email, ip);
      if (r.error === 'suspended') return sendSuspended(res, r.suspension);
      if (r.error === 'bad-email' || r.error === 'unknown-handle') return sendJson(res, 400, { error: r.error });
      if (r.error) return sendJson(res, 429, { error: r.error, retryAfterMs: r.retryAfterMs || 0 });
      const sent = await mailer.send({ to: r.email, code: r.code, locale: body.locale === 'es' ? 'es' : 'en' }).catch((e) => ({ ok: false, error: e && e.message }));
      if (!sent || !sent.ok) return sendJson(res, 502, { error: 'mail-failed' });
      return sendJson(res, 200, { ok: true, method: 'code', expiresInMs: r.expiresInMs, maskedEmail: r.viaHandle ? r.maskedEmail : undefined });
    });
  }
  if (method === 'POST' && p === '/api/auth/request') {
    return readBody(req).then(async (body) => {
      const r = accounts.requestCode(body.email, ip);
      if (r.error === 'suspended') return sendSuspended(res, r.suspension);
      if (r.error === 'bad-email' || r.error === 'unknown-handle') return sendJson(res, 400, { error: r.error });
      if (r.error) return sendJson(res, 429, { error: r.error, retryAfterMs: r.retryAfterMs || 0 });
      const sent = await mailer.send({ to: r.email, code: r.code, locale: body.locale === 'es' ? 'es' : 'en' }).catch((e) => ({ ok: false, error: e && e.message }));
      if (!sent || !sent.ok) return sendJson(res, 502, { error: 'mail-failed' });
      return sendJson(res, 200, { ok: true, expiresInMs: r.expiresInMs, maskedEmail: r.viaHandle ? r.maskedEmail : undefined });
    });
  }
  if (method === 'POST' && p === '/api/auth/verify') {
    return readBody(req).then((body) => {
      const r = accounts.verifyCode(body.email, body.code, ip);
      if (r.error === 'suspended') return sendSuspended(res, r.suspension);
      if (r.error) return sendJson(res, r.error === 'rate-limited' ? 429 : 400, { error: r.error, triesLeft: r.triesLeft });
      const maxAge = Math.floor(accountsMod.SESSION_TTL_MS / 1000);
      return sendJson(res, 200, { ok: true, needsName: !!r.needsName, account: r.account || null }, { 'Set-Cookie': sessionCookie(req, r.token, maxAge) });
    });
  }
  if (method === 'POST' && p === '/api/auth/name-check') {
    return readBody(req).then((body) => {
      const r = accounts.nameAvailable(body.name);
      return sendJson(res, 200, r.ok ? { ok: true, name: r.name, handle: r.handle } : { ok: false, error: r.error });
    });
  }
  if (method === 'POST' && p === '/api/auth/handle-check') {
    return readBody(req).then((body) => {
      const me = requestAccount(req);
      const r = accounts.handleAvailable(body.handle, me && me.id);
      return sendJson(res, 200, r.ok ? { ok: true, handle: r.handle } : { ok: false, error: r.error });
    });
  }
  if (method === 'POST' && p === '/api/auth/handle') {
    return readBody(req).then((body) => {
      const me = requestAccount(req);
      if (!me) return sendJson(res, 401, { error: 'not-signed-in' });
      const passActive = passActiveOf(me.id) || accounts.hasFullAccess(me.id) || accounts.isAdminAccount(me.id);
      const r = accounts.setHandle(me.id, body.handle != null ? body.handle : body.name, { passActive });
      if (r.error) {
        const status = r.status || 400;
        return sendJson(res, status, {
          error: r.error,
          nextUsernameChangeAt: r.nextUsernameChangeAt || null,
          message: r.error === 'username-pass-required'
            ? { en: 'Premier Pass is required to change your username.', es: 'Necesitas el Pase Premier para cambiar tu nombre de usuario.' }
            : undefined,
        });
      }
      renameAccountPresence(me.id, r.name);
      lobby.rev++;
      return sendJson(res, 200, {
        ok: true, name: r.name, handle: r.handle,
        usernameChangedAt: r.usernameChangedAt, canChangeUsername: r.canChangeUsername, nextUsernameChangeAt: r.nextUsernameChangeAt,
        account: accounts.publicAccount(accounts.get(me.id)),
      });
    });
  }
  if (method === 'POST' && p === '/api/auth/country') {
    return readBody(req).then((body) => {
      const me = requestAccount(req);
      if (!me) return sendJson(res, 401, { error: 'not-signed-in' });
      const r = accounts.setCountry(me.id, body.country);
      if (r.error) return sendJson(res, 400, { error: r.error });
      return sendJson(res, 200, { ok: true, country: r.country, account: accounts.publicAccount(me) });
    });
  }
  if (method === 'POST' && p === '/api/auth/name') {
    return readBody(req).then((body) => {
      const r = accounts.claimName(sessionTokenOf(req), body.name, body.confirm === true, {
        dateOfBirth: body.dateOfBirth != null ? body.dateOfBirth : body.dob,
        handle: body.handle,
        country: body.country,
      });
      if (r.error) return sendJson(res, r.error === 'not-signed-in' ? 401 : 400, { error: r.error });
      // R60 (Dec 13, 2026): a newly created account gets 200 welcome coins,
      // once. Only here, at account creation, and only while coins are on;
      // existing accounts are never backfilled. A failure never blocks sign-up.
      let welcomeCoins = 0;
      if (coinsEnabled()) {
        try {
          const full = accounts.get(r.account.id);
          const g = coins.grantSignupBonus(r.account.id, full && full.email);
          welcomeCoins = g.granted || 0;
        } catch (e) {
          console.error('[coins] welcome coins not granted:', e && e.message);
        }
      }
      // Optional promo at sign-up. A bad code never blocks the new account.
      let promo = null;
      const promoRaw = body.promo != null ? body.promo : body.promoCode;
      if (promoRaw != null && String(promoRaw).trim()) {
        promo = redeemPromoForAccount(accounts.get(r.account.id), promoRaw, requestIp(req));
      }
      return sendJson(res, 200, {
        ok: true, account: r.account, unlockedDecks: unlockedDecksFor({ accountId: r.account.id }),
        welcomeCoins, coins: coinsEnabled() ? coins.balance(r.account.id) : null,
        ...(promo ? { promo } : {}),
      });
    });
  }
  if (method === 'POST' && p === '/api/auth/signout') {
    return readBody(req).then(() => {
      accounts.signOut(sessionTokenOf(req));
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
    });
  }
  if (method === 'POST' && p === '/api/auth/pin') {
    return readBody(req).then((body) => {
      const me = requestAccount(req);
      if (!me) return sendJson(res, 401, { error: 'not-signed-in' });
      const r = accounts.setPin(me.id, body.pin, body.confirm, body.currentPin);
      if (r.error) return sendJson(res, pinErrorStatus(r.error), pinErrorBody(r));
      return sendJson(res, 200, { ok: true, pinSet: true });
    });
  }
  if (method === 'POST' && p === '/api/auth/pin/remove') {
    return readBody(req).then((body) => {
      const me = requestAccount(req);
      if (!me) return sendJson(res, 401, { error: 'not-signed-in' });
      const r = accounts.removePin(me.id, body.pin != null ? body.pin : body.currentPin);
      if (r.error) return sendJson(res, pinErrorStatus(r.error), pinErrorBody(r));
      return sendJson(res, 200, { ok: true, pinSet: false });
    });
  }
  if (method === 'POST' && p === '/api/auth/pin-signin') {
    return readBody(req).then((body) => {
      const r = accounts.signInWithPin(body.email, body.pin, ip);
      if (r.error === 'suspended') return sendSuspended(res, r.suspension);
      if (r.error) return sendJson(res, pinErrorStatus(r.error), pinErrorBody(r));
      const maxAge = Math.floor(accountsMod.SESSION_TTL_MS / 1000);
      return sendJson(res, 200, { ok: true, needsName: false, account: r.account }, { 'Set-Cookie': sessionCookie(req, r.token, maxAge) });
    });
  }
  if (method === 'POST' && p === '/api/auth/recover') {
    return readBody(req).then(async (body) => {
      const r = accounts.startEmailRecovery(body.oldEmail || body.email, body.pin, body.newEmail, ip);
      if (r.error === 'suspended') return sendSuspended(res, r.suspension);
      if (r.error) return sendJson(res, pinErrorStatus(r.error), pinErrorBody(r));
      const sent = await mailer.send({ to: r.email, code: r.code, locale: body.locale === 'es' ? 'es' : 'en', kind: 'recovery' }).catch((e) => ({ ok: false, error: e && e.message }));
      if (!sent || !sent.ok) return sendJson(res, 502, { error: 'mail-failed' });
      return sendJson(res, 200, { ok: true, expiresInMs: r.expiresInMs });
    });
  }
  if (method === 'POST' && p === '/api/auth/recover/verify') {
    return readBody(req).then(async (body) => {
      const r = accounts.verifyEmailRecovery(body.newEmail || body.email, body.code, ip);
      if (r.error === 'suspended') return sendSuspended(res, r.suspension);
      if (r.error) return sendJson(res, r.error === 'rate-limited' ? 429 : 400, { error: r.error, triesLeft: r.triesLeft });
      // Heads-up to the old inbox is best-effort: a missing mail provider in
      // dev/test, or a send failure, never blocks the recovered sign-in.
      await mailer.send({ to: r.oldEmail, locale: body.locale === 'es' ? 'es' : 'en', kind: 'email-changed' }).catch((e) => {
        console.error('[mail] recovery notice not sent:', e && e.message);
      });
      const maxAge = Math.floor(accountsMod.SESSION_TTL_MS / 1000);
      return sendJson(res, 200, { ok: true, needsName: false, account: r.account }, { 'Set-Cookie': sessionCookie(req, r.token, maxAge) });
    });
  }
  return null;
}

function pinErrorStatus(error) {
  if (error === 'not-signed-in') return 401;
  if (error === 'rate-limited' || error === 'pin-cooldown') return 429;
  if (error === 'pin-locked') return 423;
  return 400;
}
function pinErrorBody(r) {
  return { error: r.error, retryAfterMs: r.retryAfterMs || 0 };
}

const coinRoutes = require('./src/coin-routes').createCoinRoutes({
  getCoins: () => coins, accounts, requestAccount, readBody, sendJson,
  lookupCoinPromo: (raw) => promoCodes.lookupForRedeem(raw),
  redeemCoinPromo: (account, raw) => redeemCoinPromoForAccount(account, raw),
});
const suspensionRoutes = require('./src/suspension-routes').createSuspensionRoutes({
  suspensions, accounts, adminAuth: require('./src/admin-auth').createAdminAuth(), readBody, sendJson,
  enforce: (account) => enforceSuspension(account),
});
// ------------------------------------------------------------ guided tutorial
// Dec 13, 2026 (Dannel): the Rules screen's tutorial button opens three short
// scripted lessons (src/guided-tutorial.js). Each is solo and private: it is
// not a room, never shows in the lobby or the activity counts, is not saved
// to the state file, and awards no XP or coins. A session lives in memory for
// GUIDED_TTL_MS after its last move; a restart simply starts the lesson again.
const GUIDED_TTL_MS = 30 * 60 * 1000;
const GUIDED_MAX = 500;
const guidedSessions = new Map(); // id -> { st, at }
function guidedSweep(now = Date.now()) {
  for (const [id, s] of guidedSessions) if (now - s.at > GUIDED_TTL_MS) guidedSessions.delete(id);
  while (guidedSessions.size >= GUIDED_MAX) guidedSessions.delete(guidedSessions.keys().next().value);
}
function guidedId() {
  let id = '';
  do { id = 'g' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4); } while (guidedSessions.has(id));
  return id;
}
function handleGuided(req, res, p) {
  if (p === '/api/guided/new') {
    return readBody(req).then((body) => {
      guidedSweep();
      const id = guidedId();
      const st = guided.createLesson(body.lesson);
      guidedSessions.set(id, { st, at: Date.now() });
      return sendJson(res, 200, { id, ok: true, view: guided.view(st) });
    });
  }
  if (p === '/api/guided/act') {
    return readBody(req).then((body) => {
      const s = guidedSessions.get(String(body.id || ''));
      if (!s) return sendJson(res, 404, { error: 'no such tutorial', gone: true });
      s.at = Date.now();
      const out = guided.act(s.st, body.action);
      if (s.st.phase === 'finished') guidedSessions.delete(String(body.id));
      return sendJson(res, 200, { ...out, view: guided.view(s.st) });
    });
  }
  return null;
}

// Remove a seat from a room (used by both self-leave and host-kick). The
// room, its code, and chat history stay alive for the others. If the removed
// seat was the host, the next player is promoted. Returns the new count.
function removePlayer(room, seatId) {
  const idx = room.players.findIndex((pl) => pl.id === seatId);
  if (idx < 0) return { error: 'not in this room' };
  const leaving = room.players[idx];
  room.players.splice(idx, 1);
  if (room.match) {
    const totalsByName = Object.fromEntries(room.match.players.map((m) => [m.name, m]));
    room.match.players = room.players.map((p) => totalsByName[p.name] || { name: p.name, total: 0, out: false });
    room.match.eliminatedOrder = [];
    room.match.winner = null;
    room.match.chinchonWinner = false;
    room.match.gameOver = room.players.length < 2; // can't continue a 1-player room
  }
  if (room.hostId === leaving.id) room.hostId = room.players[0] ? room.players[0].id : null;
  return { ok: true, remaining: room.players.length };
}

// ----------------------------------------------------------- suspensions
// Dec 13, 2026 (Dannel): no harassment; an account may be suspended for
// misconduct, bots/cheating, or abusing others. enforceSuspension() runs the
// moment an admin suspends an account that exists:
//   - every session of the account is ended (and sign-in is refused, see
//     src/accounts.js, until the suspension ends);
//   - its lobby entries and "Up for a game" seats go;
//   - a seat in a room that has not started is removed (the normal leave
//     path); in a game under way the seat is treated as a player who dropped:
//     the stand-in bot plays its turns and normal scoring decides it, the seat
//     can never be reclaimed, and it earns no XP; in a finished game the seat
//     just stays and is locked out of rematches.
// Coins, owned items and the account's locked name are untouched.
const SUSPENDED_GONE_MSG = { en: 'You were removed from this game.', es: 'Te sacaron de esta partida.' };
const SUSPENDED_LOBBY_TTL_MS = 10 * 60 * 1000;
function suspensionMessageFor(accountId) {
  const s = accountId ? accounts.suspensionForAccount(accountId) : null;
  return s ? suspensionsMod.playerMessage(s) : null;
}
function enforceSuspension(account) {
  const out = { sessions: 0, lobby: 0, seatsRemoved: 0, seatsStandIn: 0, seatsLocked: 0, roomsClosed: 0 };
  if (!account) return out;
  const accountId = account.id;
  const message = suspensionMessageFor(accountId) || SUSPENDED_GONE_MSG;
  out.sessions = accounts.endSessionsFor(accountId);
  const tokens = new Set();
  for (const [t, m] of [...lobby.members]) {
    if (m.accountId !== accountId) continue;
    tokens.add(t);
    lobby.members.delete(t);
    lobby.placed.delete(t);
    lobbyTable.boardLeave(lobby.board, t);
    lobby.suspended.set(t, { at: Date.now(), message });
    out.lobby++;
  }
  if (out.lobby) lobby.rev++;
  for (const [code, room] of [...rooms.entries()]) {
    const seats = room.players.filter((p) => !p.isBot && (p.accountId === accountId || (p.lobbyToken && tokens.has(p.lobbyToken))));
    for (const seat of seats) {
      if (!room.started) {
        // Not dealt yet: the ordinary leave (host passes on, counts update).
        const humansBefore = room.players.filter((pl) => !pl.isBot).length;
        removePlayer(room, seat.id);
        out.seatsRemoved++;
        const humansAfter = room.players.filter((pl) => !pl.isBot).length;
        if (humansBefore === 2 && humansAfter === 1) room.aloneNotice = true;
      } else if (room.match && !room.match.gameOver) {
        // A game under way: same as a dropped player, for good.
        seat.suspended = true;
        seat.suspension = message;
        seat.connected = false;
        seat.lastSeen = 0;
        const idx = room.players.indexOf(seat);
        if (!seat.standIn) startStandIn(room, idx);
        out.seatsStandIn++;
      } else {
        seat.suspended = true;
        seat.suspension = message;
        seat.connected = false;
        seat.lastSeen = 0;
        out.seatsLocked++;
      }
    }
    if (!seats.length) continue;
    // No human left who can play: nothing to wait for, close the room.
    if (!room.players.some((p) => !p.isBot && !p.suspended)) {
      rooms.delete(code);
      out.roomsClosed++;
      continue;
    }
    if (room.started && room.state) evaluateWaiting(room);
  }
  return out;
}
// A seat that was suspended: 403 with the player's message, else null.
function suspendedSeatReply(room, seatId) {
  const p = seatId && room && room.players.find((x) => x.id === seatId);
  if (!p || !p.suspended) return null;
  const live = suspensionMessageFor(p.accountId);
  return { status: 403, body: { error: 'account-suspended', suspended: true, message: live || p.suspension || SUSPENDED_GONE_MSG } };
}

function crownPrizeKey(month, accountId) {
  return `golden-crown:${month}:${accountId}`;
}
function payGoldenCrownPrizes() {
  const crowns = playerOfMonth._data().crowns || {};
  for (const [month, rec] of Object.entries(crowns)) {
    if (!rec || rec.status !== 'crowned' || !rec.accountId) continue;
    if (String(month) < potmConfig.CONFIG.firstMonth) continue;
    if (potmConfig.isExcludedAccountId(rec.accountId)) continue;
    if (!accounts.get(rec.accountId)) continue;
    const key = crownPrizeKey(month, rec.accountId);
    if (rec.prizeKey === key) continue;
    accounts.addXp(rec.accountId, potmConfig.CONFIG.crownPrizeXp, key);
    rec.prizeKey = key;
    rec.prizeXp = potmConfig.CONFIG.crownPrizeXp;
    playerOfMonth.persist();
  }
}
function potmBoardView(req) {
  playerOfMonth.board({ lookup: potmLookup, realXpOf: potmRealXp });
  payGoldenCrownPrizes();
  const board = playerOfMonth.board({
    lookup: potmLookup,
    photoUrl: (id) => playerPhotos.urlFor(id),
    realXpOf: potmRealXp,
  });
  if (board.crowned) board.crowned.prizeXp = potmConfig.CONFIG.crownPrizeXp;
  if (board.tiebreak && board.tiebreak.status === 'pending' && board.tiebreak.agreedAt) {
    const room = ensureTiebreakRoom(board);
    if (room) {
      board.tiebreak.roomCode = room.code;
      board.tiebreak.watchingCount = watchingCount(room);
    }
  } else if (board.tiebreak) {
    board.tiebreak.watchingCount = 0;
  }
  const me = requestAccount(req);
  board.you = me ? {
    accountId: me.id,
    signedIn: true,
    admin: accounts.isAdminAccount(me.id),
    hasPhoto: playerPhotos.has(me.id),
    photoUrl: playerPhotos.urlFor(me.id),
    canUpload: true,
  } : { signedIn: false, canUpload: false };
  return board;
}

function ensureTiebreakRoom(board) {
  const tb = board && board.tiebreak;
  if (!tb || tb.status !== 'pending') return null;
  if (tb.roomCode && rooms.get(tb.roomCode) && !rooms.get(tb.roomCode).gone) return rooms.get(tb.roomCode);
  const tied = tb.players || [];
  if (tied.length < 2 || tied.length > 7) return null;
  const roll = shuffledPlay.rollShuffledPlay();
  const room = createRoom({
    mode: 'multi', name: 'Tiebreak', deck: roll.deck, maxPlayers: tied.length, gameMode: roll.gameMode,
  });
  room.players = [];
  room.hostId = null;
  room.shuffledPlay = true;
  room.potmTiebreak = true;
  room.potmMonth = tb.month;
  room.potmTiedIds = tied.map((p) => p.accountId);
  room.potmHostAccountId = tb.hostAccountId;
  room.shuffledBots = 0;
  room.eliminationScore = roll.targetScore;
  room.botDifficulty = roll.botDifficulty;
  room.winXp = roll.winXp;
  room.cardBack = roll.back;
  room.cardDeck = cardDeckOf(roll.deck);
  room.maxPlayers = tied.length;
  room.watchers = [];
  room.openHosted = false;
  room.visibility = 'public';
  if (room.pending) { room.pending.hold = true; room.pending.until = Date.now() + 365 * 24 * 60 * 60 * 1000; }
  ensureHispaniaBack(room);
  playerOfMonth.noteTiebreakRoom(tb.month, room.code);
  lobby.rev++;
  return room;
}

function handlePlayerOfMonthApi(req, res, url, method, p) {
  if (method === 'GET' && p === '/api/player-of-month') {
    return sendJson(res, 200, potmBoardView(req));
  }
  if (method === 'POST' && p === '/api/player-of-month/sit') {
    return readBody(req).then((body) => {
      const me = requestAccount(req);
      if (!me) return sendJson(res, 401, { error: 'sign in to sit the Tiebreak' });
      const board = potmBoardView(req);
      const room = board.tiebreak && ensureTiebreakRoom(board);
      if (!room) return sendJson(res, 404, { error: 'no Tiebreak pending' });
      if (!board.tiebreak.agreedAt) return sendJson(res, 409, { error: 'agree a Tiebreak time first' });
      if (!(room.potmTiedIds || []).includes(me.id)) return sendJson(res, 403, { error: 'only tied players can sit' });
      playerOfMonth.noteTiebreakPresence(board.tiebreak.month, me.id);
      const existing = room.players.find((pl) => pl.accountId === me.id);
      if (existing) return sendJson(res, 200, { ok: true, code: room.code, seatId: existing.id, token: existing.sessionToken });
      if (room.players.length >= (room.maxPlayers || 7)) return sendJson(res, 400, { error: 'room full' });
      const seat = {
        id: newSeatId(), name: me.name, seat: room.players.length, isBot: false, connected: true,
        lastSeen: Date.now(), lastActive: Date.now(), lobbyToken: body.lobbyToken || null,
        sessionToken: newSessionToken(), accountId: me.id,
      };
      room.players.push(seat);
      if (me.id === room.potmHostAccountId || !room.hostId) room.hostId = seat.id;
      if (me.id === room.potmHostAccountId) room.hostId = seat.id;
      lobbyRoom.noteJoin(room, seat);
      lobby.rev++;
      return sendJson(res, 200, { ok: true, code: room.code, seatId: seat.id, token: seat.sessionToken });
    });
  }
  if (method === 'POST' && p === '/api/player-of-month/timezone') {
    return readBody(req).then((body) => {
      const me = requestAccount(req);
      if (!me) return sendJson(res, 401, { error: 'sign in to save a time zone' });
      const saved = playerOfMonth.noteTimeZone(me.id, body && body.timeZone);
      return sendJson(res, 200, { ok: true, timeZone: saved && saved.timeZone });
    });
  }
  if (method === 'POST' && p === '/api/player-of-month/pick') {
    return readBody(req).then((body) => {
      const me = requestAccount(req);
      if (!me) return sendJson(res, 401, { error: 'sign in to pick a Tiebreak time' });
      const board = potmBoardView(req);
      if (!board.tiebreak || board.tiebreak.status !== 'pending') return sendJson(res, 404, { error: 'no Tiebreak pending' });
      if (!(board.tiebreak.players || []).some((p) => p.accountId === me.id)) {
        return sendJson(res, 403, { error: 'only tied players can pick a time' });
      }
      const picked = playerOfMonth.pickTiebreakSlots(board.tiebreak.month, me.id, body && body.slots);
      if (picked && picked.pickError) return sendJson(res, 400, { error: 'choose exactly 2 times' });
      return sendJson(res, 200, potmBoardView(req));
    });
  }
  if (method === 'POST' && p === '/api/player-of-month/watch') {
    return readBody(req).then((body) => {
      const board = potmBoardView(req);
      const room = board.tiebreak && ensureTiebreakRoom(board);
      if (!room) return sendJson(res, 404, { error: 'no Tiebreak pending' });
      if (!room.watchers) room.watchers = [];
      const me = requestAccount(req);
      const watcher = {
        id: newSeatId(),
        name: (me && me.name) || String(body.name || 'Watcher').slice(0, 20),
        spectator: true,
        lastSeen: Date.now(),
        accountId: me ? me.id : null,
      };
      room.watchers.push(watcher);
      return sendJson(res, 200, { ok: true, code: room.code, seatId: watcher.id, spectator: true });
    });
  }
  if (method === 'GET' && p.startsWith('/api/player-photo/')) {
    const id = decodeURIComponent(p.slice('/api/player-photo/'.length));
    const buf = playerPhotos.read(id);
    if (!buf) return sendJson(res, 404, { error: 'no photo' });
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline; filename="photo.jpg"',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    return res.end(buf);
  }
  if (method === 'POST' && p === '/api/player-photo') {
    const me = requestAccount(req);
    if (!me) return sendJson(res, 401, { error: 'sign in to upload a photo' });
    return readRawBody(req, potmConfig.CONFIG.photo.maxBytes).then((buf) => {
      const limited = playerPhotos.rateLimit(me.id);
      if (limited.error) return sendJson(res, 429, { error: 'too many uploads' });
      const saved = playerPhotos.save(me.id, buf);
      if (saved.error === 'too-large') return sendJson(res, 413, { error: 'photo too large' });
      if (saved.error) return sendJson(res, 400, { error: saved.error });
      return sendJson(res, 200, saved);
    });
  }
  if ((method === 'DELETE' && p === '/api/player-photo') || (method === 'POST' && p === '/api/player-photo/remove')) {
    const me = requestAccount(req);
    if (!me) return sendJson(res, 401, { error: 'sign in to remove a photo' });
    const run = (targetId) => {
      if (!playerPhotos.canRemove(me.id, targetId)) return sendJson(res, 403, { error: 'cannot remove that photo' });
      return sendJson(res, 200, playerPhotos.remove(targetId));
    };
    if (method === 'DELETE') return run(me.id);
    return readBody(req).then((body) => run(String(body.accountId || me.id)));
  }
  return sendJson(res, 404, { error: 'not found' });
}

function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  const suspensionHandled = suspensionRoutes.handle(req, res, url);
  if (suspensionHandled !== null) return suspensionHandled;
  const coinHandled = coinRoutes.handle(req, res, url);
  if (coinHandled !== null) return coinHandled;
  if (method === 'POST' && p.startsWith('/api/guided/')) {
    const handled = handleGuided(req, res, p);
    if (handled !== null) return handled;
  }
  if (p.startsWith('/api/auth/')) {
    const handled = handleAuth(req, res, p, method);
    if (handled !== null) return handled;
  }
  if (method === 'POST' && p === '/api/admin/pin-reset') {
    if (!adminAuth.configured()) return sendJson(res, 404, { error: 'not found' });
    if (!adminAuth.isAdmin(req)) return sendJson(res, 401, { error: 'unauthorised' });
    return readBody(req).then((body) => {
      const r = accounts.adminResetPinLockout(body.email);
      if (r.error) return sendJson(res, 404, { error: r.error });
      return sendJson(res, 200, r);
    });
  }
  if (p === '/api/promo/redeem' || p === '/api/admin/promo-codes' || p.startsWith('/api/admin/promo-codes/')) {
    return handlePromoApi(req, res, p, method);
  }

  // Shared start of most POST routes: read the JSON body, look up body.code,
  // and answer 404 if the room is missing. The messages match what each route
  // used to send on its own.
  const withRoom = (handler) => readBody(req).then((body) => {
    const room = rooms.get(body.code);
    if (!room) return sendJson(res, 404, { error: 'no such room' });
    if (expireSoloPause(room)) return sendJson(res, 410, { error: 'room expired', gone: true, code: body.code });
    const sus = suspendedSeatReply(room, body.seat || body.seatId);
    if (sus) return sendJson(res, sus.status, sus.body);
    markActive(room, body.seat || body.seatId);
    return handler(body, room);
  });
  // Same, for routes that also need a dealt game (room.state).
  const withRoomState = (handler) => readBody(req).then((body) => {
    const room = rooms.get(body.code);
    if (!room || !room.state) return sendJson(res, 404, { error: 'no such room/state' });
    if (expireSoloPause(room)) return sendJson(res, 410, { error: 'room expired', gone: true, code: body.code });
    const sus = suspendedSeatReply(room, body.seat || body.seatId);
    if (sus) return sendJson(res, sus.status, sus.body);
    if (soloPauseActive(room)) return pausedActionReply(res);
    expireTurnClock(room);
    markActive(room, body.seat || body.seatId);
    return handler(body, room);
  });

  // ---- global lobby ----------------------------------------------------
  if (method === 'POST' && p === '/api/lobby/enter') {
    return readBody(req).then((body) => {
      // A tab running an old build re-enters itself with its saved token
      // after every restart, so a name lingers for days (Nov 27, Dannel).
      // Current pages send their build; one that doesn't is told to reload.
      if (body.token && !lobby.idleRemoved.has(body.token) && !body.build) return sendJson(res, 409, { reload: true, error: 'reload' });
      const me = requestAccount(req);
      if (!me && guestNameTaken(req, body.name)) return sendJson(res, 400, { error: 'name-registered', message: NAME_REGISTERED_MSG });
      // Dec 9, 2026 (Dannel): typing a name again on the same device replaces
      // that device's earlier lobby entry instead of listing "Dannel2".
      if (typeof body.prev === 'string' && body.prev !== body.token && lobby.members.has(body.prev)) {
        lobby.members.delete(body.prev);
        lobby.rev++;
        lobbyTable.boardLeave(lobby.board, body.prev);
      }
      const entered = lobbyEnter(me ? me.name : body.name, body.token, me ? me.id : null);
      if (entered.removed === 'idle') return sendJson(res, 403, { removed: 'idle', error: 'idle' });
      if (entered.nameError) {
        // The two older error strings stay as they were (clients and tests read them).
        const legacy = { 'name-short': 'name must be at least 3 characters', 'name-reserved': 'name reserved' };
        return sendJson(res, 400, { error: legacy[entered.error] || entered.error, code: entered.error, message: NAME_MSGS[entered.error] });
      }
      if (entered.error) return sendJson(res, 400, { error: entered.error });
      return sendJson(res, 200, { token: entered.token, name: entered.name });
    });
  }
  if (p === '/api/lobby/announcements' && (method === 'POST' || method === 'PUT' || method === 'DELETE')) {
    return readBody(req).then((body) => handleAnnouncements(req, res, method, body));
  }
  if (method === 'POST' && p === '/api/lobby/chat') {
    return readBody(req).then((body) => {
      const member = lobby.members.get(body.token);
      if (!member) return sendJson(res, 403, { error: 'not in lobby' });
      member.lastSeen = Date.now();
      member.lastActive = member.lastSeen;
      linkSignedIn(req, member);
      lobbyChatPush(member.name, body.text, member);
      return sendJson(res, 200, { ok: true });
    });
  }
  // Leave the global lobby entirely (drops the name + token, returns to landing).
  if (method === 'POST' && p === '/api/lobby/leave') {
    return readBody(req).then((body) => {
      lobby.members.delete(body.token);
      lobby.rev++;
      lobbyTable.boardLeave(lobby.board, body.token);
      return sendJson(res, 200, { ok: true });
    });
  }
  // Rejoin an active game by SeatID: finds your lobby membership and active seat.
  if (method === 'POST' && p === '/api/lobby/rejoin') {
    return readBody(req).then((body) => {
      const lobbyCode = String(body.lobbyCode || '').trim();
      if (!lobbyCode) return sendJson(res, 400, { error: 'SeatID required' });
      const rejoin = lobbyRejoin(lobbyCode);
      if (rejoin.error) return sendJson(res, 404, { error: rejoin.error });
      const room = rooms.get(rejoin.code);
      if (!room) return sendJson(res, 404, { error: 'room expired' });
      const seat = room.players.find((pl) => pl.id === rejoin.seatId);
      if (!seat || seat.isBot) return sendJson(res, 404, { error: 'seat not found' });
      stampSeen(room, rejoin.seatId, true);
      evaluateWaiting(room);
      return sendJson(res, 200, { code: rejoin.code, seatId: rejoin.seatId, name: rejoin.name, rejoined: true });
    });
  }
  // ---- "Up for a game" tables (R49 Dec 4, 2026; four tables + auto-start R50,
  // Dec 13, 2026) ------------------------------------------------------------
  // One tap to put your existing lobby name on a table (7, 6, 5 or 4 seats), one
  // tap to take it off; tapping another table moves you. First name = host. A
  // table deals by itself the moment it is full; the host can also press Start
  // with 2+ names. Either way everyone is seated in one room, dealt at once,
  // and that table clears. All of it runs in one synchronous step (no await
  // between the last seat filling and the table being emptied), so a table can
  // never double-start or over-fill.
  if (method === 'POST' && p === '/api/lobby/table/join') {
    return readBody(req).then((body) => {
      const member = lobby.members.get(body.token);
      // No lobby name yet (or removed): nothing to put on the table.
      if (!member) return sendJson(res, 403, { error: 'not in lobby', code: 'not-in-lobby' });
      member.lastSeen = Date.now();
      member.lastActive = member.lastSeen;
      pruneTable();
      if (inLiveRoom(member.token)) return sendJson(res, 409, { error: 'already in a room', code: 'in-room' });
      const me = requestAccount(req);
      const accountId = me && me.name.toLowerCase() === member.name.toLowerCase() ? me.id : null;
      const cap = body.table === undefined || body.table === null ? lobbyTable.DEFAULT_TABLE : body.table; // no table named: the 7-table
      const deck = typeof body.deck === 'string' && body.deck.length <= 24 ? body.deck : null;
      const canBig = canHostBigFor(accountId);
      const r = lobbyTable.boardJoin(lobby.board, cap, member.token, accountId, deck, { canBig });
      if (r.error === 'full') return sendJson(res, 409, { error: 'that table is full', code: 'full' });
      if (r.code === 'needs-live-host') return sendJson(res, 403, { error: r.error, code: r.code, message: LIVE_HOST_MSG });
      if (r.error) return sendJson(res, r.status, { error: r.error, code: r.code });
      const out = { ok: true, moved: !!r.moved };
      if (r.filled) {
        // The last seat: deal now. Everyone else walks in from their next poll.
        const room = dealTable(r.filled, member.token);
        if (room) {
          const mine = room.players.find((pl) => pl.lobbyToken === member.token);
          out.started = { code: room.code, seatId: mine ? mine.id : room.players[0].id, players: room.players.length };
        }
      }
      lobby.rev++;
      return sendJson(res, 200, { ...out, ...lobbyTable.boardView(lobby.board, lobby.members, member.token, { canBig }) });
    });
  }
  if (method === 'POST' && p === '/api/lobby/table/leave') {
    return readBody(req).then((body) => {
      const member = lobby.members.get(body.token);
      if (member) { member.lastSeen = Date.now(); member.lastActive = member.lastSeen; }
      lobbyTable.boardLeave(lobby.board, body.token);
      lobby.rev++;
      return sendJson(res, 200, { ok: true, ...lobbyTable.boardView(lobby.board, lobby.members, body.token, { canBig: canHostBigFor(lobbyAccountId(req, lobby.members.get(body.token))) }) });
    });
  }
  if (method === 'POST' && p === '/api/lobby/table/start') {
    return readBody(req).then((body) => {
      const member = lobby.members.get(body.token);
      if (!member) return sendJson(res, 403, { error: 'not in lobby' });
      member.lastSeen = Date.now();
      member.lastActive = member.lastSeen;
      pruneTable();
      const ok = lobbyTable.boardCanStart(lobby.board, member.token);
      if (ok.error) return sendJson(res, ok.status, { error: ok.error, code: ok.status === 403 ? 'not-host' : 'too-few' });
      const entries = lobbyTable.takeAll(ok.table); // the table clears straight away
      // The host's own deck pick wins over the one stored when they sat down.
      if (entries[0] && typeof body.deck === 'string' && body.deck.length <= 24) entries[0].deck = body.deck;
      const room = dealTable(entries, member.token);
      if (!room) return sendJson(res, 409, { error: 'could not start', code: 'start-failed' });
      return sendJson(res, 200, { ok: true, code: room.code, seatId: room.players[0].id, players: room.players.length });
    });
  }
  // No live human table is waiting: start a solo game against one bot so
  // Quick Play always drops the player into a match.
  function startQuickPlayBotGame(req, member, me, rawName) {
    let name = me ? me.name : (rawName || member.name);
    if (!me && name) {
      const bad = guestNameError(name);
      if (bad) return bad;
      name = cleanGuestName(name);
    }
    const family = canMoreBotsFor(me ? me.id : null);
    const nBots = hostLimits.soloBotsFor(1, family);
    const deck = requestedDeckForNewHost(null, me ? { accountId: me.id } : null);
    const room = createRoom({ mode: 'solo', name, bots: nBots, lobbyToken: member.token, deck, family: !!family, gameMode: 'classic' });
    if (me) room.players[0].accountId = me.id;
    runBotTurns(room);
    lobby.rev++;
    return { ok: true, code: room.code, seatId: room.players[0].id, token: room.players[0].sessionToken, started: true, botFallback: true };
  }
  function sendQuickPlayBotGame(res, req, member, me, rawName) {
    const started = startQuickPlayBotGame(req, member, me, rawName);
    if (started && started.error && !started.ok) return sendJson(res, 400, started);
    return sendJson(res, 200, started);
  }
  // Quick Play (Dec 20, 2026): one tap fills an open seat at a hosted waiting
  // table. Guests and yearly All-access members use the same path. The repo
  // has no WebSocket lobby, so this is an HTTP action like the other lobby routes.
  // Dec 23, 2026: Pass holders can fill a hosted Red Table without a daily cap.
  // A signed-in free account can fill one Red Table per Pacific day. Guests
  // cannot: they do not collect or lose XP. Seating here does not call
  // rejectShuffledWithoutPass; hosting a Red Table still does.
  if (method === 'POST' && p === '/api/lobby/quick-play') {
    return readBody(req).then((body) => {
      const member = lobby.members.get(body.token);
      if (!member) return sendJson(res, 403, { error: 'not in lobby', code: 'not-in-lobby' });
      member.lastSeen = Date.now();
      member.lastActive = member.lastSeen;
      linkSignedIn(req, member);
      if (inLiveRoom(member.token)) return sendJson(res, 409, { error: 'already in a room', code: 'in-room' });
      const me = requestAccount(req);
      if (me) body.name = me.name;
      else body.name = member.name;
      const accountId = (me && me.id) || member.accountId || null;
      const hasAccount = !!accountId;
      const mpOnly = !!body.multiplayerOnly;
      const fallbackOrWait = () => (mpOnly ? sendJson(res, 200, { ok: true, waiting: true }) : sendQuickPlayBotGame(res, req, member, me, body.name));
      const allowShuffled = allowShuffledQuickPlay(accountId);
      const room = quickPlay.pickQuickPlayRoom(rooms.values(), { lobbyToken: member.token, allowShuffled, hasAccount });
      if (!room) {
        return fallbackOrWait();
      }
      if (room.banned.includes(member.token)) {
        return fallbackOrWait();
      }
      // Guests, and free accounts that already used today's Red Table seat,
      // never land on a Red Table even if a stale picker result slipped through.
      if (room.shuffledPlay && !allowShuffled) {
        return fallbackOrWait();
      }
      // Rematch windows use the same seat rules as /api/room/join-rematch.
      if (room.started && room.pending) {
        if (!hostLimits.roomHasSpace(room)) {
          return fallbackOrWait();
        }
        const id = newSeatId();
        const reclaim = newSessionToken();
        room.players.push({ id, name: body.name || member.name, seat: room.players.length, isBot: false, connected: true, lastSeen: Date.now(), lastActive: Date.now(), lobbyToken: member.token, sessionToken: reclaim, accountId: me ? me.id : null });
        if (room.shuffledPlay) recordRedTableQuickPlay(accountId);
        lobby.rev++;
        lobbySystem(`${body.name || 'A player'} joined the rematch in room ${room.code}.`, room.code);
        return sendJson(res, 200, { ok: true, code: room.code, seatId: id, token: reclaim, rematch: true, multiplayer: true });
      }
      if (room.started) {
        return fallbackOrWait();
      }
      if (!me && body.name) {
        const bad = guestNameError(body.name);
        if (bad) return sendJson(res, 400, bad);
        body.name = cleanGuestName(body.name);
      }
      if (!hostLimits.roomHasSpace(room) || quickPlay.openSeats(room) < 1) {
        return fallbackOrWait();
      }
      const id = newSeatId();
      const token = newSessionToken();
      room.players.push({ id, name: body.name || member.name, seat: room.players.length, isBot: false, connected: true, lastSeen: Date.now(), lastActive: Date.now(), lobbyToken: member.token, sessionToken: token, accountId: me ? me.id : null });
      if (room.shuffledPlay) recordRedTableQuickPlay(accountId);
      lobbyRoom.noteJoin(room, room.players[room.players.length - 1]);
      lobby.rev++;
      return sendJson(res, 200, { ok: true, code: room.code, seatId: id, token, multiplayer: true });
    });
  }
  // Shuffled Play (Dec 20, 2026): All-access Pass members and full-access
  // accounts. Rolls mode, cosmetics and a 2-7 seat table, always reserving
  // 2 live human seats.
  if (method === 'POST' && p === '/api/lobby/shuffled-play') {
    return readBody(req).then((body) => {
      const member = lobby.members.get(body.token);
      if (!member) return sendJson(res, 403, { error: 'not in lobby', code: 'not-in-lobby' });
      member.lastSeen = Date.now();
      member.lastActive = member.lastSeen;
      linkSignedIn(req, member);
      const me = requestAccount(req);
      if (!me || !canUseShuffledPlay(me.id)) {
        return sendJson(res, 403, { error: shuffledPlay.PASS_MSG.en, code: 'needs-pass', message: shuffledPlay.PASS_MSG });
      }
      if (inLiveRoom(member.token)) {
        // Still seated at a Red Table (e.g. backed out of its waiting room):
        // send them straight back to that seat instead of refusing.
        const seat = liveSeatOf(member.token);
        if (seat && seat.room.shuffledPlay && seat.player.sessionToken) {
          const r = seat.room;
          return sendJson(res, 200, {
            ok: true, joined: true, rejoined: true, code: r.code, seatId: seat.player.id, token: seat.player.sessionToken,
            roll: { gameMode: r.gameMode, deck: r.cardDeck, back: r.cardBack, table: shuffledPlay.FELT, size: r.maxPlayers, bots: r.players.filter((p) => p.isBot).length, targetScore: r.eliminationScore, botDifficulty: r.botDifficulty, winXp: r.winXp },
            waitingForLive: humanSeats(r).length < shuffledPlay.MIN_HUMANS,
            waitLiveMessage: shuffledPlay.WAIT_MSG,
          });
        }
        return sendJson(res, 409, { error: 'already in a room', code: 'in-room', message: IN_ROOM_MSG });
      }
      body.name = me.name;
      const roll = shuffledPlay.rollShuffledPlay();
      const existing = shuffledPlay.pickShuffledRoom(rooms.values(), { lobbyToken: member.token });
      if (existing) {
        if (!hostLimits.roomHasSpace(existing)) {
          return sendJson(res, 409, { error: 'room full', code: 'room-full' });
        }
        const id = newSeatId();
        const token = newSessionToken();
        existing.players.push({ id, name: me.name, seat: existing.players.length, isBot: false, connected: true, lastSeen: Date.now(), lastActive: Date.now(), lobbyToken: member.token, sessionToken: token, accountId: me.id });
        lobbyRoom.noteJoin(existing, existing.players[existing.players.length - 1]);
        lobby.rev++;
        return sendJson(res, 200, {
          ok: true, joined: true, code: existing.code, seatId: id, token,
          roll: { gameMode: existing.gameMode, deck: existing.cardDeck, back: existing.cardBack || roll.back, table: shuffledPlay.FELT, size: existing.maxPlayers, bots: existing.players.filter((p) => p.isBot).length, targetScore: existing.eliminationScore, botDifficulty: existing.botDifficulty, winXp: existing.winXp },
          waitingForLive: humanSeats(existing).length < shuffledPlay.MIN_HUMANS,
          waitLiveMessage: shuffledPlay.WAIT_MSG,
        });
      }
      const room = createRoom({ mode: 'multi', name: me.name, lobbyToken: member.token, deck: roll.deck, maxPlayers: roll.size, gameMode: roll.gameMode });
      room.players[0].accountId = me.id;
      room.shuffledPlay = true;
      room.reshufflesUsed = 0;
      room.shuffledBots = roll.bots;
      room.eliminationScore = roll.targetScore;
      room.botDifficulty = roll.botDifficulty;
      room.winXp = roll.winXp;
      room.cardBack = roll.back;
      room.visibility = 'public';
      if (room.pending) room.pending.visibility = 'public';
      room.openHosted = true;
      room.cardDeck = cardDeckOf(roll.deck);
      ensureHispaniaBack(room);
      fillShuffledBots(room);
      lobby.rev++;
      return sendJson(res, 200, {
        ok: true, created: true, code: room.code, seatId: room.players[0].id, token: room.players[0].sessionToken,
        roll, waitingForLive: true, waitLiveMessage: shuffledPlay.WAIT_MSG,
        humans: 1, bots: room.players.filter((p) => p.isBot).length, maxPlayers: room.maxPlayers,
      });
    });
  }
  // Admin backup (Dec 14): GET /api/admin/backup with "Authorization: Bearer
  // <CHINCHON_ADMIN_TOKEN>" returns the volume's data files as one JSON bundle
  // (accounts, rooms, visitors), read straight from disk. Railway's own volume
  // backups need the Pro plan. No token set or wrong token: 404, so the route
  // does not show it exists.
  if (method === 'GET' && p === '/api/admin/backup') {
    if (!adminAuth.configured() || !adminAuth.isAdmin(req)) return sendJson(res, 404, { error: 'not found' });
    if (STATE_FILE && stateDirty) safeSave();
    visitors.save();
    const files = {};
    for (const f of [accounts.file, STATE_FILE, visitors.file, playerOfMonth.file]) {
      if (!f) continue;
      try { files[path.basename(f)] = fs.readFileSync(f, 'utf8'); } catch (e) { files[path.basename(f)] = null; }
    }
    // Photos stay out of this JSON bundle: they are binary, already small, and
    // the nightly volume backup copies player-photos/. A restore of this JSON
    // keeps the monthly XP log; photos can be re-uploaded.
    return sendJson(res, 200, { createdAt: new Date().toISOString(), files, photosExcluded: true }, { 'Cache-Control': 'no-store' });
  }
  if (method === 'GET' && p === '/api/activity') {
    return sendJson(res, 200, activitySummary());
  }

  if (p === '/api/player-of-month' || p.startsWith('/api/player-of-month/') || p === '/api/player-photo' || p.startsWith('/api/player-photo')) {
    return handlePlayerOfMonthApi(req, res, url, method, p);
  }
  // Visitor counter: distinct real visitors per day (Pacific time) and who is
  // here now. Read-only, counts only (see src/visitors.js). ?days=N (1-90).
  if (method === 'GET' && p === '/api/visitors') {
    return sendJson(res, 200, visitors.summary(Date.now(), url.searchParams.get('days')));
  }

  if (method === 'GET' && p === '/api/lobby/state') {
    const token = url.searchParams.get('token');
    if (token) {
      const member = lobby.members.get(token);
      if (member) {
        member.lastSeen = Date.now();
        if (url.searchParams.get('act') === '1') member.lastActive = member.lastSeen;
        linkSignedIn(req, member);
      } else if (lobby.idleRemoved.has(token)) {
        return sendJson(res, 200, { ...lobbyState(token, canHostBigFor(null)), removed: 'idle' });
      } else if (lobby.suspended.has(token)) {
        // Suspended while in the lobby: tell the tab why (kept briefly).
        const s = lobby.suspended.get(token);
        if (Date.now() - s.at > SUSPENDED_LOBBY_TTL_MS) lobby.suspended.delete(token);
        else return sendJson(res, 200, { ...lobbyState(token, canHostBigFor(null)), removed: 'suspended', message: s.message });
      }
    }
    // R50: nothing changed since the poller's last full reply (same fingerprint)
    // and nothing waiting for it: a tiny reply. A hand-off (placed), an idle
    // removal and an unknown token always get the full answer.
    const seenV = url.searchParams.get('v');
    if (seenV && token && lobby.members.has(token) && !lobby.placed.has(token)) {
      pruneTable();
      const v = lobbyRevision();
      // A paused solo game is per player, so that poll always gets the full
      // reply (with the resume banner). Everyone else still gets the tiny same.
      if (v === seenV && !pausedSoloFor(token) && !lobby.hostLeftClosed.has(token)) return sendJson(res, 200, { same: true, v, build: assetVersion() });
    }
    const out = lobbyState(token, canHostBigFor(lobbyAccountId(req, token ? lobby.members.get(token) : null)));
    // A table Start seated this player: hand over the room once, then forget it.
    if (token && lobby.placed.has(token)) {
      const placed = lobby.placed.get(token);
      lobby.placed.delete(token);
      if (Date.now() - placed.at <= PLACED_TTL_MS && rooms.has(placed.code)) out.placed = { code: placed.code, seatId: placed.seatId };
    }
    return sendJson(res, 200, out);
  }

  if (method === 'GET' && p === '/api/state') {
    const code = url.searchParams.get('code');
    const seat = url.searchParams.get('seat');
    const room = rooms.get(code);
    if (!room) {
      const closed = closedShuffledReply(code);
      if (closed) return sendJson(res, 410, closed);
      return sendJson(res, 404, { error: 'no such room' });
    }
    if (expireSoloPause(room)) return sendJson(res, 410, { error: 'room expired', gone: true, code });
    const sus = suspendedSeatReply(room, seat);
    if (sus) return sendJson(res, sus.status, sus.body);
    if (seat) stampSeen(room, seat, url.searchParams.get('act') === '1');
    if (seat && room.watchers) {
      const w = room.watchers.find((x) => x.id === seat);
      if (w) w.lastSeen = Date.now();
    }
    if (seat) linkSignedInSeat(req, room, seat);
    const clockOpts = { clockReady: url.searchParams.get('clockReady') === '1', seatId: seat };
    evaluateWaiting(room, Date.now(), clockOpts);
    const out = serialize(room, seat, url.searchParams.get('since'), clockOpts);
    if (out && out.gone) return sendJson(res, 410, { error: 'room expired', gone: true, code });
    return sendJson(res, 200, out);
  }

  if (method === 'GET' && p === '/api/room/players') {
    const code = url.searchParams.get('code');
    const room = rooms.get(code);
    if (!room) return sendJson(res, 404, { error: 'no such room' });
    return sendJson(res, 200, { code, started: room.started, players: room.players.map((pl) => ({ name: pl.name, isBot: pl.isBot, ...G(isGuestSeat(pl)) })) });
  }

  if (method === 'POST' && p === '/api/room/new') {
    return readBody(req).then((body) => {
      const mode = body.mode === 'solo' ? 'solo' : 'multi';
      const visibility = 'private'; // R48: single Create room; any client-sent visibility is ignored
      const bots = Math.max(0, Math.min(6, parseInt(body.bots, 10) || 0));
      // Reserve ".Bot" usernames for our official bots only.
      const me = requestAccount(req);
      // Guests: plain letters/digits, 3-14, never a bot's name (Nov 29, 2026).
      if (!me && body.name != null && body.name !== '') {
        const bad = guestNameError(body.name);
        if (bad) return sendJson(res, 400, bad);
        body.name = cleanGuestName(body.name);
      }
      if (!me && guestNameTaken(req, body.name)) return sendJson(res, 400, { error: 'name-registered', message: NAME_REGISTERED_MSG });
      if (me) body.name = me.name; // a signed-in player always plays as their account name
      const gameMode = gameModes.normalize(body.gameMode);
      const deck = gameModes.isPoker(gameMode)
        ? 'classic'
        : requestedDeckForNewHost(body.deck, me ? { accountId: me.id } : null);
      if (gameModes.isPoker(gameMode)) {
        const gate = pokerStartGate(me);
        if (gate) return sendJson(res, gate.status, gate);
      }
      // Classic is free. Minus 10 and Chinchon need the host's pack; joiners do not.
      if (hostLimits.modeNeedsUnlock(gameMode) && !canExtraModesFor(me ? me.id : null)) {
        return sendJson(res, 403, { error: 'needs the game modes pack', code: 'needs-game-modes', message: GAME_MODES_MSG });
      }
      if (hostLimits.modeNeedsPass(gameMode) && !canHostSmokingBreak(me ? me.id : null)) {
        return sendJson(res, 403, { error: 'needs Premier Pass', code: 'needs-pass', message: SMOKING_BREAK_MSG });
      }
      // One Killer Round: Premier Pass or full access to host. Joiners play free.
      if (hostLimits.modeNeedsPremier(gameMode) && !canHostKillerRoundFor(me ? me.id : null)) {
        return sendJson(res, 403, { error: 'needs premier pass', code: 'needs-premier-pass', message: KILLER_ROUND_MSG });
      }
      const stampHost = (room) => { if (me) room.players[0].accountId = me.id; return room; };
      if (mode === 'solo') {
        const family = canMoreBotsFor(me ? me.id : null);
        const nBots = hostLimits.soloBotsFor(body.bots, family);
        const room = stampHost(createRoom({ mode, name: body.name, bots: nBots, lobbyToken: body.lobbyToken, deck, family: !!family, gameMode, handSize: body.handSize }));
        if (gameModes.isPoker(gameMode)) consumePokerTickets(room);
        runBotTurns(room);
        return sendJson(res, 200, { code: room.code, seatId: room.players[0].id, shareUrl: `${publicBase(req)}/?code=${room.code}` });
      }
      // R54 (Dec 13, 2026): without the live host unlock a private room holds at
      // most 2 players; with it (or with coins off) up to 7. Only the host needs it.
      const size = hostLimits.checkRoomSize(body.maxPlayers, canHostBigFor(me ? me.id : null));
      if (size.error) return sendJson(res, size.status, { error: size.error, code: size.code, limit: size.limit, message: LIVE_HOST_MSG });
      const room = stampHost(createRoom({ mode, name: body.name, bots, lobbyToken: body.lobbyToken, visibility, countdownMs: body.countdownMs, deck, maxPlayers: size.max, gameMode, handSize: body.handSize }));
      // Private + bots starts immediately (no pending); others wait for the countdown.
      if (!room.pending) runBotTurns(room);
      return sendJson(res, 200, { code: room.code, seatId: room.players[0].id, shareUrl: `${publicBase(req)}/?code=${room.code}`, pending: room.pending ? pendingView(room) : null, visibility: room.visibility, maxPlayers: room.maxPlayers });
    });
  }

  // Look up a room/seat by SeatID.
  if (method === 'GET' && p === '/api/room/by-seat') {
    const seatId = String(req.url.split('?seat=')[1] || '').trim().slice(0, 64);
    if (!seatId) return sendJson(res, 400, { error: 'missing seat' });
    for (const room of rooms.values()) {
      const seat = room.players.find((pl) => pl.id === seatId);
      if (seat && !seat.isBot) {
        return sendJson(res, 200, { code: room.code, seatId: seat.id, name: seat.name, started: room.started });
      }
    }
    return sendJson(res, 404, { error: 'seat not found' });
  }

  if (method === 'POST' && p === '/api/room/join') {
    return withRoom((body, room) => {
      // Reserve ".Bot" usernames for our official bots only.
      const me = requestAccount(req);
      if (gameModes.isPoker(roomGameMode(room))) {
        const gate = pokerStartGate(me);
        if (gate) return sendJson(res, gate.status, gate);
      }
      if (me) body.name = me.name;
      // A bot's name never takes or reclaims a seat (bots are never reclaimed).
      if (!me && body.name && isBotName(body.name)) return sendJson(res, 400, guestNameError(body.name) || { error: NAME_MSGS['name-bot'].en, code: 'name-bot', message: NAME_MSGS['name-bot'] });

      // Signed in (Nov 29, 2026): your seat here is found by your account,
      // from any device, instead of by room code + name.
      if (me) {
        const claim = verifySeatClaim(room, { accountId: me.id, lobbyToken: body.lobbyToken });
        if (claim.error === 'banned') return sendJson(res, 403, { error: 'you have been removed from this room' });
        if (claim.ok && claim.via === 'account') {
          applySeatClaim(room, claim.seat, claim.via);
          evaluateWaiting(room);
          return sendJson(res, 200, { seatId: claim.seat.id, rejoined: true, token: claim.seat.sessionToken });
        }
      } else if (guestNameTaken(req, body.name) && !body.seatId) {
        return sendJson(res, 400, { error: 'name-registered', message: NAME_REGISTERED_MSG });
      }

      // Rejoin: a returning player supplies their existing seatId to resume the
      // SAME seat (spectator if eliminated/match moved on, active if just back).
      // All reclaim proofs go through verifySeatClaim (one identity check).
      if (body.seatId) {
        // A banned player cannot rejoin, even with a saved seat.
        if (room.banned.includes(body.lobbyToken)) return sendJson(res, 403, { error: 'you have been removed from this room' });
        const claim = verifySeatClaim(room, { seatId: String(body.seatId), token: body.token });
        // A saved seat must be the one presented (not just any lobby match).
        if (claim.ok && claim.seat.id === String(body.seatId)) {
          applySeatClaim(room, claim.seat, claim.via);
          evaluateWaiting(room);
          return sendJson(res, 200, { seatId: claim.seat.id, rejoined: true, token: claim.seat.sessionToken });
        }
        return sendJson(res, 404, { error: 'no such seat to rejoin' });
      }

      // No explicit seatId: if a human with this same lobby token already holds
      // a seat here, reuse it (one seat per human) instead of duplicating.
      if (body.lobbyToken) {
        const claim = verifySeatClaim(room, { lobbyToken: body.lobbyToken });
        if (claim.error === 'banned') return sendJson(res, 403, { error: 'you have been removed from this room' });
        if (claim.ok) {
          applySeatClaim(room, claim.seat, claim.via);
          evaluateWaiting(room);
          return sendJson(res, 200, { seatId: claim.seat.id, rejoined: true, token: claim.seat.sessionToken });
        }
      }

      // Crash rejoin from another device (Nov 29, 2026): a game already
      // under way, and a seat with this same name (trimmed, any case). A
      // dropped seat is handed back with its hand; a live one is refused so
      // nobody can take a player's cards while they are still playing.
      if (room.started && body.name && room.players.some((pl) => !pl.isBot && sameName(pl.name, body.name))) {
        const claim = verifySeatClaim(room, { name: body.name });
        if (!claim.ok) return sendJson(res, 409, { error: SEAT_LIVE_MSG.en, code: 'seat-live', message: SEAT_LIVE_MSG });
        applySeatClaim(room, claim.seat, claim.via);
        evaluateWaiting(room);
        return sendJson(res, 200, { seatId: claim.seat.id, rejoined: true, token: claim.seat.sessionToken });
      }

      // A kicked player (by lobby token) cannot rejoin this room by code.
      if (room.banned.includes(body.lobbyToken)) return sendJson(res, 403, { error: 'you have been removed from this room' });
      // Dec 14, 2026 (Dannel): say why in the player's language. A solo game
      // starts at once, so its code never lets anyone else in.
      if (room.started && room.mode === 'solo') return sendJson(res, 400, { error: 'private solo game', code: 'solo-private', message: SOLO_PRIVATE_MSG });
      if (room.potmTiebreak) {
        const acc = requestAccount(req);
        if (!acc || !(room.potmTiedIds || []).includes(acc.id)) {
          return sendJson(res, 403, { error: 'only tied players can sit at the Tiebreak table', code: 'tiebreak-seat' });
        }
      }
      if (room.started) return sendJson(res, 400, { error: 'game already started', code: 'game-started', message: GAME_STARTED_MSG });
      // Code join to a Red Table still needs a Pass, unless this player is
      // already seated (Quick Play fill, then a later reclaim without seatId).
      if (rejectShuffledWithoutPass(req, res, room, body)) return;
      // A new guest seat: the typed name must pass the name rules (letters and
      // digits only, 3-14, not a bot's). Rejoin paths above are not affected.
      if (!me && body.name != null && body.name !== '') {
        const bad = guestNameError(body.name);
        if (bad) return sendJson(res, 400, bad);
        body.name = cleanGuestName(body.name);
      }
      const humans = room.players.filter((pl) => !pl.isBot).length;
      const humanCap = 7;
      if (humans >= humanCap) return sendJson(res, 400, { error: `room full (${humanCap} humans)` });
      // R54: the room's own size (2 for a host without the live host unlock).
      if (!hostLimits.roomHasSpace(room)) return sendJson(res, 400, { error: 'room full', code: 'room-full', max: room.maxPlayers, message: ROOM_FULL_MSG });
      const seat = room.players.length;
      const id = newSeatId();
      room.players.push({ id, name: body.name || `Player ${seat + 1}`, seat, isBot: false, connected: true, lastSeen: Date.now(), lastActive: Date.now(), lobbyToken: body.lobbyToken || null, sessionToken: newSessionToken(), accountId: me ? me.id : null });
      lobbyRoom.noteJoin(room, room.players[room.players.length - 1]); // "NAME joined" toast
      return sendJson(res, 200, { seatId: id });
    });
  }

  if (method === 'POST' && p === '/api/room/start') {
    return withRoom((body, room) => {
      if (room.started) return sendJson(res, 400, { error: 'already started' });
      if (body.seat !== room.hostId) return sendJson(res, 403, { error: 'only the host can start' });
      const humans = room.players.filter((pl) => !pl.isBot);
      // R48 (Dec 4, 2026): Create room is humans only. A lone host cannot
      // start (Play solo is the bot path). Dec 13, 2026: the old tutorial
      // (learning) room exception is gone with the practice match; the guided
      // tutorial is not a room.
      if (humans.length < 2 && !room.shuffledPlay) {
        return sendJson(res, 400, { error: 'need 2 or more players to start (use Play solo to play bots)' });
      }
      if (room.shuffledPlay) fillShuffledBots(room, { finishing: true });
      if (room.shuffledPlay && room.players.length < 2) {
        return sendJson(res, 400, { error: 'need 2 or more players to start (use Play solo to play bots)' });
      }
      room.started = true;
      room.startedAt = Date.now();
      room.pending = null;
      room.match = matchMod.createMatch(room.players.map((pl) => pl.name), roomGameMode(room), roomEliminationScore(room));
      room.state = turn.startRound(room.players.length, dealRng);
      stampGameMode(room);
      stampElimination(room);
      rotateHispaniaBack(room);
      runBotTurns(room);
      return sendJson(res, 200, { ok: true });
    });
  }

  // Host-only waiting-room re-roll for a Red Table. One free shuffle; leaving
  // an active match still costs ABANDON_XP.
  if (method === 'POST' && p === '/api/room/reshuffle') {
    return withRoom((body, room) => {
      if (!room.shuffledPlay) return sendJson(res, 400, { error: 'reshuffle is only for Red Table rooms', code: 'not-shuffled' });
      if (room.started || !room.pending) return sendJson(res, 400, { error: 'reshuffle is only available in the waiting room', code: 'not-waiting' });
      if (body.seat !== room.hostId) return sendJson(res, 403, { error: 'only the host can reshuffle' });
      if (shuffledReshufflesLeft(room) < 1) {
        return sendJson(res, 409, { error: 'the free reshuffle has already been used', code: 'reshuffle-used' });
      }
      const humans = humanSeats(room);
      const roll = shuffledPlay.rollShuffledPlayForRoom({ minHumans: humans.length });
      applyShuffledWaitingRoll(room, roll);
      room.reshufflesUsed = (Number(room.reshufflesUsed) || 0) + 1;
      lobby.rev++;
      const host = humans.find((p) => p.id === room.hostId) || humans[0];
      return sendJson(res, 200, {
        ok: true,
        xpCost: 0,
        roll: {
          gameMode: room.gameMode,
          deck: room.cardDeck,
          back: room.cardBack,
          table: shuffledPlay.FELT,
          size: room.maxPlayers,
          bots: room.players.filter((p) => p.isBot).length,
          targetScore: room.eliminationScore,
          botDifficulty: room.botDifficulty,
          winXp: room.winXp,
        },
        reshufflesLeft: shuffledReshufflesLeft(room),
        canReshuffle: false,
        humans: humanSeats(room).length,
        bots: room.players.filter((p) => p.isBot).length,
        maxPlayers: room.maxPlayers,
        hostSeatId: host ? host.id : null,
      });
    });
  }

  // Host controls when a player has dropped: wait longer (holds the stand-in
  // another 60s), or let the stand-in bot play for them now.
  if (method === 'POST' && p === '/api/room/wait') {
    return withRoom((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || viewer.id !== room.hostId) return sendJson(res, 403, { error: 'only the host can wait' });
      // Extend the window: the stand-in waits another STANDIN_WAIT_MS.
      if (room.waiting) { room.waiting.since = Date.now(); room.waiting.holdUntil = Date.now() + STANDIN_WAIT_MS; }
      room.hostGraceSince = null;
      return sendJson(res, 200, { ok: true });
    });
  }

  if (method === 'POST' && p === '/api/room/continue') {
    return withRoom((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || viewer.id !== room.hostId) return sendJson(res, 403, { error: 'only the host can continue' });
      if (!room.waiting) return sendJson(res, 400, { error: 'nobody is waiting' });
      // Never a spectator (Nov 29, 2026): the stand-in bot plays the seat now.
      startStandIn(room, room.waiting.seat);
      playStandIns(room);
      return sendJson(res, 200, { ok: true, standIn: true });
    });
  }

  // Play again: same room, same players, fresh match from scratch.
  if (method === 'POST' && p === '/api/room/rematch') {
    return withRoom((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || viewer.isBot) return sendJson(res, 403, { error: 'only a player can rematch' });
      if (room.players.length < 2) return sendJson(res, 400, { error: 'need 2+ players to rematch' });
      if (!room.match || !room.match.gameOver) return sendJson(res, 400, { error: 'match is not over' });
      // Enter a 15s pending window (others in the lobby may join the rematch).
      room.pending = { until: Date.now() + REMATCH_COUNTDOWN_MS, hold: false, hostName: viewer.name, startedBy: viewer.id };
      lobbySystem(`A new game in room ${room.code} starts in ${Math.round(REMATCH_COUNTDOWN_MS / 1000)}s — join the rematch!`, room.code);
      return sendJson(res, 200, { ok: true, pending: room.pending });
    });
  }

  // Lobby watchers (or anyone not yet in the room) join a rematch during its
  // pending window. Same rules as a normal join: humans only, cap 7.
  if (method === 'POST' && p === '/api/room/join-rematch') {
    return withRoom((body, room) => {
      if (!room.pending) return sendJson(res, 403, { error: 'no rematch pending' });
      if (rejectShuffledWithoutPass(req, res, room, body)) return;
      if (room.players.filter((pl) => !pl.isBot).length >= 7) return sendJson(res, 400, { error: 'room full (7 humans)' });
      if (!hostLimits.roomHasSpace(room)) return sendJson(res, 400, { error: 'room full', code: 'room-full', max: room.maxPlayers, message: ROOM_FULL_MSG });
      const seat = room.players.length;
      const id = newSeatId();
      const reclaim = newSessionToken();
      const me = requestAccount(req);
      if (!me && body.name != null && body.name !== '') {
        const bad = guestNameError(body.name);
        if (bad) return sendJson(res, 400, bad);
        body.name = cleanGuestName(body.name);
      }
      if (me) body.name = me.name;
      else if (guestNameTaken(req, body.name)) return sendJson(res, 400, { error: 'name-registered', message: NAME_REGISTERED_MSG });
      room.players.push({ id, name: body.name || `Player ${seat + 1}`, seat, isBot: false, connected: true, lastSeen: Date.now(), lastActive: Date.now(), sessionToken: reclaim, accountId: me ? me.id : null });
      lobbySystem(`${body.name || 'A player'} joined the rematch in room ${room.code}.`, room.code);
      return sendJson(res, 200, { seatId: id, code: room.code, sessionToken: reclaim });
    });
  }

  // Host toggles the rematch hold. Hold pauses the 15s countdown indefinitely;
  // tapping again resumes it (resets the 15s window from now). There is NO
  // immediate-start button — the match auto-starts when the countdown hits 0.
  if (method === 'POST' && p === '/api/room/rematch/hold') {
    return readBody(req).then((body) => {
      const room = rooms.get(body.code);
      if (!room || !room.pending) return sendJson(res, 404, { error: 'no rematch pending' });
      const sus = suspendedSeatReply(room, body.seat);
      if (sus) return sendJson(res, sus.status, sus.body);
      if (body.seat !== room.pending.startedBy) return sendJson(res, 403, { error: 'only the rematch starter can hold' });
      if (room.pending.hold) {
        // Resume: restart the 15s window.
        room.pending.hold = false;
        room.pending.until = Date.now() + REMATCH_COUNTDOWN_MS;
        lobbySystem(`Rematch in room ${room.code} resumes — starts in ${Math.round(REMATCH_COUNTDOWN_MS / 1000)}s.`, room.code);
      } else {
        room.pending.hold = true;
        // General chat shows HELDBYHOST while the rematch is held (until the host unholds).
        lobbySystem(`HELD BY HOST ${room.code} — waiting for host to start.`, room.code);
      }
      return sendJson(res, 200, { ok: true, pending: room.pending });
    });
  }

  // Crash rejoin, same device (Nov 29, 2026). The page boots, finds the seat it
  // saved for a room (localStorage 'chinchon:'+code) and asks for it back. The
  // identity check is verifySeatClaim; a name alone works only on a dropped
  // seat. Never makes anyone a spectator. Answers:
  //   200 { ok, code, seatId, token, name, started, gameOver }
  //   404 { error: 'no-room' | 'no-seat' }, 403 { error: 'banned' },
  //   409 { error, code: 'seat-live', message: { en, es } }
  if (method === 'POST' && p === '/api/room/reclaim') {
    return readBody(req).then((body) => {
      const code = String(body.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room || room.gone) return sendJson(res, 404, { error: 'no-room' });
      if (expireSoloPause(room)) return sendJson(res, 404, { error: 'no-room' });
      const proof = {
        seatId: body.seatId ? String(body.seatId).slice(0, 64) : null,
        token: body.token ? String(body.token).slice(0, 64) : null,
        lobbyToken: body.lobbyToken ? String(body.lobbyToken).slice(0, 64) : null,
        accountId: (requestAccount(req) || {}).id || null,
        name: body.name ? String(body.name).slice(0, 40) : null,
      };
      const claim = verifySeatClaim(room, proof);
      if (claim.error === 'banned') return sendJson(res, 403, { error: 'banned' });
      if (claim.error === 'seat-live') return sendJson(res, 409, { error: SEAT_LIVE_MSG.en, code: 'seat-live', message: SEAT_LIVE_MSG });
      if (!claim.ok) return sendJson(res, 404, { error: 'no-seat' });
      const seat = applySeatClaim(room, claim.seat, claim.via);
      evaluateWaiting(room);
      return sendJson(res, 200, {
        ok: true, code: room.code, seatId: seat.id, token: seat.sessionToken, name: seat.name,
        started: !!room.started, gameOver: !!(room.match && room.match.gameOver), via: claim.via,
      });
    });
  }

  // Reclaim your own seat mid-game by presenting your room code together with
  // your SeatID. This is the only way to replace a displaced client during a
  // running game. Returns { success: true, token } on success, { success: false }
  // on any failure — no other messages (binary contract). Rejoin is allowed only
  // while the game is running and the seat is an active (non-bot, non-spectator)
  // player in that exact room. A successful rejoin rotates the seat's sessionToken,
  // which causes the displaced client's next poll to detect the takeover.
  if (method === 'POST' && p === '/api/room/rejoin') {
    return readBody(req).then((body) => {
      const code = String(body.code || '').trim().toUpperCase();
      const seatId = String(body.seatId || '').trim().slice(0, 64);
      if (!code || !seatId) return sendJson(res, 200, { success: false });
      const room = rooms.get(code);
      if (!room) return sendJson(res, 200, { success: false });
      if (!room.started) return sendJson(res, 200, { success: false });
      const claim = verifySeatClaim(room, { seatId });
      const seat = claim.ok && claim.seat.id === seatId ? claim.seat : null;
      if (!seat || seat.spectator) return sendJson(res, 200, { success: false });
      if (room.match && room.match.gameOver) return sendJson(res, 200, { success: false });
      applySeatClaim(room, seat, claim.via);
      // Rotate the session token — the displaced client detects it on the next poll.
      seat.sessionToken = newSessionToken();
      return sendJson(res, 200, { success: true, token: seat.sessionToken });
    });
  }

  // Pause a live solo game for up to 24 hours. Multiplayer rooms refuse this.
  if (method === 'POST' && p === '/api/room/pause') {
    return withRoom((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || viewer.isBot) return sendJson(res, 404, { error: 'not in this room' });
      if (room.mode !== 'solo') return sendJson(res, 403, { error: SOLO_PAUSE_ONLY_MSG.en, code: 'solo-pause-only', message: SOLO_PAUSE_ONLY_MSG });
      if (!room.started || !room.state || (room.match && room.match.gameOver)) {
        return sendJson(res, 400, { error: 'no live solo game to pause' });
      }
      if (!soloPauseActive(room)) {
        freezeTurnClock(room, Date.now());
        room.pausedAt = Date.now();
        lobby.rev++;
      }
      return sendJson(res, 200, serialize(room, viewer.id));
    });
  }

  // Resume a paused solo game within the 24-hour window.
  if (method === 'POST' && p === '/api/room/resume') {
    return withRoom((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || viewer.isBot) return sendJson(res, 404, { error: 'not in this room' });
      if (room.mode !== 'solo') return sendJson(res, 403, { error: SOLO_PAUSE_ONLY_MSG.en, code: 'solo-pause-only', message: SOLO_PAUSE_ONLY_MSG });
      if (soloPauseActive(room)) { resumeSoloRoom(room); lobby.rev++; }
      return sendJson(res, 200, serialize(room, viewer.id));
    });
  }

  // A player leaves the room. Allowed any time.
  if (method === 'POST' && p === '/api/room/leave') {
    return withRoom((body, room) => {
      if (room.watchers) {
        const before = room.watchers.length;
        room.watchers = room.watchers.filter((w) => w.id !== body.seat);
        if (room.watchers.length !== before) {
          lobby.rev++;
          return sendJson(res, 200, { ok: true, spectator: true, watchingCount: watchingCount(room) });
        }
      }
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer) return sendJson(res, 404, { error: 'not in this room' });
      if (room.shuffledPlay && viewer.id === room.hostId) {
        const closed = closeShuffledRoomByHost(room, viewer);
        const abandon = closed && closed.abandon;
        return sendJson(res, 200, {
          ok: true,
          remaining: 0,
          roomDeleted: true,
          hostLeft: true,
          abandonXp: abandon && !abandon.duplicate ? -shuffledPlay.ABANDON_XP : 0,
        });
      }
      const humansBefore = room.players.filter((pl) => !pl.isBot).length;
      const abandon = chargeShuffledAbandon(room, viewer);
      const r = removePlayer(room, body.seat);
      if (r.error) return sendJson(res, 404, { error: r.error });
      const humansAfter = room.players.filter((pl) => !pl.isBot).length;
      if (humansAfter === 0) {
        rooms.delete(body.code);
        return sendJson(res, 200, { ...r, roomDeleted: true, abandonXp: abandon && !abandon.duplicate ? -shuffledPlay.ABANDON_XP : 0 });
      }
      if (humansBefore === 2 && humansAfter === 1) {
        room.aloneNotice = true;
      }
      return sendJson(res, 200, { ...r, abandonXp: abandon && !abandon.duplicate ? -shuffledPlay.ABANDON_XP : 0 });
    });
  }

  // Host kicks another player (human or bot). The kicked player is sent back to
  // the lobby. A bot host is NEVER allowed to kick — only a human host.
  if (method === 'POST' && p === '/api/room/kick') {
    return withRoom((body, room) => {
      const host = room.players.find((pl) => pl.id === room.hostId);
      if (!host || host.isBot) return sendJson(res, 403, { error: 'only a human host can kick' });
      if (body.seat !== room.hostId) return sendJson(res, 403, { error: 'only the host can kick' });
      const target = room.players.find((pl) => pl.id === body.target);
      if (!target) return sendJson(res, 404, { error: 'no such player' });
      if (target.id === room.hostId) return sendJson(res, 400, { error: 'cannot kick the host' });
      if (room.players.length <= 2) return sendJson(res, 400, { error: 'cannot kick in a 2-player game' });
      // Ban the kicked player's lobby token so they can't rejoin by code.
      if (target.lobbyToken) room.banned.push(target.lobbyToken);
      const r = removePlayer(room, body.target);
      if (r.error) return sendJson(res, 404, { error: r.error });
      lobbySystem(`${target.name} was kicked from room ${room.code}.`, room.code);
      return sendJson(res, 200, r);
    });
  }

  // Dec 13, 2026 (Dannel): the old practice match (tutorial rooms with the
  // rule-by-rule pauses) is dropped; /api/tutorial/ack no longer exists and
  // answers 404 like any unknown path.

  // Per-room chat: short gameplay notes only, capped at the last 10 messages.
  // Available while the room is up; cleared on rematch (fresh match).
  // Visual deck (Nov 29, 2026): the host chooses it in the waiting room.
  // Only a deck they have unlocked is accepted; the allowed list is
  // classic / stained-glass / hispania / americana. Locked once the game starts. Guests
  // never have their unlocks checked — they just receive room.cardDeck.
  if (method === 'POST' && p === '/api/room/deck') {
    return withRoom((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || viewer.isBot || viewer.id !== room.hostId) {
        return sendJson(res, 403, { error: 'only the host can choose the deck' });
      }
      if (room.started) return sendJson(res, 403, { error: 'the deck is locked once the game starts' });
      if (gameModes.isPoker(roomGameMode(room))) {
        room.cardDeck = 'classic';
        return sendJson(res, 200, { ok: true, cardDeck: 'classic', hispaniaBack: null });
      }
      if (!isCardDeck(body.deck)) return sendJson(res, 400, { error: 'invalid deck' });
      if (!unlockedDecksFor(viewer).includes(body.deck)) {
        return sendJson(res, 400, { error: 'deck not unlocked' });
      }
      room.cardDeck = body.deck;
      if (room.cardDeck === 'hispania') ensureHispaniaBack(room);
      return sendJson(res, 200, { ok: true, cardDeck: room.cardDeck, hispaniaBack: hispaniaBackView(room) });
    });
  }
  // Voice-call link (Nov 3, 2026; opened up Nov 28, 2026): any seated human
  // may set or change it in the waiting room or mid-game. Validated here
  // (https only, allow-listed call services, max 300 characters).
  if (method === 'POST' && p === '/api/room/voice') {
    return withRoom((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || viewer.isBot) return sendJson(res, 403, { error: 'only players can set the voice link' });
      const v = validateVoiceLink(body.url);
      if (v.error) return sendJson(res, 400, { error: v.error });
      room.voiceLink = v.url ? { url: v.url, host: v.host } : null;
      return sendJson(res, 200, { ok: true, voiceLink: room.voiceLink });
    });
  }
  if (method === 'POST' && p === '/api/room/chat') {
    return withRoom((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || viewer.isBot) return sendJson(res, 403, { error: 'only players can chat' });
      const text = String(body.text || '').trim().slice(0, 160);
      if (!text) return sendJson(res, 400, { error: 'empty message' });
      room.chat.push({ name: viewer.name, text, at: Date.now(), seatId: viewer.id, guest: isGuestSeat(viewer), handle: mentionHandleFor(viewer) });
      if (room.chat.length > 10) room.chat = room.chat.slice(-10);
      return sendJson(res, 200, { ok: true });
    });
  }

  // ---- Waiting room (Nov 29, 2026, Dannel) -------------------------------
  // Ready-up: each seated human taps Ready/Listo. When every seated human
  // (two or more; bots count as ready) is ready, the match starts right away,
  // the same as the host tapping Start. Otherwise the R40 60s countdown runs
  // on unchanged and starts the match at 0.
  if (method === 'POST' && p === '/api/room/ready') {
    return withRoom((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer) return sendJson(res, 403, { error: 'not in this room' });
      const r = lobbyRoom.setReady(room, viewer, body.ready !== false);
      if (r.error) return sendJson(res, r.status, { error: r.error });
      let started = false;
      if (r.allReady && room.pending && room.pending.type === 'fresh') {
        started = startFreshMatch(room) !== false && room.started;
      }
      return sendJson(res, 200, { ok: true, ready: r.ready, allReady: r.allReady, started });
    });
  }
  // Quick reactions: preset ids only (no free text), 1 per 2s per player.
  if (method === 'POST' && p === '/api/room/react') {
    return withRoom((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      const r = lobbyRoom.addReaction(room, viewer, String(body.reaction || ''));
      if (r.error) return sendJson(res, r.status, { error: r.error, retryInMs: r.retryInMs });
      return sendJson(res, 200, r);
    });
  }

  if (method === 'POST' && p === '/api/next-round') {
    return withRoomState((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || !roundEndHumans(room).includes(viewer.seat)) return sendJson(res, 403, { error: 'not your turn' });
      if (!continueRound(room)) return sendJson(res, 200, serialize(room, viewer.id)); // already moved on (double tap)
      return sendJson(res, 200, serialize(room, viewer.id));
    });
  }
  if (method === 'GET' && p === '/api/poker/me') {
    const me = requestAccount(req);
    if (!me) return sendJson(res, 200, { signedIn: false, tickets: null, leaderboard: pokerStore.top() });
    return sendJson(res, 200, { signedIn: true, ...accounts.pokerStatus(me.id), leaderboard: pokerStore.top() });
  }
  if (method === 'POST' && p === '/api/poker/act') {
    return withRoomState((body, room) => {
      if (!pokerRoom.isPokerRoom(room)) return sendJson(res, 400, { error: 'not Chin-Poquer' });
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer) return sendJson(res, 403, { error: 'not in this room' });
      let result;
      if (body.action === 'midraise') result = pokerRoom.applyMidRaise(room, viewer.seat, body.size);
      else result = pokerRoom.applyAction(room, viewer.seat, body);
      if (!result || !result.ok) return sendJson(res, 400, { error: (result && result.reason) || 'illegal action' });
      if (room.poker && room.poker.stage === 'showdown') pokerRoom.settleShowdownPause(room);
      runBotTurns(room);
      if (room.match && room.match.gameOver) pokerRoom.persistRun(room, accounts, pokerStore);
      return sendJson(res, 200, serialize(room, viewer.id));
    });
  }

  if (method === 'POST' && p === '/api/draw') {
    return withRoomState((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || room.state.turn !== viewer.seat || seatIsOut(room, viewer.seat)) return sendJson(res, 400, { error: 'not your turn' });
      if (pokerRoom.isPokerRoom(room) && !pokerRoom.canPlayCards(room)) return sendJson(res, 400, { error: 'betting first' });
      if (room.state.phase !== 'draw') return sendJson(res, 400, { error: 'not the draw phase' });
      const fromDiscard = body.from === 'discard';
      const r = fromDiscard ? turn.drawFromDiscard(room.state) : turn.drawFromStock(room.state);
      if (fromDiscard && r.ok) noteTakenDiscard(room, r.card);
      if (r.reshuffled) {
        room.lastReshuffle = Date.now();
        rotateHispaniaBack(room);
      }
      if (!r.ok) return sendJson(res, 400, { error: r.reason });
      steps.pushStep(room, { type: 'draw', seat: viewer.seat, from: fromDiscard ? 'discard' : 'stock', card: r.card });
      runBotTurns(room);
      return sendJson(res, 200, serialize(room, body.seat));
    });
  }

  // Close mode on/off for the seat whose discard turn it is (the "Closing…"
  // marker the other players see). Nothing about the hand is revealed.
  if (method === 'POST' && p === '/api/close-intent') {
    return withRoomState((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!body.closing) {
        if (viewer && room.closing && room.closing.seat === viewer.seat) room.closing = null;
        return sendJson(res, 200, { closingSeat: closingSeatOf(room) });
      }
      if (!viewer || room.state.turn !== viewer.seat) return sendJson(res, 400, { error: 'not your turn' });
      // Arranging is already a committed close. Don't clear the marker, and
      // don't reject the cosmetic "Closing…" ping the client sends.
      if (room.state.phase === 'arrange') return sendJson(res, 200, { closingSeat: closingSeatOf(room) });
      if (room.state.phase !== 'discard' || room.layoff) return sendJson(res, 400, { error: 'not the discard phase' });
      room.closing = { seat: viewer.seat, handKey: handKeyOf(room.state.hands[viewer.seat]), at: Date.now() };
      return sendJson(res, 200, { closingSeat: viewer.seat });
    });
  }

  if (method === 'POST' && p === '/api/discard') {
    return withRoomState((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || room.state.turn !== viewer.seat) return sendJson(res, 400, { error: 'not your turn' });
      if (pokerRoom.isPokerRoom(room) && !pokerRoom.canPlayCards(room)) return sendJson(res, 400, { error: 'betting first' });
      if (room.state.phase !== 'discard') return sendJson(res, 400, { error: 'not the discard phase' });
      const hand = room.state.hands[viewer.seat];
      const card = hand.find((c) => c.id === body.cardId);
      if (!card) return sendJson(res, 400, { error: 'you do not hold that card' });
      // Closing: the player declares their OWN melds (card ids, one array per
      // group) and the closing discard. The server judges exactly that
      // declaration: valid -> the round closes and those melds go on the table;
      // invalid -> a false close (R24: the hand is shown, play continues).
      let verdict = null;
      // Discard & close, with no meld list yet: the throw is legal only when the
      // other seven can close. The card hits the discard now and the close is
      // committed; arranging those seven is a later confirm.
      if (body.close && !Array.isArray(body.melds)) {
        const fivePoker = pokerRoom.isPokerRoom(room) && pokerRoom.handSizeOf(room) === 5;
        if (hand.length !== (fivePoker ? 6 : scoring.HAND_SIZE + 1)) return sendJson(res, 400, { error: 'draw a card before closing' });
        const kept = hand.filter((x) => x.id !== card.id);
        const modeNow = roomGameMode(room);
        const check = fivePoker ? poker.canCloseFive(kept) : scoring.canClose(kept, room.match.players[viewer.seat].total, modeNow);
        // Minus 10 never pre-checks: Close is always allowed, and a miss is a false close later.
        if (!check.ok && !gameModes.closeAlwaysAvailable(modeNow)) {
          return sendJson(res, 400, { error: 'throwing this card does not close' });
        }
        room.state.hands[viewer.seat] = kept;
        room.state.discard.push(card);
        room.state.lastDrawn = null;
        room.state.falseClose = room.state.falseClose && room.state.falseClose.seat === viewer.seat ? null : room.state.falseClose;
        room.state.closerIndex = viewer.seat;
        room.state.phase = 'arrange';
        room.closing = { seat: viewer.seat, handKey: handKeyOf(kept), at: Date.now() };
        steps.recordDiscard(room, viewer.seat, card, { ok: true });
        return sendJson(res, 200, serialize(room, body.seat));
      }
      if (body.close) {
        if (!Array.isArray(body.melds) || !body.melds.length || !body.melds.every(Array.isArray)) {
          return sendJson(res, 400, { error: 'lay out your combinations to close' });
        }
        const seen = new Set();
        const groups = [];
        for (const ids of body.melds) {
          const g = [];
          for (const id of ids) {
            if (id === card.id) return sendJson(res, 400, { error: 'the closing discard cannot be in a combination' });
            if (seen.has(id)) return sendJson(res, 400, { error: 'a card is in two combinations' });
            const c = hand.find((x) => x.id === id);
            if (!c) return sendJson(res, 400, { error: 'you do not hold that card' });
            seen.add(id);
            g.push(c);
          }
          groups.push(g);
        }
        const kept = hand.filter((x) => x.id !== card.id);
        verdict = (pokerRoom.isPokerRoom(room) && pokerRoom.handSizeOf(room) === 5)
          ? poker.validateFiveClose(kept, groups)
          : scoring.validateDeclaredClose(kept, groups, room.match.players[viewer.seat].total, roomGameMode(room));
      }
      syncTotals(room);
      const res2 = turn.discardCard(room.state, card, !!body.close, verdict);
      if (!res2.ok) return sendJson(res, 400, { error: res2.reason });
      if (res2.closed && verdict) room.pendingCloseChoice = verdict;
      steps.recordDiscard(room, viewer.seat, card, res2);
      runBotTurns(room);
      return sendJson(res, 200, serialize(room, body.seat));
    });
  }

  // The seven are already the hand and the close is committed. Confirm lays
  // those melds. A bad grouping does not reopen discard or Close.
  if (method === 'POST' && p === '/api/close-confirm') {
    return withRoomState((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer || room.state.turn !== viewer.seat || room.state.closerIndex !== viewer.seat) {
        return sendJson(res, 400, { error: 'not your turn' });
      }
      if (room.state.phase !== 'arrange') return sendJson(res, 400, { error: 'not arranging a close' });
      if (!Array.isArray(body.melds) || !body.melds.every(Array.isArray) || (!body.melds.length && !gameModes.falseCloseOnBadConfirm(roomGameMode(room)))) {
        return sendJson(res, 400, { error: 'lay out your combinations to close' });
      }
      const hand = room.state.hands[viewer.seat];
      const seen = new Set();
      let groups = [];
      for (const ids of body.melds) {
        const g = [];
        for (const id of ids) {
          if (seen.has(id)) return sendJson(res, 400, { error: 'a card is in two combinations' });
          const c = hand.find((x) => x.id === id);
          if (!c) return sendJson(res, 400, { error: 'you do not hold that card' });
          seen.add(id);
          g.push(c);
        }
        groups.push(g);
      }
      const modeNow = roomGameMode(room);
      const total = room.match.players[viewer.seat].total;
      let verdict = (pokerRoom.isPokerRoom(room) && pokerRoom.handSizeOf(room) === 5)
        ? poker.validateFiveClose(hand, groups)
        : scoring.validateDeclaredClose(hand, groups, total, modeNow);
      // Room UPON (Dec 28, 2026): Minus 10 Confirm can arrive with melds: []
      // even when the kept seven are a legal -10. An empty declaration is not
      // a laid-out miss: if the hand still closes, lay the engine's best split
      // (same as standInArrange). A wrong grouping the player did lay stays a
      // false close. Classic still 400s a bad confirm above.
      if (!verdict.ok && groups.length === 0 && gameModes.falseCloseOnBadConfirm(modeNow)) {
        const auto = engineCloseDeclaration(hand, total, modeNow);
        if (auto.verdict.ok) {
          groups = auto.groups;
          verdict = auto.verdict;
        }
      }
      if (!verdict.ok) {
        // Classic still refuses a bad grouping at confirm. Minus 10 and
        // Chinchon treat a miss as a false close: the discard already landed,
        // the hand is shown for the rest of the round, and play continues.
        if (!gameModes.falseCloseOnBadConfirm(modeNow)) return sendJson(res, 400, { error: verdict.reason });
        room.closing = null;
        room.pendingCloseChoice = null;
        room.state.falseClose = {
          seat: viewer.seat,
          hand: [...hand],
          reason: verdict.reason,
          untilRoundEnd: true,
        };
        room.state.closerIndex = null;
        room.state.phase = 'draw';
        room.state.turn = turn.nextActiveTurn(room.state);
        steps.pushStep(room, { type: 'falseClose', seat: viewer.seat, hand: [...hand] });
        runBotTurns(room);
        return sendJson(res, 200, serialize(room, body.seat));
      }
      room.pendingCloseChoice = verdict;
      room.closing = null;
      room.state.phase = 'closed';
      steps.pushStep(room, { type: 'close', seat: viewer.seat, melds: groups });
      beginLayoffForRoom(room);
      return sendJson(res, 200, serialize(room, body.seat));
    });
  }

  // ---- Slice 2: interactive lay-off -------------------------------------
  // All lay-off actions share: room must exist, a lay-off must be in progress,
  // and it must be the requesting human's turn. After a human acts, bots auto-
  // play their turns, and the round resolves when the lay-off is 'done'.

  function layoffGuard(body) {
    const room = rooms.get(body.code);
    if (!room) { sendJson(res, 404, { error: 'no such room' }); return { error: true }; }
    if (!room.layoff || room.layoff.phase !== 'layoff') {
      sendJson(res, 400, { error: 'no lay-off in progress' });
      return { error: true };
    }
    const viewer = room.players.find((pl) => pl.id === body.seat);
    if (!viewer) { sendJson(res, 404, { error: 'no such seat' }); return { error: true }; }
    if (expireSoloPause(room)) { sendJson(res, 410, { error: 'room expired', gone: true, code: body.code }); return { error: true }; }
    if (soloPauseActive(room)) { pausedActionReply(res); return { error: true }; }
    const sus = suspendedSeatReply(room, body.seat);
    if (sus) { sendJson(res, sus.status, sus.body); return { error: true }; }
    const cur = layoffInteractive.currentPlayer(room.layoff);
    if (cur !== viewer.seat) {
      sendJson(res, 400, { error: 'not your turn in the lay-off' });
      return { error: true };
    }
    return { room, viewer };
  }

  function afterLayoffAction(room, seat) {
    // Dec 15, 2026 (Dannel): laying your last card ends your lay-off turn and
    // counts you (an empty hand pays nothing), with nothing to press.
    const lo = room.layoff;
    const viewer = room.players.find((pl) => pl.id === seat);
    if (lo && lo.phase === 'layoff' && viewer && layoffInteractive.currentPlayer(lo) === viewer.seat
        && (lo.remaining[viewer.seat] || []).length === 0) {
      layoffInteractive.declareReady(lo);
      steps.pushStep(room, { type: 'ready', seat: viewer.seat, nextSeat: layoffInteractive.currentPlayer(lo) });
    }
    runBotLayoffTurns(room);
    if (room.layoff && room.layoff.phase === 'done') finishLayoff(room);
    return sendJson(res, 200, serialize(room, seat));
  }

  if (method === 'POST' && p === '/api/layoff/lay') {
    return readBody(req).then((body) => {
      const g = layoffGuard(body);
      if (g.error) return g.error;
      const cards = (body.cardIds || []).map((id) =>
        g.room.layoff.remaining[g.viewer.seat].find((c) => c.id === id)).filter(Boolean);
      const r = layoffInteractive.layMeld(g.room.layoff, cards);
      if (!r.ok) return sendJson(res, 400, { error: r.reason });
      steps.pushStep(g.room, { type: 'lay', seat: g.viewer.seat, cards });
      return afterLayoffAction(g.room, body.seat);
    });
  }

  if (method === 'POST' && p === '/api/layoff/attach') {
    return readBody(req).then((body) => {
      const g = layoffGuard(body);
      if (g.error) return g.error;
      const card = g.room.layoff.remaining[g.viewer.seat].find((c) => c.id === body.cardId);
      if (!card) return sendJson(res, 400, { error: 'you do not hold that card' });
      const r = layoffInteractive.attachCard(g.room.layoff, card, body.meldIndex);
      if (!r.ok) return sendJson(res, 400, { error: r.reason });
      steps.pushStep(g.room, { type: 'attach', seat: g.viewer.seat, card, meldIndex: body.meldIndex });
      return afterLayoffAction(g.room, body.seat);
    });
  }

  if (method === 'POST' && p === '/api/layoff/ready') {
    return readBody(req).then((body) => {
      const g = layoffGuard(body);
      if (g.error) return g.error;
      const r = layoffInteractive.declareReady(g.room.layoff);
      if (!r.ok) return sendJson(res, 400, { error: r.reason });
      steps.pushStep(g.room, { type: 'ready', seat: g.viewer.seat, nextSeat: layoffInteractive.currentPlayer(g.room.layoff) });
      return afterLayoffAction(g.room, body.seat);
    });
  }

  // Pass: end your turn WITHOUT being counted. You stay in the lay-off rotation,
  // so a card that does not fit yet may still fit once someone else lays theirs.
  if (method === 'POST' && p === '/api/layoff/pass') {
    return readBody(req).then((body) => {
      const g = layoffGuard(body);
      if (g.error) return g.error;
      const r = layoffInteractive.passTurn(g.room.layoff);
      if (!r.ok) return sendJson(res, 400, { error: r.reason });
      steps.pushStep(g.room, { type: 'pass', seat: g.viewer.seat, nextSeat: layoffInteractive.currentPlayer(g.room.layoff) });
      return afterLayoffAction(g.room, body.seat);
    });
  }

  // Test-only hook: put chosen cards into a seat's hand so end-to-end tests can
  // reach a close on demand. It only exists when the server is started with
  // CHINCHON_TEST_HOOKS=1; production never sets it, so there it is a 404.
  if (method === 'POST' && p === '/api/test/rig' && process.env.CHINCHON_TEST_HOOKS === '1') {
    return withRoomState((body, room) => {
      const viewer = room.players.find((pl) => pl.id === body.seat);
      if (!viewer) return sendJson(res, 404, { error: 'no such seat' });
      const ok = rigHand(room.state, viewer.seat, body.cardIds || []);
      if (!ok) return sendJson(res, 400, { error: 'could not rig that hand' });
      return sendJson(res, 200, serialize(room, body.seat));
    });
  }

  return sendJson(res, 404, { error: 'unknown api route' });
}

const PROMO_MSGS = {
  invalid: { en: 'Invalid promo code.', es: 'Código no válido.' },
  disabled: { en: 'This promo code is disabled.', es: 'Este código está desactivado.' },
  'already-redeemed': { en: 'You already redeemed this code.', es: 'Ya canjeaste este código.' },
  'not-signed-in': { en: 'Sign in to redeem a promo code.', es: 'Inicia sesión para canjear un código promocional.' },
  'coins-off': { en: 'Coins are off.', es: 'Las monedas están desactivadas.' },
  'code-used': { en: 'That code has already been used.', es: 'Ese codigo ya se uso.' },
  'already-full-access': { en: 'Your account already has full access.', es: 'Tu cuenta ya tiene acceso completo.' },
  'too-many-tries': { en: 'Too many tries. Please wait a few minutes.', es: 'Demasiados intentos. Espera unos minutos.' },
  'invalid-code': { en: 'That code is not valid.', es: 'Ese codigo no es valido.' },
};

const FULL_ACCESS_UNLOCKED = {
  en: 'Full access unlocked. Every deck, back, table and extra is yours.',
  es: 'Acceso total desbloqueado. Todas las barajas, dorsos, mesas y extras son tuyos.',
};

function promoError(error, extra = {}) {
  const message = PROMO_MSGS[error] || PROMO_MSGS.invalid;
  return { ok: false, error, code: error, message, ...extra };
}

function requestIp(req) {
  return String((req && req.headers && req.headers['x-forwarded-for']) || (req && req.socket && req.socket.remoteAddress) || '').split(',')[0].trim();
}

function knownCoinPromo(rawCode) {
  return !!(promoCodes.get(rawCode));
}

// Credit a promo once per account. Welcome coins are granted separately and
// stay unchanged. The redeemed code is stored on the account.
function redeemCoinPromoForAccount(account, rawCode) {
  if (!account) return promoError('not-signed-in');
  if (!coinsEnabled()) return promoError('coins-off');
  const looked = promoCodes.lookupForRedeem(rawCode);
  if (looked.error === 'disabled') return promoError('disabled', { promo: looked.code });
  if (looked.error) return promoError('invalid');
  const promo = looked.promo;
  if (accounts.hasRedeemedPromo(account.id, promo.code)) {
    return promoError('already-redeemed', { promo: promo.code, balance: coins.balance(account.id) });
  }
  let credited;
  try {
    credited = coins.creditPromo(account.id, promo.coins, promo.code);
  } catch (e) {
    console.error('[promo] credit failed:', e && e.message);
    return promoError('invalid');
  }
  if (!credited || !credited.ok) return promoError('invalid');
  accounts.recordPromoRedemption(account.id, promo.code);
  if (!credited.duplicate) promoCodes.noteUse(promo.code);
  return {
    ok: true,
    kind: 'promo',
    code: promo.code,
    coins: promo.coins,
    granted: credited.duplicate ? 0 : promo.coins,
    balance: coins.balance(account.id),
    duplicate: !!credited.duplicate,
    message: {
      en: `+${promo.coins} coins added!`,
      es: `¡+${promo.coins} monedas añadidas!`,
    },
  };
}

function redeemAccessCodeForPromo(account, rawCode, ip) {
  const access = accounts.redeemAccessCode(account.id, rawCode, ip);
  if (access.ok) {
    return {
      ok: true,
      kind: 'access-code',
      fullAccess: true,
      message: { ...FULL_ACCESS_UNLOCKED },
    };
  }
  if (access.error === 'invalid-code') return promoError('invalid');
  if (access.error === 'not-signed-in') return promoError('not-signed-in');
  return promoError(access.error || 'invalid');
}

// Coin promo first; if the code is not a known coin promo, try a family
// full-access code so Sign-in / Shop promo boxes accept ESTEBAN as well as UP200.
function redeemPromoForAccount(account, rawCode, ip = '') {
  if (!account) return promoError('not-signed-in');
  if (knownCoinPromo(rawCode)) return redeemCoinPromoForAccount(account, rawCode);
  return redeemAccessCodeForPromo(account, rawCode, ip);
}

function promoStatus(result) {
  if (result.ok) return 200;
  if (result.error === 'not-signed-in') return 401;
  if (result.error === 'already-redeemed' || result.error === 'code-used' || result.error === 'already-full-access') return 409;
  if (result.error === 'too-many-tries') return 429;
  if (result.error === 'coins-off') return 404;
  return 400;
}

function handlePromoApi(req, res, p, method) {
  if (p === '/api/promo/redeem' && method === 'POST') {
    return readBody(req).then((body) => {
      const me = requestAccount(req);
      if (!me) return sendJson(res, 401, promoError('not-signed-in'));
      const result = redeemPromoForAccount(me, body.code != null ? body.code : body.promo, requestIp(req));
      return sendJson(res, promoStatus(result), result.ok
        ? { ...result, coinsBalance: result.balance }
        : result);
    });
  }
  if (p === '/api/admin/promo-codes' || p.startsWith('/api/admin/promo-codes/')) {
    const owner = announcementOwner(req, res);
    if (!owner) return;
    if (method === 'GET' && p === '/api/admin/promo-codes') {
      return sendJson(res, 200, { ok: true, codes: promoCodes.list() });
    }
    if (method === 'POST' && p === '/api/admin/promo-codes') {
      return readBody(req).then((body) => {
        const added = promoCodes.add(body);
        if (added.error === 'exists') return sendJson(res, 409, { error: 'exists', code: 'exists' });
        if (added.error) return sendJson(res, 400, { error: added.error, code: added.error });
        return sendJson(res, 200, added);
      });
    }
    if (method === 'PATCH' && p === '/api/admin/promo-codes') {
      return readBody(req).then((body) => {
        const updated = promoCodes.update(body.code, body);
        if (updated.error === 'missing') return sendJson(res, 404, { error: 'missing', code: 'missing' });
        if (updated.error) return sendJson(res, 400, { error: updated.error, code: updated.error });
        return sendJson(res, 200, updated);
      });
    }
    if (method === 'DELETE' && p === '/api/admin/promo-codes') {
      return readBody(req).then((body) => {
        const removed = promoCodes.remove(body.code);
        if (removed.error === 'missing') return sendJson(res, 404, { error: 'missing', code: 'missing' });
        if (removed.error) return sendJson(res, 400, { error: removed.error, code: removed.error });
        return sendJson(res, 200, removed);
      });
    }
    return sendJson(res, 405, { error: 'method not allowed' });
  }
  return sendJson(res, 404, { error: 'unknown api route' });
}

function announcementOwner(req, res) {
  const me = requestAccount(req);
  if (!me) {
    sendJson(res, 401, { error: 'sign in required', code: 'auth' });
    return null;
  }
  if (!accounts.isAdminAccount(me.id)) {
    sendJson(res, 403, { error: 'forbidden', code: 'owner-only' });
    return null;
  }
  return me;
}

function bothSides(body) {
  const en = announcementsMod.clipText(body && body.en);
  const es = announcementsMod.clipText(body && body.es);
  return en && es ? { en, es } : null;
}

async function bilingualFromBody(body) {
  const pair = bothSides(body);
  const hint = body && body.lang === 'es' ? 'es' : 'en';
  if (pair) {
    const sourceLang = body.lang === 'es' || body.lang === 'en'
      ? body.lang
      : translateMod.detectLanguage(pair.en || pair.es, hint);
    return { ...pair, sourceLang, translated: true };
  }
  const text = announcementsMod.clipText(body && (body.text || body.en || body.es));
  if (!text) return { error: 'empty' };
  const sourceLang = body.lang === 'es' || body.lang === 'en'
    ? body.lang
    : translateMod.detectLanguage(text, hint);
  const result = await translateMod.translateNotice(text, {
    hint,
    sourceLang,
    fetchImpl: translateFetch,
  });
  return {
    en: announcementsMod.clipText(result.en),
    es: announcementsMod.clipText(result.es),
    sourceLang: result.sourceLang,
    translated: !!result.translated,
  };
}

async function handleAnnouncements(req, res, method, body) {
  if (!announcementOwner(req, res)) return;
  body = body || {};

  if (method === 'POST') {
    if (announcements.list().length >= announcementsMod.MAX_ITEMS) {
      return sendJson(res, 400, { error: 'full', code: 'full', max: announcementsMod.MAX_ITEMS });
    }
    const built = await bilingualFromBody(body);
    if (built.error) return sendJson(res, 400, { error: 'empty', code: 'empty' });
    const added = announcements.add(built);
    if (added.error === 'full') return sendJson(res, 400, { error: 'full', code: 'full', max: announcementsMod.MAX_ITEMS });
    if (added.error === 'empty') return sendJson(res, 400, { error: 'empty', code: 'empty' });
    if (added.error) return sendJson(res, 500, { error: added.error });
    lobby.rev++;
    return sendJson(res, 200, { ok: true, item: added.item, items: added.items, translated: built.translated });
  }

  if (method === 'PUT') {
    if (Array.isArray(body.items)) {
      const replaced = announcements.replace(body.items);
      if (replaced.error) return sendJson(res, 400, { error: replaced.error });
      lobby.rev++;
      return sendJson(res, 200, { ok: true, items: replaced.items, translated: true });
    }
    const id = String(body.id || '');
    if (!id) return sendJson(res, 400, { error: 'id required', code: 'id' });
    const current = announcements.list().find((it) => it.id === id);
    if (!current) return sendJson(res, 404, { error: 'missing', code: 'missing' });
    const pair = bothSides(body);
    let built;
    if (pair) {
      built = {
        ...pair,
        sourceLang: body.lang === 'es' || body.lang === 'en' ? body.lang : current.sourceLang,
        translated: true,
      };
    } else if (body.en != null || body.es != null) {
      built = {
        en: announcementsMod.clipText(body.en != null ? body.en : current.en),
        es: announcementsMod.clipText(body.es != null ? body.es : current.es),
        sourceLang: current.sourceLang,
        translated: true,
      };
      if (!built.en && !built.es) return sendJson(res, 400, { error: 'empty', code: 'empty' });
    } else {
      built = await bilingualFromBody(body);
      if (built.error) return sendJson(res, 400, { error: 'empty', code: 'empty' });
    }
    const updated = announcements.update(id, built);
    if (updated.error === 'missing') return sendJson(res, 404, { error: 'missing', code: 'missing' });
    if (updated.error === 'empty') return sendJson(res, 400, { error: 'empty', code: 'empty' });
    if (updated.error) return sendJson(res, 500, { error: updated.error });
    lobby.rev++;
    return sendJson(res, 200, { ok: true, item: updated.item, items: updated.items, translated: built.translated });
  }

  if (method === 'DELETE') {
    if (body.all === true) {
      const cleared = announcements.clear();
      if (cleared.error) return sendJson(res, 500, { error: cleared.error });
      lobby.rev++;
      return sendJson(res, 200, { ok: true, items: [] });
    }
    const id = String(body.id || '');
    if (!id) return sendJson(res, 400, { error: 'id required', code: 'id' });
    const removed = announcements.remove(id);
    if (removed.error === 'missing') return sendJson(res, 404, { error: 'missing', code: 'missing' });
    if (removed.error) return sendJson(res, 500, { error: removed.error });
    lobby.rev++;
    return sendJson(res, 200, { ok: true, items: removed.items });
  }

  return sendJson(res, 405, { error: 'method not allowed' });
}

function createServer() {
  const srv = http.createServer((req, res) => {
    applySecurityHeaders(req, res);
    // Dec 2, 2026: a path starting with '//' (e.g. from the playchinchon.com
    // redirect) made new URL() throw and crashed the whole server. Collapse
    // leading slashes, and answer 400 for anything still unparseable.
    let url;
    try {
      url = new URL(String(req.url || '/').replace(/^\/{2,}/, '/'), 'http://localhost');
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      return res.end('bad request');
    }
    try {
      visitors.record({ method: req.method, path: url.pathname, userAgent: req.headers['user-agent'], ip: visitorsMod.clientIp(req) });
    } catch { /* counting must never break a request */ }
    const wwwTo = publicPages.wwwRedirectLocation(req.headers.host, url.pathname, url.search);
    if (wwwTo) {
      res.writeHead(301, { Location: wwwTo, 'Cache-Control': 'no-cache' });
      return res.end();
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (url.pathname === '/es') {
        res.writeHead(301, { Location: '/es/' + url.search, 'Cache-Control': 'no-cache' });
        return res.end();
      }
      if (url.pathname === '/rules/') {
        res.writeHead(301, { Location: '/rules' + url.search, 'Cache-Control': 'no-cache' });
        return res.end();
      }
      if (url.pathname === '/robots.txt') {
        const body = publicPages.robotsTxt();
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end(req.method === 'HEAD' ? undefined : body);
      }
      if (url.pathname === '/sitemap.xml') {
        const body = publicPages.sitemapXml();
        res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end(req.method === 'HEAD' ? undefined : body);
      }
      const pageLang = url.searchParams.get('lang') === 'es' ? 'es' : 'en';
      const publicHtml = publicPages.renderPublicPage(url.pathname, pageLang);
      if (publicHtml) {
        return sendHtml(req, res, 200, publicHtml);
      }
    }
    if (url.pathname.startsWith('/api/')) {
      noteStateChange(req.method === 'POST');
      // One bad request must never take the server (and every match) down: a
      // throw or rejected promise inside a handler answers 500 (or 413 for an
      // oversized body) and is logged, and the process keeps running.
      return Promise.resolve()
        .then(() => handleApi(req, res, url))
        .catch((e) => {
          const status = (e && e.status) || 500;
          if (status === 500) console.error('API error', req.method, url.pathname, e && e.stack ? e.stack : e);
          if (!res.headersSent) sendJson(res, status, { error: status === 413 ? 'request body too large' : 'server error' });
          else res.end();
        });
    }
    // Serve static files from public/. /rules is a crawlable public page
    // (src/public-pages.js); / and /es/ serve the game.
    const spanishHome = url.pathname === '/es/';
    let rel = url.pathname === '/' || spanishHome ? '/index.html' : url.pathname;
    const filePath = path.join(PUBLIC_DIR, path.normalize(rel));
    if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('forbidden'); }
    fs.readFile(filePath, (err, data) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      // Cache-bust: derive a version from asset mtimes so every edit to
      // app.js/style.css forces browsers to refetch (no manual hard-refresh).
      const ver = assetVersion();
      if (path.extname(filePath) === '.html') {
        let html = data.toString();
        html = html.replace('/app.js"', `/app.js?v=${ver}"`);
        html = html.replace('/sound.js"', `/sound.js?v=${ver}"`);
        html = html.replace('/deck-levels.js"', `/deck-levels.js?v=${ver}"`);
        html = html.replace('/legal.js"', `/legal.js?v=${ver}"`);
        html = html.replace('/style.css"', `/style.css?v=${ver}"`);
        if (rel === '/index.html') html = publicPages.applyGameHead(html, spanishHome ? 'es' : 'en');
        return sendHtml(req, res, 200, html);
      }
      // JS/CSS (and other assets): never let the browser cache them, so a
      // redeploy always reaches players without a manual hard-refresh.
      // (The ?v=mtime bust helps, but without no-cache some browsers/proxies
      // still serve a stale copy by URL.)
      // Audio (.m4a) also needs Accept-Ranges + 206 so iPhone Safari will play.
      sendPublicFile(req, res, filePath, data);
    });
  });
  const sweepTimer = setInterval(() => { runCleanup(); accounts.sweep(); suspensions.sweep(); }, CLEANUP.SWEEP_INTERVAL_MS);
  const clockTimer = setInterval(() => { sweepTurnClocks(); }, TURN_CLOCK_TICK_MS);
  if (clockTimer.unref) clockTimer.unref();
  srv.on('close', () => { clearInterval(sweepTimer); clearInterval(clockTimer); });
  return srv;
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  const restored = loadRooms();
  if (accounts.file) console.log(`Accounts ${accounts.file}: ${accounts.load() ? 'restored' : 'new'}`);
  if (announcements.file) console.log(`Announcements ${announcements.file}: ${announcements.load() ? 'restored' : 'new'}`);
  if (promoCodes.file) console.log(`Promo codes ${promoCodes.file}: ${promoCodes.load() ? 'restored' : 'new'}`);
  if (playerOfMonth.file) console.log(`Player of the Month ${playerOfMonth.file}: ${playerOfMonth.load() ? 'restored' : 'new'}`);
  else promoCodes.load();
  if (suspensions.file) console.log(`Suspensions ${suspensions.file}: ${suspensions.load() ? 'restored' : 'none yet'}`);
  else console.warn('Accounts: no CHINCHON_STATE_FILE / CHINCHON_ACCOUNTS_FILE, so accounts live in memory only (lost on restart).');
  console.log(`Sign-in mail: ${mailer.name}`);
  if (coins) console.log(`Coins ${coins.file}: on; buying packs ${buyEnabled() ? (stripeMod.isLiveKey(stripeKey()) ? 'LIVE' : 'test mode') : 'off (no STRIPE_SECRET_KEY)'}`);
  else console.log(`Coins: off (${COINS_ON ? 'node:sqlite unavailable, Node 24 needed' : 'CHINCHON_COINS=off'})`);
  // Daily backups of the volume (coins.db + accounts.json), newest 30 kept.
  if (STATE_FILE || process.env.CHINCHON_BACKUP_DIR) {
    const dir = process.env.CHINCHON_BACKUP_DIR || path.join(path.dirname(STATE_FILE), 'backups');
    backupsMod.scheduleBackups({ dir, coins: coins && coins.file !== ':memory:' ? coins : null, accountsFile: accounts.file, extraFiles: [suspensions.file, announcements.file, promoCodes.file, playerOfMonth.file, pokerStore.file].filter(Boolean), extraDirs: [playerPhotos.dir].filter(Boolean) });
  }
  if (visitors.file) console.log(`Visitor counter ${visitors.file}: ${visitors.load() ? 'restored' : 'new'}`);
  if (STATE_FILE) console.log(`State file ${STATE_FILE}: restored ${restored} room(s), ${lobby.members.size} lobby member(s)`);
  const boot = runCleanup();
  if (STATE_FILE) console.log(`Cleanup at boot: ${boot.rooms.length} stale room(s), ${boot.seats} departed seat(s), ${boot.lobby} idle lobby member(s) removed`);
  startPersistence();
  const srv = createServer();
  let shuttingDown = false;
  const shutdown = (sig) => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (STATE_FILE) console.log(`${sig}: saving state, saved=${safeSave()}`);
    visitors.save();
    if (coins) coins.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  srv.listen(PORT, () => {
    console.log(`Chinchon server on http://localhost:${PORT}`);
  });
}

module.exports = { createServer, rooms, _internals: { guidedSessions, guidedSweep, GUIDED_TTL_MS, continueRound, finishLayoff, beginLayoffForRoom, seatHandCount, roomChatEnabled, createRoom, runBotTurns, maybeRedeal, serialize, sweepRooms, sweepLobby, sweepLobbyChat, runCleanup, CLEANUP, SOLO_PAUSE_MS, soloPauseActive, pausedSoloFor, humanSeats, verifySeatClaim, applySeatClaim, evaluateStandIn, evaluateWaiting, DROPPED_MS, STANDIN_WAIT_MS, lobbyRef: lobby, lobbyTable, quickPlay, shuffledPlay, pruneTable, saveRooms, loadRooms, snapshot, activitySummary, visitors, cardDeckOf, isCardDeck, unlockedDecksFor, requestedDeckForNewHost, CARD_DECKS, DEFAULT_CARD_DECK, DEFAULT_UNLOCKED_DECKS, HISPANIA_BACKS, hispaniaBackOf, nextHispaniaBack, hispaniaBackView, ensureHispaniaBack, rotateHispaniaBack, accounts, suspensions, announcements, promoCodes, translate: translateMod, setTranslateFetch: (fn) => { translateFetch = typeof fn === 'function' ? fn : ((...args) => globalThis.fetch(...args)); }, setQuickPlayNow, isOwnerAccount, enforceSuspension, suspensionRoutes, coinsRef: () => coins, coinsEnabled, canHostBigFor, canHostSmokingBreak, expireTurnClock, sweepTurnClocks, syncTurnClock, armTurnClock, turnClockView, hostLimits, buyEnabled, coinRoutes, mailer, awardMatchXp, playerOfMonth, playerPhotos, watchingCount, STANDIN_XP_ROUNDS, countStandInRounds, lostXpToStandIn, startStandIn, SESSION_COOKIE, isReservedName, FAMILY_BOTS, botRecords, botOptsFor, rollRoomBotMoods, pickFamilyBots } };
