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

function nextMonthKey(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key || ''));
  if (!m) return null;
  let year = Number(m[1]);
  let month = Number(m[2]) + 1;
  if (month > 12) { month = 1; year += 1; }
  return `${year}-${String(month).padStart(2, '0')}`;
}

function monthEndMs(key, timeZone = CONFIG.timeZone) {
  const next = nextMonthKey(key);
  return next ? monthStartMs(next, timeZone) : 0;
}

// 00:00 PT on the last calendar day of the month.
function zonedDay(ms, timeZone = CONFIG.timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

function lastDayStartMs(key, timeZone = CONFIG.timeZone) {
  const end = monthEndMs(key, timeZone);
  if (!end) return 0;
  const lastDay = zonedDay(end - 1, timeZone);
  let lo = end - 36 * 60 * 60 * 1000;
  let hi = end;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (zonedDay(mid, timeZone) < lastDay) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function validTimeZone(tz) {
  const name = String(tz || '');
  if (!name || name.length > 64) return CONFIG.timeZone;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: name }).format(new Date());
    return name;
  } catch {
    return CONFIG.timeZone;
  }
}

function hourInZone(ms, timeZone) {
  const hour = new Intl.DateTimeFormat('en-US', {
    timeZone: validTimeZone(timeZone),
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms)).find((p) => p.type === 'hour');
  return Number(hour && hour.value);
}

function slotScore(ms, zones) {
  let score = 0;
  for (const tz of zones) {
    const hour = hourInZone(ms, tz);
    if (hour >= CONFIG.tiebreak.localFromHour && hour <= CONFIG.tiebreak.localToHour) score += 100;
    else score -= hour < CONFIG.tiebreak.localFromHour
      ? CONFIG.tiebreak.localFromHour - hour
      : hour - CONFIG.tiebreak.localToHour;
  }
  return score;
}

// Two start times on the PT last day, at least 2 hours apart and before midnight.
// Prefer hours that land between 10:00 and 22:00 in every tied player's zone.
function proposeSlots(dayStart, dayEnd, zones, at = dayStart) {
  const list = (zones && zones.length) ? zones.map(validTimeZone) : [CONFIG.timeZone];
  const gap = CONFIG.tiebreak.slotGapHours * 60 * 60 * 1000;
  const hours = [];
  for (let t = dayStart; t < dayEnd; t += 60 * 60 * 1000) {
    if (t > at) hours.push(t);
  }
  let best = null;
  for (let i = 0; i < hours.length; i++) {
    for (let j = i + 1; j < hours.length; j++) {
      if (hours[j] - hours[i] < gap) continue;
      const score = slotScore(hours[i], list) + slotScore(hours[j], list);
      if (!best || score > best.score || (score === best.score && hours[i] < best.slots[0])) {
        best = { score, slots: [hours[i], hours[j]] };
      }
    }
  }
  return best ? best.slots : [];
}

function compareFallback(a, b) {
  if (b.wins !== a.wins) return b.wins - a.wins;
  if (a.reachedAt !== b.reachedAt) return a.reachedAt - b.reachedAt;
  return String(a.accountId).localeCompare(String(b.accountId));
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
  let data = { version: FILE_VERSION, months: {}, seen: [], crowns: {}, freezes: {}, timeZones: {} };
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
      const freezes = raw.freezes && typeof raw.freezes === 'object' ? raw.freezes : {};
      const timeZones = raw.timeZones && typeof raw.timeZones === 'object' ? raw.timeZones : {};
      data = { version: FILE_VERSION, months, seen, crowns, freezes, timeZones };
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
    ensureFreeze(month, t);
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
    ensureFreeze(monthKey(t), t);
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

  function noteTimeZone(accountId, timeZone, at = now()) {
    const id = String(accountId || '');
    if (!/^acc_[A-Za-z0-9_-]+$/.test(id)) return null;
    if (!data.timeZones) data.timeZones = {};
    data.timeZones[id] = { timeZone: validTimeZone(timeZone), at };
    persist();
    return data.timeZones[id];
  }

  function timeZoneOf(accountId) {
    const row = data.timeZones && data.timeZones[accountId];
    return validTimeZone(row && row.timeZone);
  }

  // Freeze uses the standings at 00:00 PT on the last day. Call this before any
  // last-day XP write so later play cannot change the frozen crown decision.
  function ensureFreeze(month, at = now()) {
    if (!month || at < lastDayStartMs(month)) return null;
    if (!data.freezes) data.freezes = {};
    const prior = data.freezes[month];
    if (prior && prior.accounts && Object.keys(prior.accounts).length) return prior;
    const dayStart = lastDayStartMs(month);
    const accounts = {};
    const live = monthData(month).accounts || {};
    for (const [id, row] of Object.entries(live)) {
      const clean = sanitizeAccountRow(row);
      // A freeze taken before the month file was loaded can be empty. Rebuild
      // from rows whose total was reached before 00:00 PT on the last day.
      if (clean && (!prior || clean.reachedAt < dayStart)) accounts[id] = clean;
    }
    if (prior && !Object.keys(accounts).length) return prior;
    data.freezes[month] = { at: lastDayStartMs(month), accounts };
    persist();
    return data.freezes[month];
  }

  function frozenMonth(month) {
    const freeze = data.freezes && data.freezes[month];
    return freeze && freeze.accounts ? { accounts: freeze.accounts } : monthData(month);
  }

  function crownFallback(month, tied, at, reason) {
    const winner = [...tied].sort(compareFallback)[0];
    return setCrown(month, {
      status: 'crowned', month, accountId: winner.accountId,
      reason: reason || 'fallback', xp: winner.xp, at, tied: tied.map((r) => r.accountId),
    });
  }

  function agreedSlot(rec) {
    if (!rec || !Array.isArray(rec.slots) || !rec.tied) return null;
    const picks = rec.picks || {};
    const common = rec.slots.filter((slot) => rec.tied.every((id) => (picks[id] || []).includes(slot)));
    return common.length ? Math.min(...common) : null;
  }

  // Last-day Tiebreak: freeze at 00:00 PT, propose two hours, crown the agreed
  // match winner, or fall back to most wins and then reached-first.
  function settleMonth(month, { at = now(), lookup, realXpOf } = {}) {
    const existing = crownRecord(month);
    if (existing && existing.status === 'crowned') return existing;
    if (at < lastDayStartMs(month)) return existing;
    ensureFreeze(month, at);
    const rankOpts = { lookup, requireAccount: !!lookup, excludeAccountIds: CONFIG.excludeAccountIds };
    // Crown uses the 00:00 PT freeze. If nobody had XP at the freeze, last-day
    // play is the only record, so the decision waits for the live month totals.
    const frozenRanked = rankMonth(frozenMonth(month), rankOpts);
    const ranked = frozenRanked.length ? frozenRanked : (at >= monthEndMs(month) ? rankMonth(monthData(month), rankOpts) : []);
    const tied = tiedLeaders(ranked);
    if (!tied.length) return existing;
    if (tied.length === 1) {
      return setCrown(month, {
        status: 'crowned', month, accountId: tied[0].accountId,
        reason: 'unique', xp: tied[0].xp, at,
      });
    }
    const dayEnd = monthEndMs(month);
    if (at >= dayEnd || (existing && existing.forceFallback)) {
      return crownFallback(month, tied, at, 'fallback');
    }
    const zones = tied.map((r) => timeZoneOf(r.accountId));
    const slots = (existing && existing.slotsLocked && existing.slots)
      ? existing.slots
      : proposeSlots(lastDayStartMs(month), dayEnd, zones, Math.max(at, lastDayStartMs(month)));
    if (!slots.length) return crownFallback(month, tied, at, 'fallback');
    const picks = (existing && existing.picks) || {};
    const agreedAt = agreedSlot({ slots, tied: tied.map((r) => r.accountId), picks });
    if (!agreedAt && at >= slots[0]) return crownFallback(month, tied, at, 'fallback');
    const present = (existing && existing.present) || {};
    if (agreedAt && at >= agreedAt + CONFIG.tiebreak.forfeitMinutes * 60 * 1000) {
      const shown = tied.filter((r) => present[r.accountId]);
      if (shown.length === 1) {
        return setCrown(month, {
          status: 'crowned', month, accountId: shown[0].accountId,
          reason: 'forfeit', xp: shown[0].xp, at, tied: tied.map((r) => r.accountId),
        });
      }
      if (shown.length === 0) return crownFallback(month, tied, at, 'fallback');
    }
    const host = pickHost(tied, realXpOf);
    const next = {
      status: 'pending', month, tied: tied.map((r) => r.accountId),
      hostAccountId: host && host.accountId, frozenAt: lastDayStartMs(month),
      dayEnd, xp: tied[0].xp, slots, picks, agreedAt,
      slotsLocked: true,
      present,
      roomCode: existing && existing.roomCode ? existing.roomCode : null,
    };
    if (existing && existing.status === 'pending'
      && existing.hostAccountId === next.hostAccountId
      && String(existing.tied) === String(next.tied)
      && String(existing.slots) === String(next.slots)
      && existing.agreedAt === next.agreedAt
      && existing.roomCode === next.roomCode
      && JSON.stringify(existing.picks || {}) === JSON.stringify(next.picks)
      && JSON.stringify(existing.present || {}) === JSON.stringify(next.present)) return existing;
    return setCrown(month, next);
  }

  function settleClosedMonth(opts = {}) {
    const at = opts.at || now();
    const current = monthKey(at);
    settleMonth(current, opts);
    return settleMonth(previousMonthKey(current), opts);
  }

  function pickTiebreakSlots(month, accountId, slots, at = now()) {
    const rec = settleMonth(month, { at });
    if (!rec || rec.status !== 'pending' || !rec.tied.includes(accountId)) return rec;
    const chosen = [...new Set((slots || []).map(Number))].filter((slot) => rec.slots.includes(slot));
    if (!chosen.length) return rec;
    rec.picks = { ...(rec.picks || {}), [accountId]: chosen };
    rec.slotsLocked = true;
    rec.agreedAt = agreedSlot(rec);
    return setCrown(month, rec);
  }

  function noteTiebreakPresence(month, accountId, at = now()) {
    const rec = crownRecord(month);
    if (!rec || rec.status !== 'pending' || !rec.tied || !rec.tied.includes(accountId)) return rec;
    rec.present = { ...(rec.present || {}), [accountId]: at };
    persist();
    return rec;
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
    return settleMonth(month, { at, lookup, realXpOf: () => 0 });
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
    settleMonth(current, { at, lookup, realXpOf });
    const settled = settleMonth(previous, { at, lookup, realXpOf });
    const liveTie = crownRecord(current);
    let crowned = null;
    let tiebreak = null;
    const pending = (liveTie && liveTie.status === 'pending') ? liveTie : (settled && settled.status === 'pending' ? settled : null);
    const decided = (settled && settled.status === 'crowned') ? settled
      : (liveTie && liveTie.status === 'crowned' ? liveTie : null);
    if (decided) {
      const profile = lookup ? lookup(decided.accountId) : null;
      const row = rankMonth(frozenMonth(decided.month), rankOpts).find((r) => r.accountId === decided.accountId)
        || { accountId: decided.accountId, xp: decided.xp, wins: 0, games: 0, name: (profile && profile.name) || decided.accountId, level: (profile && profile.level) || 0 };
      crowned = { ...decorate(row, photoUrl), month: decided.month, reason: decided.reason };
    }
    if (pending) {
      const ranked = rankMonth(frozenMonth(pending.month), rankOpts);
      tiebreak = {
        status: 'pending',
        month: pending.month,
        hostAccountId: pending.hostAccountId,
        roomCode: pending.roomCode || null,
        slots: pending.slots || [],
        picks: pending.picks || {},
        agreedAt: pending.agreedAt || null,
        dayEnd: pending.dayEnd || monthEndMs(pending.month),
        players: ranked.filter((r) => pending.tied.includes(r.accountId)).map((r) => decorate(r, photoUrl)),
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
      now: at,
    };
  }

  function decorate(row, photoUrl) {
    const url = typeof photoUrl === 'function' ? photoUrl(row.accountId) : null;
    return { ...row, photoUrl: url || null, hasPhoto: !!url };
  }

  return {
    file, load, persist, recordMatch, recordPlayXp, board, monthData, monthKey, snapshot,
    settleClosedMonth, settleMonth, crownTiebreakWinner, forceFallback, noteTiebreakRoom, crownRecord, pickHost, tiedLeaders, reigningAccountId,
    noteTimeZone, timeZoneOf, pickTiebreakSlots, noteTiebreakPresence, ensureFreeze, frozenMonth,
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
  monthEndMs,
  lastDayStartMs,
  previousMonthKey,
  nextMonthKey,
  proposeSlots,
  validTimeZone,
  rankMonth,
  compareRows,
  FILE_VERSION,
};

