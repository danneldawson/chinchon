'use strict';
// Dec 11, 2026: daily backups of the volume: coins.db (VACUUM INTO) and
// accounts.json in backups/YYYY-MM-DD/, newest 30 kept. The app sleeps when
// idle on Railway, so a backup also runs at boot when the last one is stale.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('../src/backups');
const { createCoinStore } = require('../src/coins');

const DAY = 24 * 60 * 60 * 1000;
function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'bk-')); }

test('a backup copies coins.db and accounts.json, marked DONE, and restores', () => {
  const dir = tmp();
  try {
    const coins = createCoinStore({ file: path.join(dir, 'coins.db') });
    coins.creditPurchase({ eventId: 'e', sessionId: 's', paymentIntent: 'p', accountId: 'u1', packId: 'coins-200', amountCents: 199 });
    const acc = path.join(dir, 'accounts.json');
    fs.writeFileSync(acc, '{"accounts":{},"sessions":{}}');
    const r = B.runBackup({ dir: path.join(dir, 'backups'), coins, accountsFile: acc, now: Date.UTC(2026, 11, 11, 12) });
    assert.strictEqual(path.basename(r.dir), '2026-12-11');
    assert.deepStrictEqual(r.files, ['coins.db', 'accounts.json']);
    assert.ok(fs.existsSync(path.join(r.dir, 'DONE')));
    const restored = createCoinStore({ file: path.join(r.dir, 'coins.db') });
    assert.strictEqual(restored.balance('u1'), 200);
    restored.close();
    assert.strictEqual(fs.readFileSync(path.join(r.dir, 'accounts.json'), 'utf8'), '{"accounts":{},"sessions":{}}');
    // Same day again overwrites cleanly.
    B.runBackup({ dir: path.join(dir, 'backups'), coins, accountsFile: acc, now: Date.UTC(2026, 11, 11, 20) });
    assert.deepStrictEqual(B.listBackups(path.join(dir, 'backups')), ['2026-12-11']);
    coins.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('only the newest 30 backups are kept', () => {
  const dir = tmp();
  try {
    const start = Date.UTC(2026, 0, 1);
    for (let i = 0; i < 35; i++) B.runBackup({ dir, coins: null, accountsFile: null, now: start + i * DAY });
    const list = B.listBackups(dir);
    assert.strictEqual(list.length, 30);
    assert.strictEqual(list[0], '2026-01-06');
    assert.strictEqual(list[29], '2026-02-04');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the schedule backs up at boot when stale, then not again within a day', () => {
  const dir = tmp();
  try {
    const log = { log() {}, error() {} };
    let t = Date.UTC(2026, 11, 11, 3);
    const s1 = B.scheduleBackups({ dir, coins: null, accountsFile: null, now: () => t, log });
    assert.ok(s1.first, 'first boot writes a backup');
    assert.strictEqual(s1.tick(), null, 'fresh: nothing to do');
    s1.stop();
    // DONE's mtime is the real clock; step the fake clock a day past it.
    t = fs.statSync(path.join(dir, '2026-12-11', 'DONE')).mtimeMs + DAY + 1;
    const s2 = B.scheduleBackups({ dir, coins: null, accountsFile: null, now: () => t, log });
    assert.ok(s2.first, 'stale after a day asleep: backs up at boot');
    s2.stop();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a failed backup is logged and never throws', () => {
  const dir = tmp();
  try {
    const blocker = path.join(dir, 'a-file');
    fs.writeFileSync(blocker, 'x'); // a file where the backup folder should go
    const errors = [];
    const s = B.scheduleBackups({ dir: path.join(blocker, 'backups'), coins: null, accountsFile: null, log: { log() {}, error: (...a) => errors.push(a.join(' ')) } });
    s.stop();
    assert.strictEqual(s.first, null);
    assert.match(errors[0], /\[backup\] failed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
