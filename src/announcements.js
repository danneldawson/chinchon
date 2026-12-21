'use strict';

// Lobby Coming Soon / Próximamente notices (Dec 21, 2026).
// Up to three short bilingual lines, persisted as announcements.json beside
// accounts.json on the Railway volume. Atomic writes and corrupt-file handling
// follow src/accounts.js so a bad read cannot wipe the board.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { accountsFileFromEnv } = require('./accounts');

const FILE_VERSION = 1;
const MAX_ITEMS = 3;
const MAX_CHARS = 140;

function clipText(raw) {
  return String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS);
}

function newId() {
  return crypto.randomBytes(8).toString('hex');
}

function normLang(lang) {
  return lang === 'es' ? 'es' : 'en';
}

function sanitizeItem(raw, now) {
  if (!raw || typeof raw !== 'object') return null;
  const en = clipText(raw.en);
  const es = clipText(raw.es);
  if (!en && !es) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 40) : newId();
  const sourceLang = normLang(raw.sourceLang);
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : now;
  return { id, en: en || es, es: es || en, sourceLang, updatedAt };
}

function createStore(opts = {}) {
  const file = opts.file || null;
  const now = opts.now || (() => Date.now());
  let data = { version: FILE_VERSION, items: [] };
  let refuseSave = false;
  let corruptCopy = null;

  function snapshot() {
    return data.items.map((it) => ({ ...it }));
  }

  function load() {
    if (!file) return false;
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (e && e.code === 'ENOENT') return false;
      refuseSave = true;
      console.error('announcements load failed, saving is off until fixed:', e.message);
      return false;
    }
    try {
      const raw = JSON.parse(text);
      if (raw && Array.isArray(raw.items)) {
        const items = [];
        for (const row of raw.items) {
          const it = sanitizeItem(row, now());
          if (it) items.push(it);
          if (items.length >= MAX_ITEMS) break;
        }
        data = { version: FILE_VERSION, items };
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
      console.error('announcements: could not copy the corrupt file aside:', e.message);
    }
    console.error(`announcements file ${file} is corrupt; copy kept at ${corruptCopy || '(copy failed)'}; saving is off until it is fixed`);
    return false;
  }

  function save() {
    if (!file) return true;
    if (refuseSave) {
      console.error('announcements save refused: the announcements file was corrupt at load');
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
      console.error('announcements save failed:', e.message);
      return false;
    }
  }

  function persistOrRevert(prev) {
    if (save()) return true;
    data = prev;
    return false;
  }

  function list() {
    return snapshot();
  }

  function replace(items) {
    if (!Array.isArray(items)) return { error: 'bad-items' };
    const next = [];
    const seen = new Set();
    for (const row of items) {
      const it = sanitizeItem(row, now());
      if (!it) continue;
      if (seen.has(it.id)) it.id = newId();
      seen.add(it.id);
      next.push(it);
      if (next.length >= MAX_ITEMS) break;
    }
    const prev = { version: data.version, items: snapshot() };
    data = { version: FILE_VERSION, items: next };
    if (!persistOrRevert(prev)) return { error: 'save-failed' };
    return { ok: true, items: snapshot() };
  }

  function add(item) {
    if (data.items.length >= MAX_ITEMS) return { error: 'full', max: MAX_ITEMS };
    const it = sanitizeItem({ ...(item || {}), id: (item && item.id) || newId(), updatedAt: now() }, now());
    if (!it) return { error: 'empty' };
    const prev = { version: data.version, items: snapshot() };
    data.items.push(it);
    if (!persistOrRevert(prev)) return { error: 'save-failed' };
    return { ok: true, item: { ...it }, items: snapshot() };
  }

  function update(id, patch) {
    const idx = data.items.findIndex((it) => it.id === id);
    if (idx < 0) return { error: 'missing' };
    const merged = sanitizeItem({ ...data.items[idx], ...(patch || {}), id, updatedAt: now() }, now());
    if (!merged) return { error: 'empty' };
    const prev = { version: data.version, items: snapshot() };
    data.items[idx] = merged;
    if (!persistOrRevert(prev)) return { error: 'save-failed' };
    return { ok: true, item: { ...merged }, items: snapshot() };
  }

  function remove(id) {
    const idx = data.items.findIndex((it) => it.id === id);
    if (idx < 0) return { error: 'missing' };
    const prev = { version: data.version, items: snapshot() };
    data.items.splice(idx, 1);
    if (!persistOrRevert(prev)) return { error: 'save-failed' };
    return { ok: true, items: snapshot() };
  }

  function clear() {
    const prev = { version: data.version, items: snapshot() };
    data = { version: FILE_VERSION, items: [] };
    if (!persistOrRevert(prev)) return { error: 'save-failed' };
    return { ok: true, items: [] };
  }

  return {
    file, load, save, list, replace, add, update, remove, clear,
    saveRefused: () => refuseSave,
    corruptCopyPath: () => corruptCopy,
    _data: () => data,
  };
}

// announcements.json beside accounts.json / rooms.json (or CHINCHON_ANNOUNCEMENTS_FILE).
function announcementsFileFromEnv(env = process.env) {
  if (env.CHINCHON_ANNOUNCEMENTS_FILE) return env.CHINCHON_ANNOUNCEMENTS_FILE;
  const accounts = accountsFileFromEnv(env);
  if (accounts) return path.join(path.dirname(accounts), 'announcements.json');
  return null;
}

module.exports = {
  createStore, announcementsFileFromEnv, clipText, sanitizeItem,
  MAX_ITEMS, MAX_CHARS, FILE_VERSION,
};
