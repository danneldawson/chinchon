'use strict';
// Dec 26, 2026: production coins.sqlite already had a passes table from the
// yearly All-access pass. CREATE TABLE IF NOT EXISTS left that table without
// lifetime / payment_intent / session_id, then CREATE INDEX on payment_intent
// threw "no such column: payment_intent" and turned the whole Coins module off.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createCoinStore, loadSqlite } = require('../src/coins');
const pass = require('../src/pass');

// Exact pre-PR-#102 schema: passes has no lifetime, payment_intent, or session_id.
const PRE_LIFETIME_SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS balances (
  account_id TEXT PRIMARY KEY,
  coins INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0)
);
CREATE TABLE IF NOT EXISTS lots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  pack_id TEXT NOT NULL,
  coins INTEGER NOT NULL CHECK (coins > 0),
  remaining INTEGER NOT NULL CHECK (remaining >= 0 AND remaining <= coins),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL,
  livemode INTEGER NOT NULL DEFAULT 0,
  stripe_session_id TEXT NOT NULL UNIQUE,
  stripe_payment_intent TEXT UNIQUE,
  refunded_cents INTEGER NOT NULL DEFAULT 0,
  refunded_coins INTEGER NOT NULL DEFAULT 0,
  unrecovered_coins INTEGER NOT NULL DEFAULT 0,
  pending_cents INTEGER NOT NULL DEFAULT 0,
  pending_coins INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'partly-refunded', 'refunded', 'disputed'))
);
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('bought', 'spent', 'refunded', 'adjust', 'bonus')),
  amount INTEGER NOT NULL CHECK (amount <> 0),
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  lot_id INTEGER REFERENCES lots(id),
  idem_key TEXT UNIQUE,
  ref TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS ledger_account ON ledger(account_id, id);
CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON ledger
  BEGIN SELECT RAISE(ABORT, 'the coin ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON ledger
  BEGIN SELECT RAISE(ABORT, 'the coin ledger is append-only'); END;
CREATE TABLE IF NOT EXISTS stripe_events (
  event_id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  result TEXT
);
CREATE TABLE IF NOT EXISTS passes (
  account_id TEXT PRIMARY KEY,
  customer_id TEXT,
  subscription_id TEXT,
  status TEXT NOT NULL DEFAULT 'none',
  current_period_end INTEGER NOT NULL DEFAULT 0,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  state_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS passes_customer ON passes (customer_id);
CREATE INDEX IF NOT EXISTS passes_subscription ON passes (subscription_id);
CREATE TABLE IF NOT EXISTS pass_checkouts (
  session_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS checkout_sessions (
  session_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  pack_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS owned (
  account_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  ledger_id INTEGER,
  PRIMARY KEY (account_id, item_id)
);
CREATE TRIGGER IF NOT EXISTS owned_no_delete BEFORE DELETE ON owned
  BEGIN SELECT RAISE(ABORT, 'owned items are never taken away'); END;
CREATE TABLE IF NOT EXISTS equipped (
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('deck', 'back', 'table')),
  item_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (account_id, kind)
);
CREATE TABLE IF NOT EXISTS bonus (
  account_id TEXT PRIMARY KEY,
  email_key TEXT NOT NULL UNIQUE,
  granted INTEGER NOT NULL CHECK (granted > 0),
  remaining INTEGER NOT NULL CHECK (remaining >= 0 AND remaining <= granted),
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref TEXT
);
`;

function writePreLifetimeDb(file) {
  const sqlite = loadSqlite();
  assert.ok(sqlite, 'node:sqlite is required');
  const db = new sqlite.DatabaseSync(file);
  db.exec(PRE_LIFETIME_SCHEMA);
  db.exec(`
INSERT INTO balances (account_id, coins) VALUES ('acct-coins', 600);
INSERT INTO lots (account_id, created_at, pack_id, coins, remaining, amount_cents, currency, livemode, stripe_session_id, stripe_payment_intent)
  VALUES ('acct-coins', 1000, 'coins-600', 600, 600, 499, 'usd', 0, 'cs_old_pack', 'pi_old_pack');
INSERT INTO ledger (account_id, at, type, amount, balance_after, lot_id, idem_key, ref, note)
  VALUES ('acct-coins', 1000, 'bought', 600, 600, 1, 'buy:cs_old_pack', 'pi_old_pack', 'coins-600');
INSERT INTO owned (account_id, item_id, at, ledger_id) VALUES ('acct-coins', 'deck-hispania', 1000, 1);
INSERT INTO passes (account_id, customer_id, subscription_id, status, current_period_end, cancel_at_period_end, state_at, updated_at)
  VALUES ('acct-pass', 'cus_old', 'sub_old', 'active', 1893456000000, 0, 50, 50);
INSERT INTO pass_checkouts (session_id, account_id, created_at) VALUES ('cs_old_pass', 'acct-pass', 50);
`);
  const cols = db.prepare('PRAGMA table_info(passes)').all().map((c) => c.name);
  assert.deepStrictEqual(cols, [
    'account_id', 'customer_id', 'subscription_id', 'status',
    'current_period_end', 'cancel_at_period_end', 'state_at', 'updated_at',
  ]);
  db.close();
}

test('a pre-lifetime coins.sqlite opens, keeps rows, and can grant or revoke a lifetime pass', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coins-migrate-'));
  const file = path.join(dir, 'coins.sqlite');
  try {
    writePreLifetimeDb(file);

    let s;
    assert.doesNotThrow(() => { s = createCoinStore({ file }); });
    const cols = s.db.prepare('PRAGMA table_info(passes)').all().map((c) => c.name);
    assert.ok(cols.includes('lifetime'));
    assert.ok(cols.includes('payment_intent'));
    assert.ok(cols.includes('session_id'));
    const indexes = s.db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'passes'").all().map((r) => r.name);
    assert.ok(indexes.includes('passes_payment_intent'));

    assert.strictEqual(s.balance('acct-coins'), 600);
    assert.strictEqual(s.history('acct-coins').length, 1);
    assert.strictEqual(s.history('acct-coins')[0].amount, 600);
    assert.strictEqual(s.lots('acct-coins')[0].paymentIntent, 'pi_old_pack');
    assert.strictEqual(s.owns('acct-coins', 'deck-hispania'), true);
    assert.ok(s.verify().ok);

    const legacy = s.passFor('acct-pass');
    assert.strictEqual(legacy.accountId, 'acct-pass');
    assert.strictEqual(legacy.customerId, 'cus_old');
    assert.strictEqual(legacy.subscriptionId, 'sub_old');
    assert.strictEqual(legacy.status, 'active');
    assert.strictEqual(legacy.currentPeriodEnd, 1893456000000);
    assert.strictEqual(legacy.lifetime, false);
    assert.strictEqual(legacy.paymentIntent, null);
    assert.strictEqual(legacy.sessionId, null);
    assert.strictEqual(s.passCheckout('cs_old_pass').account_id, 'acct-pass');

    const granted = s.savePass({
      accountId: 'acct-life', customerId: 'cus_life', lifetime: true, status: 'active',
      paymentIntent: 'pi_life_migrate', sessionId: 'cs_life_migrate',
      currentPeriodEnd: 0, cancelAtPeriodEnd: false, stateAt: 100,
    });
    assert.strictEqual(granted.ok, true);
    const life = s.passFor('acct-life');
    assert.strictEqual(life.lifetime, true);
    assert.strictEqual(life.paymentIntent, 'pi_life_migrate');
    assert.strictEqual(life.sessionId, 'cs_life_migrate');
    assert.strictEqual(life.expiresAt, null);
    assert.strictEqual(pass.isPassActive(life), true);
    assert.strictEqual(s.passByPaymentIntent('pi_life_migrate').accountId, 'acct-life');

    const revoked = s.revokePassByPayment({ paymentIntent: 'pi_life_migrate', status: 'refunded', stateAt: 200 });
    assert.strictEqual(revoked.ok, true);
    assert.strictEqual(s.passFor('acct-life').status, 'refunded');
    assert.strictEqual(pass.isPassActive(s.passFor('acct-life')), false);
    assert.strictEqual(s.revokePassByPayment({ paymentIntent: 'pi_life_migrate' }).duplicate, true);

    s.close();

    const again = createCoinStore({ file });
    assert.strictEqual(again.balance('acct-coins'), 600);
    assert.strictEqual(again.passFor('acct-pass').subscriptionId, 'sub_old');
    assert.strictEqual(again.passFor('acct-life').status, 'refunded');
    again.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
