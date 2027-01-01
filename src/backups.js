'use strict';

// Nightly backups of /data (Dec 11, 2026): a consistent copy of coins.db
// (VACUUM INTO) and a copy of accounts.json in backups/YYYY-MM-DD/, keeping
// the newest 30. Railway sleeps the app when idle, so a backup also runs at
// boot whenever the newest one is more than a day old; an hourly check
// (unref'd, never keeps the process alive) covers long-running days.

const fs = require('fs');
const path = require('path');

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP = 30;

function stamp(ms) { return new Date(ms).toISOString().slice(0, 10); }

function listBackups(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort();
}

function latestBackupMs(dir) {
  const list = listBackups(dir);
  if (!list.length) return 0;
  try { return fs.statSync(path.join(dir, list[list.length - 1], 'DONE')).mtimeMs; } catch { return 0; }
}

// Copy everything into backups/<date>/; a DONE marker is written last so a
// half-finished copy is never mistaken for a good one.
function runBackup({ dir, coins, accountsFile, extraFiles = [], extraDirs = [], now = Date.now(), keep = KEEP }) {
  const day = path.join(dir, stamp(now));
  fs.mkdirSync(day, { recursive: true });
  try { fs.unlinkSync(path.join(day, 'DONE')); } catch { /* none */ }
  const files = [];
  if (coins) { coins.backupTo(path.join(day, 'coins.db')); files.push('coins.db'); }
  for (const f of [accountsFile, ...extraFiles]) {
    if (f && fs.existsSync(f)) { fs.copyFileSync(f, path.join(day, path.basename(f))); files.push(path.basename(f)); }
  }
  for (const extra of extraDirs) {
    if (!extra || !fs.existsSync(extra)) continue;
    const dest = path.join(day, path.basename(extra));
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(extra)) {
      const src = path.join(extra, name);
      if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(dest, name));
    }
    files.push(path.basename(extra) + '/');
  }
  fs.writeFileSync(path.join(day, 'DONE'), new Date(now).toISOString() + '\n');
  const pruned = prune(dir, keep);
  return { dir: day, files, pruned };
}

function prune(dir, keep = KEEP) {
  const list = listBackups(dir);
  const old = list.slice(0, Math.max(0, list.length - keep));
  for (const n of old) fs.rmSync(path.join(dir, n), { recursive: true, force: true });
  return old;
}

function scheduleBackups(opts) {
  const log = opts.log || console;
  const tick = () => {
    try {
      const t = (opts.now || Date.now)();
      if (t - latestBackupMs(opts.dir) < DAY_MS) return null;
      const r = runBackup({ ...opts, now: t });
      log.log(`[backup] wrote ${r.files.join(', ') || 'nothing'} to ${r.dir}`);
      return r;
    } catch (e) {
      log.error('[backup] failed:', e && e.message);
      return null;
    }
  };
  const first = tick();
  const timer = setInterval(tick, opts.intervalMs || 60 * 60 * 1000);
  if (timer.unref) timer.unref();
  return { first, stop: () => clearInterval(timer), tick };
}

module.exports = { runBackup, prune, listBackups, latestBackupMs, scheduleBackups, KEEP, DAY_MS };
