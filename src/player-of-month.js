'use strict';

// Player of the Month standings (Jan 1, 2027).
// Lifetime XP lives on the account, and CHINCHON_TEST_LEVELS only changes the
// displayed level through effXp. Neither is a monthly play total, so this
// module records real XP deltas from finished matches (and Red Table abandon
// penalties) per account per Pacific calendar month, then ranks that month.

const fs = require('fs');
const path = require('path');
const { accountsFileFromEnv } = require('./accounts');
const { CONFIG, isExcludedAccountId } = require('./player-of-month-config');

const FILE_VERSION = 1;
const SEEN_CAP = 8000;

function monthKey(ms, timeZone = CONFIG.timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date(ms));
  const year = parts.find((p) => p.type === 'year').value;
  const month = parts.find((p) => p.type === 'month').value;
  return `${year}-${month}`;
}

function monthStartMs(key, timeZone = CONFIG.timeZone) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
  if (!m) return 0;
  const year = Number(m[1]);
  const month = Number(m[2]);
  let lo = Date.UTC(year, month - 1, 1) - 14 * 60 * 60 * 1000;
  let hi = Date.UTC(year, month - 1, 1) + 14 * 60 * 60 * 1000;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (monthKey(mid, timeZone) < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function previousMonthKey(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
  if (!m) return null;
  let year = Number(m[1]);
  let month = Number(m[2]) - 1;
  if (month < 1) { month = 12; year -= 1; }
  return `${year}-${String(month).padStart(2, '0')}`;
}

function emptyMonth() {
  return { accounts: {} };
}

function cleanInt(n) {
  const v = Math.floor(Number(n) || 0);
  return Number.isFinite(v) ? v : 0;
}

function sanitizeAccountRow(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const xp = Math.max(0, cleanInt(raw.xp));
  const games = Math.max(0, cleanInt(raw.games));
  const wins = Math.min(games, Math.max(0, cleanInt(raw.wins)));
  const reachedAt = Number(raw.reachedAt);
  if (!xp && !games) return null;
  return {
    xp,
    wins,
    games,
    reachedAt: Number.isFinite(reachedAt) && reachedAt > 0 ? reachedAt : 0,
  };
}

function compareRows(a, b) {
  if (b.xp !== a.xp) return b.xp - a.xp;
  if (a.reachedAt !== b.reachedAt) return a.reachedAt - b.reachedAt;
  return String(a.accountId).localeCompare(String(b.accountId));
}

// Rank one month's stored rows. Exclusions (owner id, missing accounts) apply
// here so a rename cannot sneak the owner onto the board. The displayed level
// is looked up separately and never feeds the XP total.
function rankMonth(monthData, opts = {}) {
  const exclude = new Set((opts.excludeAccountIds || CONFIG.excludeAccountIds).map(String));
  const lookup = typeof opts.lookup === 'function' ? opts.lookup : () => null;
  const rows = [];
  const accounts = (monthData && monthData.accounts) || {};
  for (const [accountId, raw] of Object.entries(accounts)) {
    if (!accountId || exclude.has(accountId) || isExcludedAccountId(accountId)) continue;
    const row = sanitizeAccountRow(raw);
    if (!row || row.xp <= 0) continue;
    const profile = lookup(accountId);
    if (opts.requireAccount && !profile) continue;
    rows.push({
      accountId,
      xp: row.xp,
      wins: row.wins,
      games: row.games,
      reachedAt: row.reachedAt,
      name: (profile && profile.name) || accountId,
      handle: (profile && profile.handle) || null,
      level: profile && Number.isFinite(Number(profile.level)) ? Number(profile.level) : 0,
    });
  }
  rows.sort(compareRows);
  return rows.map((row, i) => ({ ...row, rank: i + 1 }));
}

function createStore(opts = {}) {
  const file = opts.file || null;
  let now = opts.now || (() => Date.now());
  let data = { version: FILE_VERSION, months: {}, seen: [], crowns: {} };
  let refuseSave = false;

  function snapshot() {
    return JSON.parse(JSON.stringify(data));
  }

  function persist() {
    if (!file || refuseSave) return !file;
    const tmp = `${file}.${process.pid}.tmp`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
    return true;
  }

  function load() {
    if (!file) return false;
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
      if (e && e.code === 'ENOENT') return false;
      refuseSave = true;
      return false;
    }
    try {
      const raw = JSON.parse(text);
      if (!raw || typeof raw !== 'object') throw new Error('bad');
      const months = {};
      for (const [key, month] of Object.entries(raw.months || {})) {
        if (!/^\d{4}-\d{2}$/.test(key) || !month || typeof month !== 'object') continue;
        const accounts = {};
        for (const [id, row] of Object.entries(month.accounts || {})) {
          const clean = sanitizeAccountRow(row);
          if (clean && /^acc_[A-Za-z0-9_-]+$/.test(id)) accounts[id] = clean;
        }
        months[key] = { accounts };
      }
      const seen = Array.isArray(raw.seen) ? raw.seen.filter((k) => typeof k === 'string').slice(-SEEN_CAP) : [];
      const crowns = raw.crowns && typeof raw.crowns === 'object' ? raw.crowns : {};
      data = { version: FILE_VERSION, months, seen, crowns };
      refuseSave = false;
      return true;
    } catch {
      refuseSave = true;
      return false;
    }
  }

  function monthBucket(key) {
    if (!data.months[key]) data.months[key] = emptyMonth();
    if (!data.months[key].accounts) data.months[key].accounts = {};
    return data.months[key];
  }

  function remember(key) {
    if (!key) return false;
    if (data.seen.includes(key)) return true;
    data.seen.push(key);
    if (data.seen.length > SEEN_CAP) data.seen.splice(0, data.seen.length - SEEN_CAP);
    return false;
  }

  function touchRow(bucket, accountId, t) {
    const prev = bucket.accounts[accountId] || { xp: 0, wins: 0, games: 0, reachedAt: t };
    bucket.accounts[accountId] = prev;
    return prev;
  }

  function applyXp(row, delta, t) {
    const next = Math.max(0, row.xp + delta);
    if (next !== row.xp) row.reachedAt = t;
    row.xp = next;
  }

  // Record one finished match. seats: [{ accountId, isBot, spectator, skip }].
  // xpByAccount holds the real play XP actually applied to each account.
  // Test-level boosts never appear here: they are not written to a.xp.
  function recordMatch({ matchKey, at, seats, winnerSeat, xpByAccount = {} }) {
    const t = Number.isFinite(Number(at)) ? Number(at) : now();
    const key = String(matchKey || '');
    if (key && data.seen.includes(key)) return { ok: true, duplicate: true };
    if (!Array.isArray(seats) || !Number.isInteger(winnerSeat) || winnerSeat < 0) {
      return { ok: false, error: 'bad-match' };
    }
    const month = monthKey(t);
    const bucket = monthBucket(month);
    let counted = 0;
    seats.forEach((seat, i) => {
      if (!seat || seat.isBot || seat.spectator || seat.skip || !seat.accountId) return;
      const id = String(seat.accountId);
      if (!/^acc_[A-Za-z0-9_-]+$/.test(id)) return;
      if (isExcludedAccountId(id)) return;
      const row = touchRow(bucket, id, t);
      row.games += 1;
      if (i === winnerSeat) row.wins += 1;
      const gained = cleanInt(xpByAccount[id]);
      if (gained) applyXp(row, gained, t);
      else if (!row.reachedAt) row.reachedAt = t;
      counted += 1;
    });
    remember(key);
    persist();
    return { ok: true, duplicate: false, month, counted };
  }

  // Red Table abandon is play XP (a penalty), not a test boost.
  function recordPlayXp({ accountId, delta, at, key }) {
    const id = String(accountId || '');
    if (!/^acc_[A-Za-z0-9_-]+$/.test(id) || isExcludedAccountId(id)) return { ok: false, error: 'skip' };
    const awardKey = String(key || '');
    if (awardKey && data.seen.includes(awardKey)) return { ok: true, duplicate: true };
    const t = Number.isFinite(Number(at)) ? Number(at) : now();
    const amount = cleanInt(delta);
    if (!amount) return { ok: false, error: 'zero' };
    const row = touchRow(monthBucket(monthKey(t)), id, t);
    applyXp(row, amount, t);
    remember(awardKey);
    persist();
    return { ok: true, duplicate: false, month: monthKey(t), xp: row.xp };
  }

  function monthData(key) {
    return data.months[key] || emptyMonth();
  }

  function tiedLeaders(ranked) {
    if (!ranked.length) return [];
    const top = ranked[0].xp;
    return ranked.filter((r) => r.xp === top);
  }

  function pickHost(tied, realXpOf) {
    const rows = tied.map((r) => ({
      ...r,
      allTimeXp: Math.max(0, Math.floor(Number(realXpOf && realXpOf(r.accountId)) || 0)),
    }));
    rows.sort((a, b) => {
      if (b.allTimeXp !== a.allTimeXp) return b.allTimeXp - a.allTimeXp;
      if (a.reachedAt !== b.reachedAt) return a.reachedAt - b.reachedAt;
      return String(a.accountId).localeCompare(String(b.accountId));
    });
    return rows[0] || null;
  }

  function crownRecord(month) {
    return (data.crowns && data.crowns[month]) || null;
  }

  function setCrown(month, rec) {
    if (!data.crowns) data.crowns = {};
    data.crowns[month] = rec;
    persist();
    return rec;
  }

  // Close the previous PT month: unique leader is crowned; a tie stays pending
  // until the Red Table tiebreak finishes or the 7-day fallback fires.
  function settleClosedMonth({ at = now(), lookup, realXpOf } = {}) {
    const current = monthKey(at);
    const previous = previousMonthKey(current);
    const existing = crownRecord(previous);
    if (existing && existing.status === 'crowned') return existing;
    const rankOpts = { lookup, requireAccount: !!lookup, excludeAccountIds: CONFIG.excludeAccountIds };
    const ranked = rankMonth(monthData(previous), rankOpts);
    const tied = tiedLeaders(ranked);
    if (!tied.length) return existing;
    if (tied.length === 1) {
      return setCrown(previous, {
        status: 'crowned', month: previous, accountId: tied[0].accountId,
        reason: 'unique', xp: tied[0].xp, at,
      });
    }
    const closedAt = existing && existing.closedAt ? existing.closedAt : monthStartMs(current);
    const deadlineAt = closedAt + CONFIG.tiebreak.days * 24 * 60 * 60 * 1000;
    if (at >= deadlineAt || (existing && existing.forceFallback)) {
      const winner = [...tied].sort(compareRows)[0];
      return setCrown(previous, {
        status: 'crowned', month: previous, accountId: winner.accountId,
        reason: 'fallback', xp: winner.xp, at, tied: tied.map((r) => r.accountId),
      });
    }
    const host = pickHost(tied, realXpOf);
    const next = {
      status: 'pending', month: previous, tied: tied.map((r) => r.accountId),
      hostAccountId: host && host.accountId, closedAt, deadlineAt, xp: tied[0].xp,
      roomCode: existing && existing.roomCode ? existing.roomCode : null,
    };
    if (existing && existing.status === 'pending'
      && existing.hostAccountId === next.hostAccountId
      && String(existing.tied) === String(next.tied)
      && existing.roomCode === next.roomCode) return existing;
    return setCrown(previous, next);
  }

  function crownTiebreakWinner(month, accountId, at = now()) {
    const rec = crownRecord(month);
    if (!rec || rec.status === 'crowned') return rec;
    if (!rec.tied || !rec.tied.includes(accountId)) return rec;
    return setCrown(month, {
      status: 'crowned', month, accountId, reason: 'tiebreak', xp: rec.xp, at, tied: rec.tied,
    });
  }

  function forceFallback(month, at = now(), lookup) {
    const rec = crownRecord(month) || { month };
    data.crowns[month] = { ...rec, forceFallback: true, status: rec.status === 'crowned' ? 'crowned' : 'pending' };
    return settleClosedMonth({ at, lookup, realXpOf: () => 0 });
  }

  function noteTiebreakRoom(month, code) {
    const rec = crownRecord(month);
    if (!rec || rec.status !== 'pending') return rec;
    rec.roomCode = code;
    persist();
    return rec;
  }

  // The winner of month M wears the crown through month M+1 (PT). If the next
  // month is still in Tiebreak, the previous reign continues until it is crowned.
  function reigningAccountId(at = now()) {
    const current = monthKey(at);
    const prev = previousMonthKey(current);
    const rec = crownRecord(prev);
    if (rec && rec.status === 'crowned' && rec.accountId) return rec.accountId;
    if (rec && rec.status === 'pending') {
      const older = crownRecord(previousMonthKey(prev));
      if (older && older.status === 'crowned' && older.accountId) return older.accountId;
    }
    return null;
  }

  function board({ at = now(), lookup, photoUrl, realXpOf } = {}) {
    const current = monthKey(at);
    const previous = previousMonthKey(current);
    const rankOpts = { lookup, requireAccount: !!lookup, excludeAccountIds: CONFIG.excludeAccountIds };
    const leaders = rankMonth(monthData(current), rankOpts).slice(0, CONFIG.topN).map((row) => decorate(row, photoUrl));
    const settled = settleClosedMonth({ at, lookup, realXpOf });
    let crowned = null;
    let tiebreak = null;
    if (settled && settled.status === 'crowned') {
      const profile = lookup ? lookup(settled.accountId) : null;
      const row = rankMonth(monthData(previous), rankOpts).find((r) => r.accountId === settled.accountId)
        || { accountId: settled.accountId, xp: settled.xp, wins: 0, games: 0, name: (profile && profile.name) || settled.accountId, level: (profile && profile.level) || 0 };
      crowned = { ...decorate(row, photoUrl), month: previous, reason: settled.reason };
    } else if (settled && settled.status === 'pending') {
      const ranked = rankMonth(monthData(previous), rankOpts);
      tiebreak = {
        status: 'pending',
        month: previous,
        deadlineAt: settled.deadlineAt,
        hostAccountId: settled.hostAccountId,
        roomCode: settled.roomCode || null,
        players: ranked.filter((r) => settled.tied.includes(r.accountId)).map((r) => decorate(r, photoUrl)),
      };
    }
    return {
      timeZone: CONFIG.timeZone,
      month: current,
      previousMonth: previous,
      rankBy: CONFIG.rankBy,
      leaders,
      crowned,
      tiebreak,
      topN: CONFIG.topN,
      reigningAccountId: reigningAccountId(at),
    };
  }

  function decorate(row, photoUrl) {
    const url = typeof photoUrl === 'function' ? photoUrl(row.accountId) : null;
    return { ...row, photoUrl: url || null, hasPhoto: !!url };
  }

  return {
    file, load, persist, recordMatch, recordPlayXp, board, monthData, monthKey, snapshot,
    settleClosedMonth, crownTiebreakWinner, forceFallback, noteTiebreakRoom, crownRecord, pickHost, tiedLeaders, reigningAccountId,
    setNow: (fn) => { now = typeof fn === 'function' ? fn : () => Date.now(); },
    _data: () => data,
  };
}

function playerOfMonthFileFromEnv(env = process.env) {
  if (env.CHINCHON_PLAYER_OF_MONTH_FILE) return env.CHINCHON_PLAYER_OF_MONTH_FILE;
  const accounts = accountsFileFromEnv(env);
  if (accounts) return path.join(path.dirname(accounts), 'player-of-month.json');
  return null;
}

module.exports = {
  CONFIG,
  createStore,
  playerOfMonthFileFromEnv,
  monthKey,
  monthStartMs,
  previousMonthKey,
  rankMonth,
  compareRows,
  FILE_VERSION,
};

