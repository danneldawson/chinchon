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

const fs = require('fs');
const refundFee = require('./refund-fee');
const shop = require('../public/deck-levels.js');
const path = require('path');

const REFUND_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const TYPES = ['bought', 'spent', 'refunded', 'adjust'];
const PACKS = Object.freeze([
  Object.freeze({ id: 'coins-200', coins: 200, cents: 199 }),
  Object.freeze({ id: 'coins-500', coins: 500, cents: 499 }),
  Object.freeze({ id: 'coins-1000', coins: 1000, cents: 999 }),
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
  type TEXT NOT NULL CHECK (type IN ('bought', 'spent', 'refunded', 'adjust')),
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
-- R59 (Dec 13, 2026): the yearly All-access pass (Stripe subscription).
-- One row per account, written only from verified Stripe webhooks. Kept apart
-- from the owned table, so when the pass lapses only bought items remain.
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
-- Subscription Checkout sessions, to map a session back to its account.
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
CREATE TABLE IF NOT EXISTS flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref TEXT
);
`;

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

  function recordCheckout(sessionId, accountId, packId) {
    q.addCheckout.run(String(sessionId), String(accountId), String(packId), now());
  }
  function checkoutSession(sessionId) { return q.checkout.get(String(sessionId)) || null; }

  // ---- R59 All-access pass --------------------------------------------
  const passRow = (r) => r ? {
    accountId: r.account_id, customerId: r.customer_id || null, subscriptionId: r.subscription_id || null,
    status: r.status, currentPeriodEnd: Number(r.current_period_end) || 0, cancelAtPeriodEnd: !!r.cancel_at_period_end,
    stateAt: Number(r.state_at) || 0, updatedAt: Number(r.updated_at) || 0,
  } : null;
  function passFor(accountId) { return accountId ? passRow(db.prepare('SELECT * FROM passes WHERE account_id = ?').get(String(accountId))) : null; }
  function passByCustomer(customerId) { return customerId ? passRow(db.prepare('SELECT * FROM passes WHERE customer_id = ? ORDER BY updated_at DESC').get(String(customerId))) : null; }
  function passBySubscription(subscriptionId) { return subscriptionId ? passRow(db.prepare('SELECT * FROM passes WHERE subscription_id = ? ORDER BY updated_at DESC').get(String(subscriptionId))) : null; }
  function recordPassCheckout(sessionId, accountId) {
    db.prepare('INSERT OR IGNORE INTO pass_checkouts (session_id, account_id, created_at) VALUES (?, ?, ?)').run(String(sessionId), String(accountId), now());
  }
  function passCheckout(sessionId) { return sessionId ? db.prepare('SELECT session_id, account_id FROM pass_checkouts WHERE session_id = ?').get(String(sessionId)) || null : null; }
  // Store what Stripe says about the subscription. stateAt orders events: an
  // older event never overwrites a newer state. Fields left undefined keep
  // their stored value. Returns { ok, stale }.
  function savePass(p) {
    if (!p || !p.accountId) return { ok: false, error: 'no-account' };
    return tx(() => {
      const cur = passFor(p.accountId);
      const at = Number(p.stateAt) || 0;
      if (cur && at && cur.stateAt && at < cur.stateAt) return { ok: true, stale: true, pass: cur };
      const pick = (v, old) => (v === undefined ? old : v);
      const next = {
        customerId: pick(p.customerId, cur ? cur.customerId : null),
        subscriptionId: pick(p.subscriptionId, cur ? cur.subscriptionId : null),
        status: pick(p.status, cur ? cur.status : 'none'),
        currentPeriodEnd: pick(p.currentPeriodEnd, cur ? cur.currentPeriodEnd : 0) || 0,
        cancelAtPeriodEnd: pick(p.cancelAtPeriodEnd, cur ? cur.cancelAtPeriodEnd : false) ? 1 : 0,
        stateAt: Math.max(at, cur ? cur.stateAt : 0),
      };
      db.prepare('INSERT INTO passes (account_id, customer_id, subscription_id, status, current_period_end, cancel_at_period_end, state_at, updated_at)'
        + ' VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        + ' ON CONFLICT(account_id) DO UPDATE SET customer_id = excluded.customer_id, subscription_id = excluded.subscription_id,'
        + ' status = excluded.status, current_period_end = excluded.current_period_end, cancel_at_period_end = excluded.cancel_at_period_end,'
        + ' state_at = excluded.state_at, updated_at = excluded.updated_at')
        .run(String(p.accountId), next.customerId, next.subscriptionId, String(next.status), Number(next.currentPeriodEnd), next.cancelAtPeriodEnd, next.stateAt, now());
      return { ok: true, stale: false, pass: passFor(p.accountId) };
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

  // Spend coins atomically for one shop item (or a pack of items). Takes adjust
  // credits first, then the oldest lots. Grants every item in the same
  // transaction. Returns { ok, balance } or { ok: false, error }.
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
        const lots = q.openLots.all(accountId);
        const inLots = lots.reduce((s, l) => s + Number(l.remaining), 0);
        let left = cost;
        let lastId = null;
        // Coins not tied to a purchase (adjust credits) go first.
        const loose = Math.min(left, Math.max(0, bal - inLots));
        if (loose > 0) { lastId = post(accountId, 'spent', -loose, { ref, note: ids.join(',') }).id; left -= loose; }
        for (const l of lots) {
          if (left <= 0) break;
          const take = Math.min(left, Number(l.remaining));
          q.lotRemaining.run(Number(l.remaining) - take, l.id);
          lastId = post(accountId, 'spent', -take, { lotId: l.id, ref, note: ids.join(',') }).id;
          left -= take;
        }
        if (left > 0) throw Object.assign(new Error('lots do not cover the balance'), { code: 'insufficient' });
        for (const i of ids) q.addOwned.run(accountId, i, now(), lastId);
        return { ok: true, balance: balance(accountId), spent: cost };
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
          // Take it from loose coins, then from lots, newest first.
          const lots = q.openLots.all(accountId).reverse();
          const inLots = lots.reduce((s, l) => s + Number(l.remaining), 0);
          let left = Math.max(0, -n - Math.max(0, balance(accountId) - inLots));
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
    file, db, balance, recordCheckout, checkoutSession, seenEvent, noteEvent, creditPurchase, spend, adjust,
    lots, lot, refundQuote, notePendingRefund, applyRefund, applyDispute, owned, owns, equipped, equip,
    passFor, passByCustomer, passBySubscription, recordPassCheckout, passCheckout, savePass,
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

module.exports = { createCoinStore, coinsFileFromEnv, loadSqlite, PACKS, packById, REFUND_WINDOW_MS, TYPES };
