'use strict';

// Account suspensions (Dec 13, 2026, Dannel: no harassment; we may suspend any
// account for misconduct, using bots or cheating, or abusing other users).
// One JSON file (suspensions.json) beside accounts.json on the Railway volume.
//
//   - Keyed by normalised email (trimmed, lower case), the same key accounts
//     use, so a suspension follows the email and never frees the player's
//     name (names stay locked to the email in accounts.json).
//   - Each entry: { reason, startedAt, until (ms, or null = permanent), by }.
//     "by" is always "admin" (only the owner holds CHINCHON_ADMIN_TOKEN).
//   - A temporary suspension ends by itself once now >= until. Nothing is
//     deleted when it ends: coins, owned items and the account are untouched.
//   - The reason is for the admin only; players are never shown it.
//   - Guests have no email, so they cannot be suspended here.

const fs = require('fs');
const path = require('path');
const { normEmail } = require('./accounts');

const FILE_VERSION = 1;
const REASON_MAX = 500;

const MESSAGE_BASE = Object.freeze({
  en: 'This account has been suspended for breaking the community rules',
  es: 'Esta cuenta ha sido suspendida por incumplir las normas de la comunidad',
});
const MONTHS = Object.freeze({
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
});

// The date part of the player's message, in UTC: "20 December 2026" or
// "20 de diciembre de 2026".
function dateText(ms, lang) {
  const d = new Date(ms);
  const day = d.getUTCDate();
  const year = d.getUTCFullYear();
  const month = MONTHS[lang === 'es' ? 'es' : 'en'][d.getUTCMonth()];
  return lang === 'es' ? `el ${day} de ${month} de ${year}` : `${day} ${month} ${year}`;
}

// What the player sees: { en, es, until } (until = ms or null). Never the reason.
function playerMessage(entry) {
  const until = entry && entry.until ? entry.until : null;
  return {
    en: `${MESSAGE_BASE.en}${until ? ` until ${dateText(until, 'en')}` : ''}.`,
    es: `${MESSAGE_BASE.es}${until ? ` hasta ${dateText(until, 'es')}` : ''}.`,
    until,
  };
}

// "until" may be a number (ms), a numeric string, or an ISO date/time string.
function parseUntil(raw, now) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, until: null };
  let ms;
  if (typeof raw === 'number') ms = raw;
  else if (/^\d{10,}$/.test(String(raw).trim())) ms = Number(String(raw).trim());
  else ms = Date.parse(String(raw));
  if (!Number.isFinite(ms)) return { error: 'bad-until' };
  if (ms <= now) return { error: 'until-in-the-past' };
  return { ok: true, until: Math.floor(ms) };
}

function createSuspensionStore(opts = {}) {
  const file = opts.file || null;
  const now = opts.now || (() => Date.now());
  let data = { version: FILE_VERSION, suspensions: {} };
  // Same safety as accounts.json: a corrupt file is copied aside and never
  // overwritten until someone fixes it.
  let refuseSave = false;
  let corruptCopy = null;

  function load() {
    if (!file) return false;
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (e && e.code === 'ENOENT') return false;
      refuseSave = true;
      console.error('suspensions load failed, saving is off until fixed:', e.message);
      return false;
    }
    try {
      const raw = JSON.parse(text);
      if (raw && typeof raw.suspensions === 'object' && raw.suspensions && !Array.isArray(raw.suspensions)) {
        data = { version: FILE_VERSION, suspensions: raw.suspensions };
        refuseSave = false;
        return true;
      }
    } catch { /* corrupt: handled below */ }
    refuseSave = true;
    try {
      corruptCopy = `${file}.corrupt-${new Date(now()).toISOString().replace(/[:.]/g, '-')}`;
      fs.copyFileSync(file, corruptCopy);
    } catch (e) {
      corruptCopy = null;
      console.error('suspensions: could not copy the corrupt file aside:', e.message);
    }
    console.error(`suspensions file ${file} is corrupt; copy kept at ${corruptCopy || '(copy failed)'}; saving is off until it is fixed`);
    return false;
  }

  function save() {
    if (!file) return true; // in-memory store (tests)
    if (refuseSave) return false;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      const fd = fs.openSync(tmp, 'w');
      try {
        fs.writeSync(fd, JSON.stringify(data));
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, file);
      return true;
    } catch (e) {
      console.error('suspensions save failed:', e.message);
      return false;
    }
  }

  const isLive = (e, t) => !!e && (e.until == null || t < e.until);

  // Suspend (or change an existing suspension of) one email.
  function suspend({ email, reason, until } = {}) {
    const key = normEmail(email);
    if (!key) return { error: 'bad-email' };
    const why = String(reason == null ? '' : reason).trim().slice(0, REASON_MAX);
    if (!why) return { error: 'reason-required' };
    const t = now();
    const u = parseUntil(until, t);
    if (u.error) return { error: u.error };
    const entry = { reason: why, startedAt: t, until: u.until, by: 'admin' };
    const before = data.suspensions[key];
    data.suspensions[key] = entry;
    if (!save()) {
      if (before) data.suspensions[key] = before; else delete data.suspensions[key];
      return { error: 'save-failed' };
    }
    return { ok: true, email: key, entry: { ...entry } };
  }

  function unsuspend(email) {
    const key = normEmail(email);
    if (!key) return { error: 'bad-email' };
    const had = !!data.suspensions[key];
    if (!had) return { ok: true, removed: false, email: key };
    const before = data.suspensions[key];
    delete data.suspensions[key];
    if (!save()) { data.suspensions[key] = before; return { error: 'save-failed' }; }
    return { ok: true, removed: true, email: key };
  }

  // The live suspension for this email, or null (none, or it has ended).
  function active(email) {
    const key = normEmail(email);
    if (!key) return null;
    const e = data.suspensions[key];
    return isLive(e, now()) ? { ...e } : null;
  }

  function list({ includeEnded = false } = {}) {
    const t = now();
    return Object.entries(data.suspensions)
      .filter(([, e]) => includeEnded || isLive(e, t))
      .map(([email, e]) => ({ email, ...e, active: isLive(e, t) }))
      .sort((a, b) => b.startedAt - a.startedAt);
  }

  // Forget suspensions that have ended (housekeeping only: an ended one is
  // already inactive).
  function sweep() {
    const t = now();
    let n = 0;
    for (const [k, e] of Object.entries(data.suspensions)) if (!isLive(e, t)) { delete data.suspensions[k]; n++; }
    if (n) save();
    return n;
  }

  return { file, load, save, suspend, unsuspend, active, list, sweep, saveRefused: () => refuseSave, corruptCopyPath: () => corruptCopy };
}

// suspensions.json beside accounts.json (or CHINCHON_SUSPENSIONS_FILE).
function suspensionsFileFromEnv(env = process.env) {
  if (env.CHINCHON_SUSPENSIONS_FILE) return env.CHINCHON_SUSPENSIONS_FILE;
  if (env.CHINCHON_ACCOUNTS_FILE) return path.join(path.dirname(env.CHINCHON_ACCOUNTS_FILE), 'suspensions.json');
  if (env.CHINCHON_STATE_FILE) return path.join(path.dirname(env.CHINCHON_STATE_FILE), 'suspensions.json');
  return null;
}

module.exports = { createSuspensionStore, suspensionsFileFromEnv, playerMessage, dateText, parseUntil, MESSAGE_BASE, REASON_MAX };
