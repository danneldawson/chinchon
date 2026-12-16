'use strict';
// Lobby sign-up tables (R49, Dec 4, 2026; four tables and auto-start R50,
// Dec 13, 2026, Dannel). Pure helpers, no I/O, so the server stays the only
// authority and tests can drive them.
//
// R49: one table. R50: the lobby has FOUR tables, holding at most 7, 6, 5 and
// 4 players; R54 (Dec 13) made the last one a free 2-seat table and the 7, 6
// and 5 seat tables need the live host unlock. A player taps once to put their existing name on a table (account
// name, or the guest name they entered to join the lobby) and taps once to
// take it off. A player sits at ONE table at a time: tapping another table
// moves them. The FIRST name on a table is its host.
//
// A table deals by itself the moment it is full (its capacity is its number),
// and the host can still press Start earlier with 2 or more names (R49). Either
// way everyone on the table is seated in one multi room and the game is dealt
// at once, and that table clears for a new group.
//
// The tables store only identities (lobby tokens, in tap order); names are read
// from the lobby members at view time, so a name can never go stale.

const MAX_SEATS = 7;           // R9: 2 to 7 players
const MIN_TO_START = 2;        // the host cannot start alone
// R50 (7, 6, 5, 4), then R54 (Dec 13): the free table seats 2; later on Dec 13 Dannel put the
// free 2-seat table first: 2, 7, 6, 5. Tables are found by their size (their id), never by position.
// Dec 15, 2026 (Dannel): six tables. The 2, 3 and 4 seat tables are free; 7, 6 and 5 need Live Host.
const TABLE_CAPS = [2, 3, 4, 7, 6, 5];
// The table a join with no table named goes to (R49 behaviour: the 7-table), whatever the order.
const DEFAULT_TABLE = 7;
const { tableNeedsUnlock } = require('./host-limits');
// How often the lobby page polls (milliseconds). The page uses the same
// numbers (public/app.js; a test keeps them equal). A seated player polls
// fast so the hand-off into a dealt game feels instant; everyone else polls
// slowly because nothing they are waiting for is time-critical.
const POLL_SEATED_MS = 2000;
const POLL_IDLE_MS = 4000;
const POLL_HIDDEN_MS = 10000;
// A seated player polls every POLL_SEATED_MS, so 30s of silence (15 missed
// polls) is a closed tab, a phone that went to sleep, or a player who walked
// off to another screen. Only seated players are pruned, and they always poll
// fast, so the slow idle rates can never get a seated name pruned.
const STALE_MS = 30 * 1000;

function createTable(cap = MAX_SEATS) {
  return { cap, entries: [] }; // [{ token, accountId, deck }] in tap order
}

function capOf(table) {
  return table.cap || MAX_SEATS;
}

function indexOf(table, token) {
  return table.entries.findIndex((e) => e.token === token);
}

// Put a player on one table. Idempotent: tapping twice never doubles a name.
function join(table, token, accountId, deck) {
  if (!token) return { error: 'no-token', status: 400 };
  if (indexOf(table, token) >= 0) return { ok: true, already: true };
  if (table.entries.length >= capOf(table)) return { error: 'full', status: 409 };
  table.entries.push({ token, accountId: accountId || null, ...(deck ? { deck } : {}) });
  return { ok: true, already: false };
}

// Take a player off. Removing the host promotes the next name, because the
// host is simply whoever is first.
function leave(table, token) {
  const i = indexOf(table, token);
  if (i < 0) return { ok: true, was: false };
  table.entries.splice(i, 1);
  return { ok: true, was: true };
}

// Drop anyone who is not really here any more. `members` is the lobby's
// Map(token -> { lastSeen, at }); `busy(token)` says the player now sits in a
// live room. Returns the tokens removed.
function prune(table, members, now, busy, staleMs = STALE_MS) {
  const gone = [];
  table.entries = table.entries.filter((e) => {
    const m = members.get(e.token);
    const last = m ? (m.lastSeen || m.at || 0) : 0;
    const keep = !!m && now - last <= staleMs && !(busy && busy(e.token));
    if (!keep) gone.push(e.token);
    return keep;
  });
  return gone;
}

function hostToken(table) {
  return table.entries.length ? table.entries[0].token : null;
}

function canStart(table, token) {
  if (!token || hostToken(table) !== token) return { error: 'only the host can start', status: 403 };
  if (table.entries.length < MIN_TO_START) return { error: 'need 2 or more players to start', status: 400 };
  return { ok: true };
}

// What every lobby poll carries about one table, for one viewer.
function view(table, members, viewerToken, opts = {}) {
  const cap = capOf(table);
  const names = table.entries.map((e, i) => {
    const m = members.get(e.token);
    // R59: guests carry a flag; the client adds "Guest"/"Invitado".
    return { name: m ? m.name : '?', isHost: i === 0, isYou: e.token === viewerToken, ...(m && !m.accountId && m.guest !== false ? { guest: true } : {}) };
  });
  const onTable = indexOf(table, viewerToken) >= 0;
  return {
    id: cap,
    names,
    count: names.length,
    max: cap,
    min: MIN_TO_START,
    full: names.length >= cap,
    youOn: onTable,
    youHost: onTable && hostToken(table) === viewerToken,
    // R54: tables over the free size need the live host unlock (the key is
    // only there for a viewer without it).
    ...(opts.canBig === false && tableNeedsUnlock(cap) ? { locked: true } : {}),
  };
}

// Start: empties the table and hands back who sat down, in table order.
function takeAll(table) {
  const all = table.entries.slice();
  table.entries = [];
  return all;
}

// ---- R50: the four tables together ------------------------------------

function createBoard(caps = TABLE_CAPS) {
  return { tables: caps.map((c) => createTable(c)) };
}

function tableByCap(board, cap) {
  const n = Number(cap);
  return board.tables.find((t) => t.cap === n) || null;
}

// The table this player is sitting at, or null.
function tableOf(board, token) {
  if (!token) return null;
  return board.tables.find((t) => indexOf(t, token) >= 0) || null;
}

// Sit at table `cap`. If the player is at another table they move (the other
// seat is freed). If this seat is the last one, the table is taken in the same
// step and handed back as `filled` (R50 auto-start): the caller deals it with no
// await in between, so a table can never double-start or over-fill, and the
// next tap finds an empty table. A full table never displaces anyone.
// opts.canBig === false (R54): this player has no live host unlock, so the
// 7, 6 and 5 seat tables refuse them. Leaving it out means no gating.
function boardJoin(board, cap, token, accountId, deck, opts = {}) {
  if (!token) return { error: 'no-token', status: 400 };
  const table = tableByCap(board, cap);
  if (!table) return { error: 'no such table', status: 400, code: 'no-table' };
  if (indexOf(table, token) >= 0) return { ok: true, already: true, table };
  if (tableNeedsUnlock(table.cap) && opts.canBig === false) return { error: 'needs the live host unlock', status: 403, code: 'needs-live-host' };
  if (table.entries.length >= capOf(table)) return { error: 'full', status: 409 };
  let moved = false;
  for (const other of board.tables) {
    if (other !== table && leave(other, token).was) moved = true;
  }
  table.entries.push({ token, accountId: accountId || null, ...(deck ? { deck } : {}) });
  const out = { ok: true, already: false, moved, table };
  if (table.entries.length >= capOf(table)) out.filled = takeAll(table);
  return out;
}

function boardLeave(board, token) {
  let was = false;
  for (const t of board.tables) if (leave(t, token).was) was = true;
  return { ok: true, was };
}

function boardPrune(board, members, now, busy, staleMs = STALE_MS) {
  const gone = [];
  for (const t of board.tables) gone.push(...prune(t, members, now, busy, staleMs));
  return gone;
}

// Manual Start (R49, kept): the host of the table the player sits at, 2+ names.
function boardCanStart(board, token) {
  const table = tableOf(board, token);
  if (!table) return { error: 'only the host can start', status: 403 };
  const r = canStart(table, token);
  return r.ok ? { ok: true, table } : r;
}

function boardView(board, members, viewerToken, opts = {}) {
  const on = tableOf(board, viewerToken);
  return {
    tables: board.tables.map((t) => view(t, members, viewerToken, opts)),
    youTable: on ? capOf(on) : null,
  };
}

// A short string that changes whenever who-sits-where changes (used by the
// server to tell a poller nothing changed).
function boardSignature(board) {
  return board.tables.map((t) => capOf(t) + ':' + t.entries.map((e) => e.token).join(',')).join('|');
}

module.exports = {
  MAX_SEATS, MIN_TO_START, STALE_MS, TABLE_CAPS, DEFAULT_TABLE, POLL_SEATED_MS, POLL_IDLE_MS, POLL_HIDDEN_MS,
  createTable, join, leave, prune, hostToken, canStart, view, takeAll,
  createBoard, tableByCap, tableOf, boardJoin, boardLeave, boardPrune, boardCanStart, boardView, boardSignature,
};
