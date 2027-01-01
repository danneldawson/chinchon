'use strict';

// One optional board photo per account. Files live in player-photos/ beside
// accounts.json on the Railway volume. Uploads are re-encoded JPEGs.

const fs = require('fs');
const path = require('path');
const { accountsFileFromEnv, isAdminAccountId } = require('./accounts');
const { CONFIG } = require('./player-of-month-config');
const codec = require('./player-photo-codec');

function createPhotoStore(opts = {}) {
  const dir = opts.dir || null;
  const now = opts.now || (() => Date.now());
  const hits = new Map(); // accountId -> [timestamps]

  function fileFor(accountId) {
    if (!dir || !/^acc_[A-Za-z0-9_-]+$/.test(String(accountId || ''))) return null;
    return path.join(dir, `${accountId}.jpg`);
  }

  function has(accountId) {
    const f = fileFor(accountId);
    return !!(f && fs.existsSync(f));
  }

  function urlFor(accountId) {
    if (!has(accountId)) return null;
    const f = fileFor(accountId);
    let stamp = 0;
    try { stamp = Math.round(fs.statSync(f).mtimeMs); } catch { stamp = 0; }
    return `/api/player-photo/${encodeURIComponent(accountId)}?v=${stamp}`;
  }

  function read(accountId) {
    const f = fileFor(accountId);
    if (!f || !fs.existsSync(f)) return null;
    return fs.readFileSync(f);
  }

  function rateLimit(accountId) {
    const t = now();
    const gap = CONFIG.photo.uploadGapMs;
    const hour = 60 * 60 * 1000;
    const list = (hits.get(accountId) || []).filter((x) => t - x < hour);
    if (list.length && t - list[list.length - 1] < gap) return { error: 'rate-limited' };
    if (list.length >= CONFIG.photo.uploadsPerHour) return { error: 'rate-limited' };
    list.push(t);
    hits.set(accountId, list);
    return { ok: true };
  }

  function save(accountId, buf) {
    if (!dir) return { error: 'no-store' };
    const processed = codec.processPhoto(buf, {
      size: CONFIG.photo.sizePx,
      quality: CONFIG.photo.jpegQuality,
      maxBytes: CONFIG.photo.maxBytes,
    });
    if (processed.error) return processed;
    fs.mkdirSync(dir, { recursive: true });
    const dest = fileFor(accountId);
    const tmp = `${dest}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, processed.jpeg);
    fs.renameSync(tmp, dest);
    return { ok: true, bytes: processed.jpeg.length, url: urlFor(accountId) };
  }

  function remove(accountId) {
    const f = fileFor(accountId);
    if (!f) return { error: 'bad-account' };
    try { fs.unlinkSync(f); } catch (e) { if (!e || e.code !== 'ENOENT') return { error: 'remove-failed' }; }
    return { ok: true };
  }

  function canRemove(actorId, targetId) {
    if (!actorId || !targetId) return false;
    return actorId === targetId || isAdminAccountId(actorId);
  }

  function listFiles() {
    if (!dir || !fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((n) => /^acc_[A-Za-z0-9_-]+\.jpg$/.test(n));
  }

  return { dir, has, urlFor, read, save, remove, rateLimit, canRemove, listFiles, fileFor };
}

function photoDirFromEnv(env = process.env) {
  if (env.CHINCHON_PLAYER_PHOTO_DIR) return env.CHINCHON_PLAYER_PHOTO_DIR;
  const accounts = accountsFileFromEnv(env);
  if (accounts) return path.join(path.dirname(accounts), 'player-photos');
  return null;
}

module.exports = { createPhotoStore, photoDirFromEnv };
