'use strict';

// Generic promo codes (Dec 21, 2026). A code awards coins once per account.
// The default Google Ads code is UP200 (+200 coins, unlimited total uses).
//
// Persistence: promo-codes.json beside accounts.json on the Railway volume.
// Atomic writes and corrupt-file handling follow src/accounts.js so a bad
// read cannot wipe the catalog. UP200 is auto-seeded when the file is missing
// or has never contained it; an explicit disable or delete is kept.

const fs = require('fs');
const path = require('path');
const { accountsFileFromEnv } = require('./accounts');

const FILE_VERSION = 1;
const DEFAULT_CODE = 'UP200';
const DEFAULT_COINS = 200;
const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;

function normCode(raw) {
  const s = String(raw == null ? '' : raw).trim().toUpperCase();
  return CODE_RE.test(s) ? s : '';
}

function clipNote(raw) {
  return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, 80);
}

function sanitizeCode(raw, now) {
  if (!raw || typeof raw !== 'object') return null;
  const code = normCode(raw.code);
  const coins = Math.trunc(Number(raw.coins));
  if (!code || !Number.isInteger(coins) || coins <= 0 || coins > 100000) return null;
  const maxUses = raw.maxUses == null || raw.maxUses === '' ? null : Math.trunc(Number(raw.maxUses));
  if (maxUses != null && (!Number.isInteger(maxUses) || maxUses <= 0)) return null;
  return {
    code,
    coins,
    active: raw.active !== false,
    maxUses,
    perAccount: 1,
    uses: Math.max(0, Math.trunc(Number(raw.uses) || 0)),
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : now,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : now,
    note: clipNote(raw.note),
  };
}

function defaultEntry(now) {
  return {
    code: DEFAULT_CODE,
    coins: DEFAULT_COINS,
    active: true,
    maxUses: null,
    perAccount: 1,
    uses: 0,
    createdAt: now,
    updatedAt: now,
    note: 'Default 200-coin promo',
  };
}

function emptyData() {
  return { version: FILE_VERSION, seeded: [], deleted: [], codes: {} };
}

function createStore(opts = {}) {
  const file = opts.file || null;
  const now = opts.now || (() => Date.now());
  let data = emptyData();
  let refuseSave = false;
  let corruptCopy = null;

  function snapshotCodes() {
    return Object.values(data.codes).map((c) => ({ ...c })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  function cloneData() {
    return {
      version: data.version,
      seeded: data.seeded.slice(),
      deleted: data.deleted.slice(),
      codes: Object.fromEntries(Object.entries(data.codes).map(([k, v]) => [k, { ...v }])),
    };
  }

  function load() {
    if (!file) {
      seedDefault();
      return false;
    }
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (e && e.code === 'ENOENT') {
        data = emptyData();
        refuseSave = false;
        seedDefault();
        return false;
      }
      refuseSave = true;
      console.error('promo-codes load failed, saving is off until fixed:', e.message);
      return false;
    }
    try {
      const raw = JSON.parse(text);
      if (raw && raw.codes && typeof raw.codes === 'object' && !Array.isArray(raw.codes)) {
        const codes = {};
        for (const row of Object.values(raw.codes)) {
          const it = sanitizeCode(row, now());
          if (it) codes[it.code] = it;
        }
        const seeded = Array.isArray(raw.seeded) ? raw.seeded.map(normCode).filter(Boolean) : [];
        const deleted = Array.isArray(raw.deleted) ? raw.deleted.map(normCode).filter(Boolean) : [];
        data = { version: FILE_VERSION, seeded, deleted, codes };
        refuseSave = false;
        seedDefault();
        return true;
      }
    } catch { /* corrupt: handled below */ }
    refuseSave = true;
    try {
      corruptCopy = `${file}.corrupt-${new Date(now()).toISOString().replace(/[:.]/g, '-')}`;
      fs.copyFileSync(file, corruptCopy);
    } catch (e) {
      corruptCopy = null;
      console.error('promo-codes: could not copy the corrupt file aside:', e.message);
    }
    console.error(`promo-codes file ${file} is corrupt; copy kept at ${corruptCopy || '(copy failed)'}; saving is off until it is fixed`);
    return false;
  }

  function save() {
    if (!file) return true;
    if (refuseSave) {
      console.error('promo-codes save refused: the promo-codes file was corrupt at load');
      return false;
    }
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
      console.error('promo-codes save failed:', e.message);
      return false;
    }
  }

  function persistOrRevert(prev) {
    if (save()) return true;
    data = prev;
    return false;
  }

  // Seed UP200 once. If Dannel later disables or deletes it, leave that alone.
  function seedDefault() {
    if (refuseSave) return false;
    const key = DEFAULT_CODE;
    if (data.deleted.includes(key)) {
      if (!data.seeded.includes(key)) {
        const prev = cloneData();
        data.seeded.push(key);
        if (!persistOrRevert(prev)) return false;
      }
      return false;
    }
    if (data.codes[key]) {
      if (!data.seeded.includes(key)) {
        const prev = cloneData();
        data.seeded.push(key);
        if (!persistOrRevert(prev)) return false;
      }
      return false;
    }
    if (data.seeded.includes(key)) return false;
    const prev = cloneData();
    data.codes[key] = defaultEntry(now());
    data.seeded.push(key);
    if (!persistOrRevert(prev)) return false;
    return true;
  }

  function list() {
    return snapshotCodes();
  }

  function get(raw) {
    const code = normCode(raw);
    return code && data.codes[code] ? { ...data.codes[code] } : null;
  }

  function add(body) {
    const it = sanitizeCode({ ...(body || {}), uses: 0, createdAt: now(), updatedAt: now(), active: body && body.active !== false }, now());
    if (!it) return { error: 'bad-code' };
    if (data.codes[it.code]) return { error: 'exists' };
    const prev = cloneData();
    data.codes[it.code] = it;
    data.deleted = data.deleted.filter((c) => c !== it.code);
    if (!persistOrRevert(prev)) return { error: 'save-failed' };
    return { ok: true, code: { ...it }, codes: snapshotCodes() };
  }

  function update(raw, patch) {
    const code = normCode(raw || (patch && patch.code));
    const cur = code && data.codes[code];
    if (!cur) return { error: 'missing' };
    const next = sanitizeCode({
      ...cur,
      ...(patch || {}),
      code,
      uses: cur.uses,
      createdAt: cur.createdAt,
      updatedAt: now(),
    }, now());
    if (!next) return { error: 'bad-code' };
    const prev = cloneData();
    data.codes[code] = next;
    if (!persistOrRevert(prev)) return { error: 'save-failed' };
    return { ok: true, code: { ...next }, codes: snapshotCodes() };
  }

  function remove(raw) {
    const code = normCode(raw);
    if (!code || !data.codes[code]) return { error: 'missing' };
    const prev = cloneData();
    delete data.codes[code];
    if (!data.deleted.includes(code)) data.deleted.push(code);
    if (!data.seeded.includes(code) && code === DEFAULT_CODE) data.seeded.push(code);
    if (!persistOrRevert(prev)) return { error: 'save-failed' };
    return { ok: true, codes: snapshotCodes() };
  }

  function noteUse(raw) {
    const code = normCode(raw);
    const cur = code && data.codes[code];
    if (!cur) return { error: 'missing' };
    const prev = cloneData();
    cur.uses = Math.max(0, Math.trunc(Number(cur.uses) || 0)) + 1;
    cur.updatedAt = now();
    if (!persistOrRevert(prev)) return { error: 'save-failed' };
    return { ok: true, code: { ...cur } };
  }

  function lookupForRedeem(raw) {
    const code = normCode(raw);
    if (!code) return { error: 'invalid' };
    const entry = data.codes[code];
    if (!entry) return { error: 'invalid' };
    if (!entry.active) return { error: 'disabled', code: entry.code };
    if (entry.maxUses != null && entry.uses >= entry.maxUses) return { error: 'invalid', code: entry.code };
    return { ok: true, promo: { ...entry } };
  }

  return {
    file, load, save, seedDefault, list, get, add, update, remove, noteUse, lookupForRedeem,
    saveRefused: () => refuseSave,
    corruptCopyPath: () => corruptCopy,
    _data: () => data,
  };
}

function promoCodesFileFromEnv(env = process.env) {
  if (env.CHINCHON_PROMO_CODES_FILE) return env.CHINCHON_PROMO_CODES_FILE;
  const accounts = accountsFileFromEnv(env);
  if (accounts) return path.join(path.dirname(accounts), 'promo-codes.json');
  return null;
}

module.exports = {
  createStore, promoCodesFileFromEnv, normCode, sanitizeCode,
  DEFAULT_CODE, DEFAULT_COINS, FILE_VERSION,
};
