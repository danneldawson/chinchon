'use strict';

// Coins (Dec 11, 2026, Dannel). Coins are BOUGHT ONLY: finished games give XP,
// never coins. They are spent on shop items, never cashed out, sold or sent to
// another player, and never expire. A bought pack can be refunded within
// 14 days of the purchase only if none of its coins have been used; there are
// no partial refunds (R57, Dec 13, 2026).
//
// Storage: one SQLite file (node:sqlite, built into Node 24) beside
// accounts.json on the Railway volume, in WAL mode.
//   - ledger: append-only (triggers refuse UPDATE and DELETE). Every change of
//     a balance is one row: bought, spent, refunded or adjust. balance_after
//     can never be negative.
//   - balances: the running total per account (CHECK coins >= 0), updated in
//     the same transaction as its ledger row.
//   - lots: one row per paid Checkout session, with the coins still unspent
//     from it, so a refund knows what is unused. Unique session and payment
//     ids, plus the unique Stripe event id, credit a payment exactly once.
//   - owned / equipped: what each account bought and what it uses.
//   - flags: accounts whose refunded or disputed coins were already spent.
// Spending takes coins from adjust credits first, then from the oldest lot,
// so the newest purchases stay refundable.
//
// R60 (Dec 13, 2026): every account created by sign-up gets 200 welcome
// (bonus) coins, once per email. They are a ledger row of type 'bonus' and a
// row in the bonus table (remaining welcome coins). They are not bought, not
// refundable and never counted in a refund. Shop spending uses welcome coins
// first, then adjust credits, then the oldest paid pack. A spend tagged
// 'tournament' never uses welcome coins (adjust credits and paid packs only).
//   - bonus: one row per account that was granted the welcome coins, with the
//     welcome coins still left. The email key is UNIQUE, so one email can
//     never be granted twice.

const fs = require('fs');
const refundFee = require('./refund-fee');
const shop = require('../public/deck-levels.js');
const path = require('path');

const REFUND_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const TYPES = ['bought', 'spent', 'refunded', 'adjust', 'bonus'];
const SIGNUP_BONUS = 200;
// Dec 15, 2026 (Dannel): only accounts created before 31 January 2027
// (midnight Pacific, UTC-8) get the welcome coins. Anyone who has them keeps them.
const WELCOME_UNTIL = Date.parse('2027-01-31T08:00:00Z');
const PACKS = Object.freeze([
  Object.freeze({ id: 'coins-200', coins: 200, cents: 199 }),
  Object.freeze({ id: 'coins-600', coins: 600, cents: 499 }),
]);
function packById(id) { return PACKS.find((p) => p.id === id) || null; }

function loadSqlite() {
  try { return require('node:sqlite'); } catch { return null; }
}

const SCHEMA = `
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
-- Premier Pass: one row per account, written only from verified Stripe
-- webhooks. Lifetime rows stay active with no expiry. Legacy subscription
-- columns remain so older records still load. Kept apart from the owned
-- table, so a revoked pass leaves only bought items.
CREATE TABLE IF NOT EXISTS passes (
  account_id TEXT PRIMARY KEY,
  customer_id TEXT,
  subscription_id TEXT,
  status TEXT NOT NULL DEFAULT 'none',
  current_period_end INTEGER NOT NULL DEFAULT 0,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  state_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  lifetime INTEGER NOT NULL DEFAULT 0,
  payment_intent TEXT,
  session_id TEXT
);
-- Pass Checkout sessions, to map a session back to its account.
CREATE TABLE IF NOT EXISTS pass_checkouts (
  session_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
-- 7-day Premier Pass trial: one row per account. Confirmed setup starts
-- access. Day 7 charges once unless cancelled. Restart-safe persisted state.
CREATE TABLE IF NOT EXISTS pass_trials (
  account_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending_setup',
  started_at INTEGER,
  ends_at INTEGER,
  customer_id TEXT,
  payment_method TEXT,
  setup_intent TEXT,
  session_id TEXT,
  cancel_token TEXT,
  reminder_sent_at INTEGER,
  charge_attempted_at INTEGER,
  charge_payment_intent TEXT,
  charge_key TEXT,
  fail_emailed_at INTEGER,
  needs_confirm INTEGER NOT NULL DEFAULT 0,
  cancelled_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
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
-- R60 (Dec 13, 2026): welcome coins granted at sign-up, and how many are left.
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

// Indexes run only after migrations. CREATE TABLE IF NOT EXISTS leaves an
// existing production table unchanged, so an index on a new column must wait
// until ALTER TABLE has added that column.
const INDEXES = `
CREATE INDEX IF NOT EXISTS ledger_account ON ledger(account_id, id);
CREATE INDEX IF NOT EXISTS passes_customer ON passes (customer_id);
CREATE INDEX IF NOT EXISTS passes_subscription ON passes (subscription_id);
CREATE INDEX IF NOT EXISTS passes_payment_intent ON passes (payment_intent);
`;

// R60: a coins.db made before R60 has a ledger CHECK without 'bonus'. SQLite
// cannot change a CHECK, so rebuild the ledger table once, keeping every row
// and the append-only triggers. Does nothing on a new or already migrated file.
function migrateLedgerBonusType(db) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ledger'").get();
  if (!row || /'bonus'/.test(String(row.sql))) return;
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`CREATE TABLE ledger_new (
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
)`);
    db.exec('INSERT INTO ledger_new (id, account_id, at, type, amount, balance_after, lot_id, idem_key, ref, note) SELECT id, account_id, at, type, amount, balance_after, lot_id, idem_key, ref, note FROM ledger');
    db.exec('DROP TABLE ledger');
    db.exec('ALTER TABLE ledger_new RENAME TO ledger');
    db.exec('CREATE INDEX IF NOT EXISTS ledger_account ON ledger(account_id, id)');
    db.exec("CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT, 'the coin ledger is append-only'); END");
    db.exec("CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT, 'the coin ledger is append-only'); END");
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* rolled back */ }
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

function tableColumns(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
}

// Idempotent: add each missing column, leave existing rows untouched.
function addMissingColumns(db, table, defs) {
  const cols = tableColumns(db, table);
  if (!cols.length) return;
  for (const [name, decl] of defs) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${decl}`);
  }
}

// Existing coins.db files created before the lifetime pass need the new columns.
// CREATE TABLE IF NOT EXISTS does not add columns to a table that already exists.
function migratePassLifetime(db) {
  addMissingColumns(db, 'passes', [
    ['lifetime', 'INTEGER NOT NULL DEFAULT 0'],
    ['payment_intent', 'TEXT'],
    ['session_id', 'TEXT'],
  ]);
}

function createCoinStore(opts = {}) {
  const sqlite = opts.sqlite || loadSqlite();
  if (!sqlite) throw new Error('node:sqlite is not available (Node 24 is required for coins)');
  const file = opts.file || ':memory:';
  const now = opts.now || (() => Date.now());
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new sqlite.DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  migrateLedgerBonusType(db);
  migratePassLifetime(db);
  db.exec(INDEXES);

  const q = {
    balance: db.prepare('SELECT coins FROM balances WHERE account_id = ?'),
    setBalance: db.prepare('INSERT INTO balances (account_id, coins) VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET coins = excluded.coins'),
    ledger: db.prepare('INSERT INTO ledger (account_id, at, type, amount, balance_after, lot_id, idem_key, ref, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    ledgerByKey: db.prepare('SELECT * FROM ledger WHERE idem_key = ?'),
    history: db.prepare('SELECT id, at, type, amount, balance_after AS balanceAfter, ref, note FROM ledger WHERE account_id = ? ORDER BY id DESC LIMIT ?'),
    event: db.prepare('SELECT * FROM stripe_events WHERE event_id = ?'),
    addEvent: db.prepare('INSERT INTO stripe_events (event_id, type, received_at, result) VALUES (?, ?, ?, ?)'),
    addCheckout: db.prepare('INSERT OR IGNORE INTO checkout_sessions (session_id, account_id, pack_id, created_at) VALUES (?, ?, ?, ?)'),
    checkout: db.prepare('SELECT * FROM checkout_sessions WHERE session_id = ?'),
    lotBySession: db.prepare('SELECT * FROM lots WHERE stripe_session_id = ?'),
    lotByPi: db.prepare('SELECT * FROM lots WHERE stripe_payment_intent = ?'),
    lot: db.prepare('SELECT * FROM lots WHERE id = ?'),
    lotsOf: db.prepare('SELECT * FROM lots WHERE account_id = ? ORDER BY id'),
    openLots: db.prepare('SELECT * FROM lots WHERE account_id = ? AND remaining > 0 ORDER BY id'),
    addLot: db.prepare('INSERT INTO lots (account_id, created_at, pack_id, coins, remaining, amount_cents, currency, livemode, stripe_session_id, stripe_payment_intent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    lotRemaining: db.prepare('UPDATE lots SET remaining = ? WHERE id = ?'),
    lotRefund: db.prepare('UPDATE lots SET remaining = ?, refunded_cents = ?, refunded_coins = ?, unrecovered_coins = ?, pending_cents = 0, pending_coins = 0, status = ? WHERE id = ?'),
    lotPending: db.prepare('UPDATE lots SET pending_cents = ?, pending_coins = ? WHERE id = ?'),
    owned: db.prepare('SELECT item_id FROM owned WHERE account_id = ? ORDER BY at, item_id'),
    owns: db.prepare('SELECT 1 FROM owned WHERE account_id = ? AND item_id = ?'),
    addOwned: db.prepare('INSERT OR IGNORE INTO owned (account_id, item_id, at, ledger_id) VALUES (?, ?, ?, ?)'),
    equipped: db.prepare('SELECT kind, item_id FROM equipped WHERE account_id = ?'),
    equip: db.prepare('INSERT INTO equipped (account_id, kind, item_id, at) VALUES (?, ?, ?, ?) ON CONFLICT(account_id, kind) DO UPDATE SET item_id = excluded.item_id, at = excluded.at'),
    bonus: db.prepare('SELECT * FROM bonus WHERE account_id = ?'),
    bonusByEmail: db.prepare('SELECT * FROM bonus WHERE email_key = ?'),
    addBonus: db.prepare('INSERT INTO bonus (account_id, email_key, granted, remaining, at) VALUES (?, ?, ?, ?, ?)'),
    bonusRemaining: db.prepare('UPDATE bonus SET remaining = ? WHERE account_id = ?'),
    addFlag: db.prepare('INSERT INTO flags (account_id, at, reason, ref) VALUES (?, ?, ?, ?)'),
    flags: db.prepare('SELECT at, reason, ref FROM flags WHERE account_id = ? ORDER BY id'),
    allFlags: db.prepare('SELECT account_id AS accountId, at, reason, ref FROM flags ORDER BY id'),
  };

  // One IMMEDIATE transaction; any throw rolls everything back.
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
      throw e;
    }
  }

  function balance(accountId) {
    const r = q.balance.get(String(accountId || ''));
    return r ? Number(r.coins) : 0;
  }
  // Write one ledger row and the new balance (inside a transaction).
  function post(accountId, type, amount, { lotId = null, key = null, ref = null, note = null } = {}) {
    if (!TYPES.includes(type)) throw new Error(`bad ledger type ${type}`);
    const after = balance(accountId) + amount;
    if (after < 0) throw Object.assign(new Error('balance would go below zero'), { code: 'insufficient' });
    const r = q.ledger.run(accountId, now(), type, amount, after, lotId, key, ref, note);
    q.setBalance.run(accountId, after);
    return { id: Number(r.lastInsertRowid), balance: after };
  }

  function bonusRemaining(accountId) {
    const r = q.bonus.get(String(accountId || ''));
    return r ? Number(r.remaining) : 0;
  }
  function setBonusRemaining(accountId, value) { q.bonusRemaining.run(Math.max(0, value), String(accountId)); }
  // Coins by kind: welcome (bonus), adjust credits, paid (in lots).
  function coinKinds(accountId) {
    const bal = balance(accountId);
    const inLots = q.openLots.all(String(accountId)).reduce((s, l) => s + Number(l.remaining), 0);
    const bonus = Math.min(bonusRemaining(accountId), Math.max(0, bal - inLots));
    return { balance: bal, bonus, paid: inLots, adjust: Math.max(0, bal - inLots - bonus) };
  }

  // R60: grant the 200 welcome coins once, when a new account is created at
  // sign-up. Idempotent: the account id (primary key), the email key (UNIQUE)
  // and the ledger idem key each stop a second grant. Never called for
  // accounts that already existed, and only while coins are on (the store
  // exists only then).
  function grantSignupBonus(accountId, email, at = now()) {
    if (!accountId) return { ok: false, error: 'no-account' };
    if (at >= WELCOME_UNTIL) return { ok: true, closed: true, granted: 0 };
    const id = String(accountId);
    const emailKey = String(email || '').trim().toLowerCase() || `account:${id}`;
    return tx(() => {
      // Dannel: "one name one email one bonus". The email key is checked on its
      // own, so a deleted and re-created account (new id, same email) gets none.
      if (q.bonusByEmail.get(emailKey) || q.bonus.get(id) || q.ledgerByKey.get(`bonus:signup:${id}`)) {
        return { ok: true, duplicate: true, granted: 0, balance: balance(id), bonus: bonusRemaining(id) };
      }
      q.addBonus.run(id, emailKey, SIGNUP_BONUS, SIGNUP_BONUS, now());
      const row = post(id, 'bonus', SIGNUP_BONUS, { key: `bonus:signup:${id}`, ref: 'signup', note: 'welcome coins (R60)' });
      return { ok: true, duplicate: false, granted: SIGNUP_BONUS, balance: row.balance, bonus: SIGNUP_BONUS };
    });
  }

  function recordCheckout(sessionId, accountId, packId) {
    q.addCheckout.run(String(sessionId), String(accountId), String(packId), now());
  }
  function checkoutSession(sessionId) { return q.checkout.get(String(sessionId)) || null; }

  // ---- Premier Pass ----------------------------------------------------
  const passRow = (r) => r ? {
    accountId: r.account_id, customerId: r.customer_id || null, subscriptionId: r.subscription_id || null,
    status: r.status, currentPeriodEnd: Number(r.current_period_end) || 0, cancelAtPeriodEnd: !!r.cancel_at_period_end,
    lifetime: !!r.lifetime, paymentIntent: r.payment_intent || null, sessionId: r.session_id || null,
    expiresAt: r.lifetime ? null : (Number(r.current_period_end) || null),
    stateAt: Number(r.state_at) || 0, updatedAt: Number(r.updated_at) || 0,
  } : null;
  function passFor(accountId) { return accountId ? passRow(db.prepare('SELECT * FROM passes WHERE account_id = ?').get(String(accountId))) : null; }
  function passByCustomer(customerId) { return customerId ? passRow(db.prepare('SELECT * FROM passes WHERE customer_id = ? ORDER BY updated_at DESC').get(String(customerId))) : null; }
  function passBySubscription(subscriptionId) { return subscriptionId ? passRow(db.prepare('SELECT * FROM passes WHERE subscription_id = ? ORDER BY updated_at DESC').get(String(subscriptionId))) : null; }
  function passByPaymentIntent(paymentIntent) { return paymentIntent ? passRow(db.prepare('SELECT * FROM passes WHERE payment_intent = ? ORDER BY updated_at DESC').get(String(paymentIntent))) : null; }
  function recordPassCheckout(sessionId, accountId) {
    db.prepare('INSERT OR IGNORE INTO pass_checkouts (session_id, account_id, created_at) VALUES (?, ?, ?)').run(String(sessionId), String(accountId), now());
  }
  function passCheckout(sessionId) { return sessionId ? db.prepare('SELECT session_id, account_id FROM pass_checkouts WHERE session_id = ?').get(String(sessionId)) || null : null; }

  // ---- Premier Pass 7-day trial ----------------------------------------
  const trialRow = (r) => r ? {
    accountId: r.account_id, status: r.status,
    startedAt: r.started_at == null ? null : Number(r.started_at),
    endsAt: r.ends_at == null ? null : Number(r.ends_at),
    customerId: r.customer_id || null, paymentMethod: r.payment_method || null,
    setupIntent: r.setup_intent || null, sessionId: r.session_id || null,
    cancelToken: r.cancel_token || null,
    reminderSentAt: r.reminder_sent_at == null ? null : Number(r.reminder_sent_at),
    chargeAttemptedAt: r.charge_attempted_at == null ? null : Number(r.charge_attempted_at),
    chargePaymentIntent: r.charge_payment_intent || null, chargeKey: r.charge_key || null,
    failEmailedAt: r.fail_emailed_at == null ? null : Number(r.fail_emailed_at),
    needsConfirm: !!r.needs_confirm, cancelledAt: r.cancelled_at == null ? null : Number(r.cancelled_at),
    createdAt: Number(r.created_at) || 0, updatedAt: Number(r.updated_at) || 0,
  } : null;
  function trialFor(accountId) {
    return accountId ? trialRow(db.prepare('SELECT * FROM pass_trials WHERE account_id = ?').get(String(accountId))) : null;
  }
  function trialBySession(sessionId) {
    return sessionId ? trialRow(db.prepare('SELECT * FROM pass_trials WHERE session_id = ?').get(String(sessionId))) : null;
  }
  function trialBySetupIntent(setupIntent) {
    return setupIntent ? trialRow(db.prepare('SELECT * FROM pass_trials WHERE setup_intent = ?').get(String(setupIntent))) : null;
  }
  function trialByCancelToken(token) {
    return token ? trialRow(db.prepare('SELECT * FROM pass_trials WHERE cancel_token = ?').get(String(token))) : null;
  }
  function trialByCustomer(customerId) {
    return customerId ? trialRow(db.prepare('SELECT * FROM pass_trials WHERE customer_id = ? ORDER BY updated_at DESC').get(String(customerId))) : null;
  }
  function trialByChargeIntent(paymentIntent) {
    return paymentIntent ? trialRow(db.prepare('SELECT * FROM pass_trials WHERE charge_payment_intent = ?').get(String(paymentIntent))) : null;
  }
  function listTrials() {
    return db.prepare('SELECT * FROM pass_trials').all().map(trialRow);
  }
  function saveTrial(p) {
    if (!p || !p.accountId) return { ok: false, error: 'no-account' };
    return tx(() => {
      const cur = trialFor(p.accountId);
      const pick = (v, old) => (v === undefined ? old : v);
      const tnow = now();
      const next = {
        status: pick(p.status, cur ? cur.status : 'pending_setup'),
        startedAt: pick(p.startedAt, cur ? cur.startedAt : null),
        endsAt: pick(p.endsAt, cur ? cur.endsAt : null),
        customerId: pick(p.customerId, cur ? cur.customerId : null),
        paymentMethod: pick(p.paymentMethod, cur ? cur.paymentMethod : null),
        setupIntent: pick(p.setupIntent, cur ? cur.setupIntent : null),
        sessionId: pick(p.sessionId, cur ? cur.sessionId : null),
        cancelToken: pick(p.cancelToken, cur ? cur.cancelToken : null),
        reminderSentAt: pick(p.reminderSentAt, cur ? cur.reminderSentAt : null),
        chargeAttemptedAt: pick(p.chargeAttemptedAt, cur ? cur.chargeAttemptedAt : null),
        chargePaymentIntent: pick(p.chargePaymentIntent, cur ? cur.chargePaymentIntent : null),
        chargeKey: pick(p.chargeKey, cur ? cur.chargeKey : null),
        failEmailedAt: pick(p.failEmailedAt, cur ? cur.failEmailedAt : null),
        needsConfirm: pick(p.needsConfirm, cur ? cur.needsConfirm : false) ? 1 : 0,
        cancelledAt: pick(p.cancelledAt, cur ? cur.cancelledAt : null),
        createdAt: cur ? cur.createdAt : tnow,
      };
      db.prepare(`INSERT INTO pass_trials (
        account_id, status, started_at, ends_at, customer_id, payment_method, setup_intent, session_id,
        cancel_token, reminder_sent_at, charge_attempted_at, charge_payment_intent, charge_key,
        fail_emailed_at, needs_confirm, cancelled_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET
        status = excluded.status, started_at = excluded.started_at, ends_at = excluded.ends_at,
        customer_id = excluded.customer_id, payment_method = excluded.payment_method,
        setup_intent = excluded.setup_intent, session_id = excluded.session_id,
        cancel_token = excluded.cancel_token, reminder_sent_at = excluded.reminder_sent_at,
        charge_attempted_at = excluded.charge_attempted_at, charge_payment_intent = excluded.charge_payment_intent,
        charge_key = excluded.charge_key, fail_emailed_at = excluded.fail_emailed_at,
        needs_confirm = excluded.needs_confirm, cancelled_at = excluded.cancelled_at, updated_at = excluded.updated_at`)
        .run(String(p.accountId), String(next.status), next.startedAt, next.endsAt, next.customerId, next.paymentMethod,
          next.setupIntent, next.sessionId, next.cancelToken, next.reminderSentAt, next.chargeAttemptedAt,
          next.chargePaymentIntent, next.chargeKey, next.failEmailedAt, next.needsConfirm, next.cancelledAt,
          next.createdAt, tnow);
      return { ok: true, trial: trialFor(p.accountId) };
    });
  }
  // Store pass state from a verified webhook. stateAt orders events: an older
  // event never overwrites a newer state. Fields left undefined keep their
  // stored value. A lifetime row is not overwritten by a later legacy
  // subscription event. Returns { ok, stale }.
  function savePass(p) {
    if (!p || !p.accountId) return { ok: false, error: 'no-account' };
    return tx(() => {
      const cur = passFor(p.accountId);
      const at = Number(p.stateAt) || 0;
      if (cur && at && cur.stateAt && at < cur.stateAt) return { ok: true, stale: true, pass: cur };
      if (cur && cur.lifetime && p.lifetime !== true && p.lifetime !== 1 && !p.revokeLifetime) {
        return { ok: true, stale: false, ignored: true, pass: cur };
      }
      const pick = (v, old) => (v === undefined ? old : v);
      const lifetime = pick(p.lifetime, cur ? cur.lifetime : false) ? 1 : 0;
      const next = {
        customerId: pick(p.customerId, cur ? cur.customerId : null),
        subscriptionId: pick(p.subscriptionId, cur ? cur.subscriptionId : null),
        status: pick(p.status, cur ? cur.status : 'none'),
        currentPeriodEnd: lifetime ? 0 : (pick(p.currentPeriodEnd, cur ? cur.currentPeriodEnd : 0) || 0),
        cancelAtPeriodEnd: lifetime ? 0 : (pick(p.cancelAtPeriodEnd, cur ? cur.cancelAtPeriodEnd : false) ? 1 : 0),
        lifetime,
        paymentIntent: pick(p.paymentIntent, cur ? cur.paymentIntent : null),
        sessionId: pick(p.sessionId, cur ? cur.sessionId : null),
        stateAt: Math.max(at, cur ? cur.stateAt : 0),
      };
      db.prepare('INSERT INTO passes (account_id, customer_id, subscription_id, status, current_period_end, cancel_at_period_end, state_at, updated_at, lifetime, payment_intent, session_id)'
        + ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        + ' ON CONFLICT(account_id) DO UPDATE SET customer_id = excluded.customer_id, subscription_id = excluded.subscription_id,'
        + ' status = excluded.status, current_period_end = excluded.current_period_end, cancel_at_period_end = excluded.cancel_at_period_end,'
        + ' state_at = excluded.state_at, updated_at = excluded.updated_at, lifetime = excluded.lifetime,'
        + ' payment_intent = excluded.payment_intent, session_id = excluded.session_id')
        .run(String(p.accountId), next.customerId, next.subscriptionId, String(next.status), Number(next.currentPeriodEnd), next.cancelAtPeriodEnd, next.stateAt, now(), next.lifetime, next.paymentIntent, next.sessionId);
      return { ok: true, stale: false, pass: passFor(p.accountId) };
    });
  }
  function revokePassByPayment({ paymentIntent, status = 'refunded', stateAt } = {}) {
    const cur = passByPaymentIntent(paymentIntent);
    if (!cur) return { ok: false, error: 'no-such-purchase' };
    if (cur.status === 'refunded' || cur.status === 'disputed' || cur.status === 'revoked') return { ok: true, duplicate: true, pass: cur };
    return savePass({
      accountId: cur.accountId, lifetime: true, revokeLifetime: true, status,
      paymentIntent: cur.paymentIntent, sessionId: cur.sessionId, customerId: cur.customerId,
      currentPeriodEnd: 0, cancelAtPeriodEnd: false, stateAt: stateAt || now(),
    });
  }
  function seenEvent(eventId) { return !!(eventId && q.event.get(String(eventId))); }
  function noteEvent(eventId, type, result) {
    if (eventId && !q.event.get(String(eventId))) q.addEvent.run(String(eventId), String(type || ''), now(), String(result || ''));
  }

  // A paid Checkout session (from the verified webhook only). Credits the
  // pack's coins once: a repeated event, session or payment is a no-op.
  function creditPurchase(p) {
    const pack = packById(p.packId);
    if (!pack) return { ok: false, error: 'unknown-pack' };
    if (!p.accountId || !p.sessionId) return { ok: false, error: 'missing-ids' };
    return tx(() => {
      if (seenEvent(p.eventId)) return { ok: true, duplicate: true };
      if (q.lotBySession.get(p.sessionId) || (p.paymentIntent && q.lotByPi.get(p.paymentIntent))) {
        noteEvent(p.eventId, 'checkout.session.completed', 'duplicate');
        return { ok: true, duplicate: true };
      }
      const lr = q.addLot.run(p.accountId, now(), pack.id, pack.coins, pack.coins, Math.floor(p.amountCents), String(p.currency || 'usd'), p.livemode ? 1 : 0, p.sessionId, p.paymentIntent || null);
      const lotId = Number(lr.lastInsertRowid);
      const row = post(p.accountId, 'bought', pack.coins, { lotId, key: `buy:${p.sessionId}`, ref: p.paymentIntent || p.sessionId, note: pack.id });
      noteEvent(p.eventId, 'checkout.session.completed', `credited ${pack.coins}`);
      return { ok: true, coins: pack.coins, balance: row.balance, lotId };
    });
  }

  // Spend coins atomically for one shop item (or a pack of items). R60 order:
  // welcome coins first, then adjust credits, then the oldest lots. Grants
  // every item in the same transaction. Returns { ok, balance } or { ok: false, error }.
  function spend(accountId, cost, itemIds, ref) {
    const ids = (Array.isArray(itemIds) ? itemIds : [itemIds]).map(String);
    if (!accountId) return { ok: false, error: 'not-signed-in' };
    if (!Number.isInteger(cost) || cost <= 0) return { ok: false, error: 'bad-price' };
    try {
      return tx(() => {
        const have = new Set(owned(accountId)); // includes items of retired bundles (R58)
        if (ids.every((i) => have.has(i))) return { ok: false, error: 'already-owned' };
        const bal = balance(accountId);
        if (bal < cost) return { ok: false, error: 'not-enough-coins', balance: bal, need: cost };
        const r = draw(accountId, cost, { allowBonus: true, ref, note: ids.join(',') });
        if (!r.ok) return r;
        for (const i of ids) q.addOwned.run(accountId, i, now(), r.lastId);
        return { ok: true, balance: balance(accountId), spent: cost, fromBonus: r.fromBonus };
      });
    } catch (e) {
      if (e && e.code === 'insufficient') return { ok: false, error: 'not-enough-coins' };
      throw e;
    }
  }

  // R60: the entitlement/spend hook for anything that is not a shop item.
  // purpose 'tournament': welcome coins can never pay for it; only adjust
  // credits (treated like paid coins) and paid packs, oldest first. Any other
  // purpose spends like the shop (welcome coins first). No items are granted.
  // There are no tournaments yet; this is the hook they will call.
  function spendFor(accountId, cost, purpose, ref) {
    if (!accountId) return { ok: false, error: 'not-signed-in' };
    if (!Number.isInteger(cost) || cost <= 0) return { ok: false, error: 'bad-price' };
    const tournament = purpose === 'tournament';
    try {
      return tx(() => {
        const k = coinKinds(accountId);
        const usable = tournament ? k.balance - k.bonus : k.balance;
        if (usable < cost) {
          return { ok: false, error: tournament && k.balance >= cost ? 'bonus-not-for-tournaments' : 'not-enough-coins', balance: k.balance, usable, need: cost };
        }
        const r = draw(accountId, cost, { allowBonus: !tournament, ref: ref || String(purpose || 'spend'), note: String(purpose || '') });
        if (!r.ok) return r;
        return { ok: true, balance: balance(accountId), spent: cost, fromBonus: r.fromBonus, purpose: String(purpose || '') };
      });
    } catch (e) {
      if (e && e.code === 'insufficient') return { ok: false, error: 'not-enough-coins' };
      throw e;
    }
  }
  // How many coins this account may use for a purpose.
  function spendableFor(accountId, purpose) {
    const k = coinKinds(accountId);
    return purpose === 'tournament' ? k.balance - k.bonus : k.balance;
  }

  // Inside a transaction: take `cost` coins in spending order and write the
  // ledger rows. Caller has checked the usable amount.
  function draw(accountId, cost, { allowBonus, ref, note }) {
    const k = coinKinds(accountId);
    const lots = q.openLots.all(accountId);
    let left = cost;
    let lastId = null;
    let fromBonus = 0;
    if (allowBonus && k.bonus > 0) {
      fromBonus = Math.min(left, k.bonus);
      lastId = post(accountId, 'spent', -fromBonus, { ref, note: note ? `${note} (welcome coins)` : 'welcome coins' }).id;
      setBonusRemaining(accountId, bonusRemaining(accountId) - fromBonus);
      left -= fromBonus;
    }
    // Coins not tied to a purchase and not welcome coins (adjust credits).
    const loose = Math.min(left, k.adjust);
    if (loose > 0) { lastId = post(accountId, 'spent', -loose, { ref, note }).id; left -= loose; }
    for (const l of lots) {
      if (left <= 0) break;
      const take = Math.min(left, Number(l.remaining));
      q.lotRemaining.run(Number(l.remaining) - take, l.id);
      lastId = post(accountId, 'spent', -take, { lotId: l.id, ref, note }).id;
      left -= take;
    }
    if (left > 0) throw Object.assign(new Error('lots do not cover the balance'), { code: 'insufficient' });
    return { ok: true, lastId, fromBonus };
  }

  // Promo coins (Dec 21, 2026): credited as adjust so they spend like bought
  // coins (welcome coins stay first, and tournaments can use them). The ledger
  // reason is promo_code:CODE. The idempotency key stops a second credit if
  // the same account retries the same code.
  function creditPromo(accountId, amount, code) {
    const n = Math.trunc(Number(amount) || 0);
    const promo = String(code || '').trim().toUpperCase();
    if (!accountId || !promo || n <= 0) return { ok: false, error: 'bad-promo' };
    const reason = `promo_code:${promo}`;
    const key = `promo:${accountId}:${promo}`;
    try {
      return tx(() => {
        if (q.ledgerByKey.get(key)) return { ok: true, duplicate: true, balance: balance(accountId), coins: 0 };
        const r = post(accountId, 'adjust', n, { key, ref: reason, note: reason });
        return { ok: true, duplicate: false, balance: r.balance, coins: n };
      });
    } catch (e) {
      if (e && e.code === 'insufficient') return { ok: false, error: 'not-enough-coins' };
      throw e;
    }
  }

  // A manual correction by the owner (admin only). A negative adjust never
  // takes the balance below zero.
  function adjust(accountId, amount, note, key) {
    const n = Math.trunc(Number(amount) || 0);
    if (!accountId || !n) return { ok: false, error: 'bad-adjust' };
    try {
      return tx(() => {
        if (key && q.ledgerByKey.get(key)) return { ok: true, duplicate: true, balance: balance(accountId) };
        if (n < 0) {
          // Take it from loose coins, then from lots, newest first. R60: loose
          // coins are adjust credits and welcome coins; adjust credits go
          // first, then welcome coins (their remaining count follows).
          const lots = q.openLots.all(accountId).reverse();
          const k = coinKinds(accountId);
          const fromBonus = Math.min(k.bonus, Math.max(0, -n - k.adjust));
          if (fromBonus > 0) setBonusRemaining(accountId, bonusRemaining(accountId) - fromBonus);
          let left = Math.max(0, -n - k.adjust - k.bonus);
          for (const l of lots) {
            if (left <= 0) break;
            const take = Math.min(left, Number(l.remaining));
            q.lotRemaining.run(Number(l.remaining) - take, l.id);
            left -= take;
          }
        }
        const r = post(accountId, 'adjust', n, { key: key || null, note: String(note || '') });
        return { ok: true, balance: r.balance };
      });
    } catch (e) {
      if (e && e.code === 'insufficient') return { ok: false, error: 'not-enough-coins' };
      throw e;
    }
  }

  function lotView(l) {
    if (!l) return null;
    const ageMs = now() - Number(l.created_at);
    const inWindow = ageMs <= REFUND_WINDOW_MS;
    // R57: only a whole, untouched pack is refundable, and nothing of it refunded yet.
    const refundable = l.status === 'active' && Number(l.remaining) === Number(l.coins) && Number(l.refunded_cents) === 0 ? Number(l.coins) : 0;
    return {
      id: Number(l.id), accountId: l.account_id, createdAt: Number(l.created_at), packId: l.pack_id,
      coins: Number(l.coins), remaining: Number(l.remaining), amountCents: Number(l.amount_cents), currency: l.currency,
      livemode: !!l.livemode, sessionId: l.stripe_session_id, paymentIntent: l.stripe_payment_intent,
      refundedCents: Number(l.refunded_cents), refundedCoins: Number(l.refunded_coins), unrecoveredCoins: Number(l.unrecovered_coins),
      status: l.status, refundWindowEndsAt: Number(l.created_at) + REFUND_WINDOW_MS,
      refundableNow: inWindow ? refundable : 0,
    };
  }
  function lots(accountId) { return q.lotsOf.all(String(accountId)).map(lotView); }
  function lot(lotId) { return lotView(q.lot.get(Number(lotId))); }

  // What a refund of a purchase would be right now.
  // R57 (Dec 13, 2026): a pack is refundable only if it is wholly unused (none of
  // its coins spent) and within 14 days; no partial refunds. The refund is the
  // pack price minus the buyer's share of Stripe's fee (R56).
  // Which coins count as "used" from a pack: spending takes adjust credits first,
  // then the oldest pack first, so a newer pack can be wholly unused while an
  // older one is partly spent. A pack counts as used if any of its coins were
  // spent, or if some of its money was already refunded.
  function refundQuote(lotId) {
    const l = lot(lotId);
    if (!l) return { ok: false, error: 'no-such-purchase', message: 'No purchase with that id.' };
    if (l.status === 'refunded' || l.status === 'disputed') return { ok: false, error: 'already-' + l.status, message: `This purchase is already ${l.status}.` };
    if (l.status === 'partly-refunded' || l.refundedCents > 0) return { ok: false, error: 'already-partly-refunded', message: 'Part of this purchase was already refunded, so it cannot be refunded again.' };
    if (now() - l.createdAt > REFUND_WINDOW_MS) return { ok: false, error: 'outside-14-days', message: 'This purchase is more than 14 days old, so it can no longer be refunded.' };
    if (!l.paymentIntent) return { ok: false, error: 'no-payment-id', message: 'This purchase has no Stripe payment id.' };
    if (l.remaining < l.coins) {
      return { ok: false, error: 'pack-not-wholly-unused', message: `${l.coins - l.remaining} of this pack's ${l.coins} coins have been used. A pack can be refunded only if none of its coins have been used; there are no partial refunds.`, usedCoins: l.coins - l.remaining, coins: l.coins };
    }
    if (l.remaining <= 0) return { ok: false, error: 'nothing-unused', message: 'Nothing is left of this purchase.' };
    const feeCents = refundFee.stripeFeeCents(l.amountCents);
    const cents = refundFee.netCents(l.amountCents);
    if (cents <= 0) return { ok: false, error: 'too-small', message: 'The refund would be zero after the fee.' };
    return {
      ok: true, lotId: l.id, coins: l.coins, cents,
      paidCents: l.amountCents, grossCents: l.amountCents, feeCents, feeDeductedCents: feeCents,
      paymentIntent: l.paymentIntent, accountId: l.accountId,
    };
  }
  // Remember a refund we are about to ask Stripe for, so the webhook that may
  // arrive first takes exactly those coins.
  function notePendingRefund(lotId, cents, coins) {
    q.lotPending.run(Math.floor(cents), Math.floor(coins), Number(lotId));
  }

  // Money went back to the buyer: cumulativeCents is the charge's total
  // refunded so far (Stripe's amount_refunded). Claws back the matching coins
  // once, never below zero; coins already spent are flagged, not taken.
  function applyRefund({ paymentIntent, lotId, cumulativeCents, coins: exactCoins, ref }) {
    return tx(() => {
      const raw = lotId ? q.lot.get(Number(lotId)) : q.lotByPi.get(String(paymentIntent || ''));
      if (!raw) return { ok: false, error: 'no-such-purchase' };
      const l = lotView(raw);
      const total = Math.min(l.amountCents, Math.floor(Number(cumulativeCents) || 0));
      const extraCents = total - l.refundedCents;
      if (extraCents <= 0) return { ok: true, duplicate: true, lotId: l.id };
      let want;
      let partial = false;
      if (Number.isInteger(exactCoins)) want = exactCoins;
      else if (raw.pending_cents > 0 && Number(raw.pending_cents) === extraCents) want = Number(raw.pending_coins);
      else {
        // R57: a refund made directly in the Stripe dashboard. Money already
        // went back, so take back this pack's coins that are still unspent.
        // A dashboard refund of our fee-adjusted whole-pack amount (price minus
        // fee) or of the whole price is the expected case. Any other amount is a
        // partial refund, which the policy no longer offers: the pack's unspent
        // coins are still removed so the ledger follows the money, and the
        // account is flagged for the owner to check.
        want = l.coins - l.refundedCoins - l.unrecoveredCoins;
        const expected = refundFee.netCents(l.amountCents);
        partial = total !== expected && total < l.amountCents;
      }
      want = Math.max(0, Math.min(want, l.coins - l.refundedCoins - l.unrecoveredCoins));
      const take = Math.min(want, l.remaining, balance(l.accountId));
      const short = want - take;
      if (take > 0) post(l.accountId, 'refunded', -take, { lotId: l.id, ref: ref || l.paymentIntent, note: `refund ${extraCents} cents` });
      if (short > 0) q.addFlag.run(l.accountId, now(), `refund: ${short} coins already spent`, ref || l.paymentIntent);
      if (partial) q.addFlag.run(l.accountId, now(), `partial refund in Stripe: ${total} of ${l.amountCents} cents returned; unspent coins of the pack removed (no partial refunds, R57)`, ref || l.paymentIntent);
      const refundedCoins = l.refundedCoins + take;
      const status = total >= l.amountCents ? 'refunded' : 'partly-refunded';
      q.lotRefund.run(l.remaining - take, total, refundedCoins, l.unrecoveredCoins + short, status, l.id);
      return { ok: true, lotId: l.id, coinsTaken: take, coinsShort: short, balance: balance(l.accountId), flagged: short > 0 || partial, partialRefund: partial };
    });
  }

  // A chargeback was opened: take back every unused coin of that purchase and
  // flag the account if some were already spent. Once per purchase.
  function applyDispute({ paymentIntent, ref }) {
    return tx(() => {
      const raw = q.lotByPi.get(String(paymentIntent || ''));
      if (!raw) return { ok: false, error: 'no-such-purchase' };
      const l = lotView(raw);
      if (l.status === 'disputed') return { ok: true, duplicate: true, lotId: l.id };
      const owed = l.coins - l.refundedCoins - l.unrecoveredCoins;
      const take = Math.min(owed, l.remaining, balance(l.accountId));
      const short = owed - take;
      if (take > 0) post(l.accountId, 'refunded', -take, { lotId: l.id, ref: ref || l.paymentIntent, note: 'dispute' });
      if (short > 0) q.addFlag.run(l.accountId, now(), `dispute: ${short} coins already spent`, ref || l.paymentIntent);
      else q.addFlag.run(l.accountId, now(), 'dispute opened', ref || l.paymentIntent);
      q.lotRefund.run(l.remaining - take, l.refundedCents, l.refundedCoins + take, l.unrecoveredCoins + short, 'disputed', l.id);
      return { ok: true, lotId: l.id, coinsTaken: take, coinsShort: short, balance: balance(l.accountId), flagged: true };
    });
  }

  // Retired bundle ids (R58) count as their items, so a bundle bought earlier
  // never loses its buyer anything. Stored rows are left as they are.
  function owned(accountId) { return shop.expandOwned(q.owned.all(String(accountId || '')).map((r) => r.item_id)); }
  function owns(accountId, itemId) { return !!q.owns.get(String(accountId || ''), String(itemId)); }
  function equipped(accountId) {
    const out = {};
    for (const r of q.equipped.all(String(accountId || ''))) out[r.kind] = r.item_id;
    return out;
  }
  function equip(accountId, kind, itemId) { q.equip.run(String(accountId), String(kind), String(itemId), now()); }
  function history(accountId, limit = 30) { return q.history.all(String(accountId || ''), Math.max(1, Math.min(200, limit))); }
  function flags(accountId) { return accountId ? q.flags.all(String(accountId)) : q.allFlags.all(); }

  // Integrity check: each balance equals the sum of its ledger rows.
  function verify() {
    const bad = db.prepare(`SELECT b.account_id AS accountId, b.coins AS cached, COALESCE(SUM(l.amount), 0) AS ledger
      FROM balances b LEFT JOIN ledger l ON l.account_id = b.account_id GROUP BY b.account_id HAVING cached <> ledger`).all();
    const ok = db.prepare('PRAGMA integrity_check').get();
    return { ok: !bad.length && ok && Object.values(ok)[0] === 'ok', mismatches: bad };
  }
  // A consistent copy of the whole database (safe while the server runs).
  function backupTo(dest) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (fs.existsSync(dest)) fs.unlinkSync(dest);
    db.prepare('VACUUM INTO ?').run(dest);
    return dest;
  }
  function close() { try { db.close(); } catch { /* closed */ } }

  return {
    file, db, balance, recordCheckout, checkoutSession, seenEvent, noteEvent, creditPurchase, spend, adjust, creditPromo,
    lots, lot, refundQuote, notePendingRefund, applyRefund, applyDispute, owned, owns, equipped, equip,
    grantSignupBonus, bonusRemaining, coinKinds, spendFor, spendableFor,
    passFor, passByCustomer, passBySubscription, passByPaymentIntent, recordPassCheckout, passCheckout, savePass, revokePassByPayment,
    trialFor, trialBySession, trialBySetupIntent, trialByCancelToken, trialByCustomer, trialByChargeIntent, listTrials, saveTrial,
    now,
    history, flags, verify, backupTo, close,
  };
}

// coins.db: CHINCHON_COINS_DB, else beside the state file on the volume, else
// in memory (development and tests).
function coinsFileFromEnv(env = process.env) {
  if (env.CHINCHON_COINS_DB) return env.CHINCHON_COINS_DB;
  if (env.CHINCHON_STATE_FILE) return path.join(path.dirname(env.CHINCHON_STATE_FILE), 'coins.db');
  return ':memory:';
}

module.exports = { createCoinStore, coinsFileFromEnv, loadSqlite, PACKS, packById, REFUND_WINDOW_MS, TYPES, SIGNUP_BONUS, WELCOME_UNTIL };
