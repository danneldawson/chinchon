'use strict';
// "Up for a game" lobby table (R49, Dec 4, 2026, Dannel). Pure helpers, no I/O,
// so the server stays the only authority and tests can drive them.
//
// One table for the whole lobby. A player taps once to put their existing name
// on it (account name, or the guest name they entered to join the lobby) and
// taps once to take it off. The FIRST name is the host. Up to 7 names (R9).
// The host presses Start with 2 or more names; everyone on the table is seated
// in one multi room and the game is dealt at once. The table then clears.
//
// The table stores only identities (lobby tokens, in tap order); names are read
// from the lobby members at view time, so a name can never go stale.

const MAX_SEATS = 7;           // R9: 2 to 7 players
const MIN_TO_START = 2;        // the host cannot start alone
// The lobby polls every 2s, so 30s of silence is a closed tab, a phone that
// went to sleep, or a player who walked off to another screen.
const STALE_MS = 30 * 1000;

function createTable() {
  return { entries: [] }; // [{ token, accountId }] in tap order
}

function indexOf(table, token) {
  return table.entries.findIndex((e) => e.token === token);
}

// Put a player on the table. Idempotent: tapping twice never doubles a name.
function join(table, token, accountId) {
  if (!token) return { error: 'no-token', status: 400 };
  if (indexOf(table, token) >= 0) return { ok: true, already: true };
  if (table.entries.length >= MAX_SEATS) return { error: 'full', status: 409 };
  table.entries.push({ token, accountId: accountId || null });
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

// What every lobby poll carries about the table, for one viewer.
function view(table, members, viewerToken) {
  const names = table.entries.map((e, i) => {
    const m = members.get(e.token);
    return { name: m ? m.name : '?', isHost: i === 0, isYou: e.token === viewerToken };
  });
  const onTable = indexOf(table, viewerToken) >= 0;
  return {
    names,
    count: names.length,
    max: MAX_SEATS,
    min: MIN_TO_START,
    full: names.length >= MAX_SEATS,
    youOn: onTable,
    youHost: onTable && hostToken(table) === viewerToken,
  };
}

// Start: empties the table and hands back who sat down, in table order.
function takeAll(table) {
  const all = table.entries.slice();
  table.entries = [];
  return all;
}

module.exports = { MAX_SEATS, MIN_TO_START, STALE_MS, createTable, join, leave, prune, hostToken, canStart, view, takeAll };
