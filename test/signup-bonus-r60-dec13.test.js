'use strict';
// R60 (Dec 13, 2026, Dannel): "start every sign up account with a 200 coin in
// their account, the free 200 cannot be used towards tournaments."
// Engine: welcome coins granted once, idempotent, spending order (welcome,
// adjust, oldest paid pack), R57 refunds with welcome coins present, welcome
// coins never refunded, the tournament hook never uses welcome coins, and a
// ledger made before R60 is migrated.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createCoinStore, TYPES, SIGNUP_BONUS, loadSqlite } = require('../src/coins');

const DAY = 24 * 60 * 60 * 1000;
function store() {
  const clock = { t: Date.UTC(2026, 11, 13) };
  return { s: createCoinStore({ now: () => clock.t }), clock };
}
let k = 0;
function buy(s, accountId, packId) {
  k += 1;
  const packs = { 'coins-200': [200, 199], 'coins-500': [500, 499], 'coins-1000': [1000, 999] };
  return s.creditPurchase({ eventId: `evt_b${k}`, sessionId: `cs_b${k}`, paymentIntent: `pi_b${k}`, accountId, packId, amountCents: packs[packId][1], currency: 'usd' });
}

test('R60: the ledger knows the bonus type and the welcome grant is 200', () => {
  assert.deepStrictEqual(TYPES, ['bought', 'spent', 'refunded', 'adjust', 'bonus']);
  assert.strictEqual(SIGNUP_BONUS, 200);
  const { s } = store();
  assert.throws(() => s.db.prepare("INSERT INTO ledger (account_id, at, type, amount, balance_after) VALUES ('a', 1, 'earned', 10, 10)").run(), /CHECK/);
});

test('R60: sign-up grants 200 welcome coins once; retries and the same email never grant twice', () => {
  const { s } = store();
  const g = s.grantSignupBonus('acc1', 'Ana@Example.com');
  assert.deepStrictEqual([g.ok, g.duplicate, g.granted, g.balance], [true, false, 200, 200]);
  for (let i = 0; i < 3; i += 1) assert.strictEqual(s.grantSignupBonus('acc1', 'ana@example.com').duplicate, true);
  // Same email on another account id (should never happen, but guarded).
  assert.strictEqual(s.grantSignupBonus('acc2', 'ANA@example.com').duplicate, true);
  assert.strictEqual(s.balance('acc1'), 200);
  assert.strictEqual(s.balance('acc2'), 0);
  assert.strictEqual(s.bonusRemaining('acc1'), 200);
  const h = s.history('acc1');
  assert.strictEqual(h.length, 1);
  assert.deepStrictEqual([h[0].type, h[0].amount], ['bonus', 200]);
  assert.ok(s.verify().ok);
});

test('R60: no backfill: an account that existed before gets nothing unless it is granted at creation', () => {
  const { s } = store();
  buy(s, 'old', 'coins-500');
  assert.strictEqual(s.bonusRemaining('old'), 0);
  assert.strictEqual(s.balance('old'), 500);
  assert.deepStrictEqual(s.coinKinds('old'), { balance: 500, bonus: 0, paid: 500, adjust: 0 });
});

test('R60: shop spending uses welcome coins first, then adjust credits, then the oldest paid pack', () => {
  const { s, clock } = store();
  s.grantSignupBonus('u', 'u@example.com');
  const a = buy(s, 'u', 'coins-200');
  clock.t += DAY;
  const b = buy(s, 'u', 'coins-500');
  s.adjust('u', 50, 'goodwill');
  assert.deepStrictEqual(s.coinKinds('u'), { balance: 950, bonus: 200, paid: 700, adjust: 50 });
  // 150: all from welcome coins; both packs untouched.
  const sp = s.spend('u', 150, ['green-felt'], 'shop');
  assert.deepStrictEqual([sp.ok, sp.fromBonus], [true, 150]);
  assert.strictEqual(s.bonusRemaining('u'), 50);
  assert.strictEqual(s.lot(a.lotId).remaining, 200);
  assert.strictEqual(s.lot(b.lotId).remaining, 500);
  assert.ok(s.refundQuote(a.lotId).ok, 'paid pack still wholly unused');
  // 120 more: 50 welcome + 50 adjust + 20 from the oldest pack.
  s.spend('u', 120, ['x2'], 'shop');
  assert.strictEqual(s.bonusRemaining('u'), 0);
  assert.strictEqual(s.lot(a.lotId).remaining, 180);
  assert.strictEqual(s.lot(b.lotId).remaining, 500);
  assert.strictEqual(s.refundQuote(a.lotId).error, 'pack-not-wholly-unused');
  assert.ok(s.refundQuote(b.lotId).ok, 'newer pack still wholly unused');
  assert.ok(s.verify().ok);
});

test('R60: R57 refund still works with welcome coins present, and welcome coins are never part of a refund', () => {
  const { s } = store();
  s.grantSignupBonus('u', 'u@example.com');
  const a = buy(s, 'u', 'coins-500');
  assert.strictEqual(s.balance('u'), 700);
  const q = s.refundQuote(a.lotId);
  assert.deepStrictEqual([q.ok, q.coins, q.cents], [true, 500, 455], 'quote is the pack only, welcome coins not counted');
  const r = s.applyRefund({ lotId: a.lotId, cumulativeCents: q.cents, coins: q.coins, ref: 're_1' });
  assert.strictEqual(r.coinsTaken, 500);
  assert.strictEqual(s.balance('u'), 200, 'welcome coins stay');
  assert.strictEqual(s.bonusRemaining('u'), 200);
  assert.ok(s.verify().ok);
  // Spending welcome coins never makes a paid pack "used".
  const { s: s2 } = store();
  s2.grantSignupBonus('v', 'v@example.com');
  const p = buy(s2, 'v', 'coins-200');
  s2.spend('v', 200, ['stained-glass'], 'shop');
  assert.strictEqual(s2.bonusRemaining('v'), 0);
  assert.ok(s2.refundQuote(p.lotId).ok);
});

test('R60: a dispute takes back the paid pack only', () => {
  const { s } = store();
  s.grantSignupBonus('u', 'u@example.com');
  buy(s, 'u', 'coins-200');
  const pi = s.lots('u')[0].paymentIntent;
  s.applyDispute({ paymentIntent: pi, ref: 'dp' });
  assert.strictEqual(s.balance('u'), 200);
  assert.strictEqual(s.bonusRemaining('u'), 200);
});

test('R60: the tournament hook never draws welcome coins; adjust and paid coins only', () => {
  const { s } = store();
  s.grantSignupBonus('u', 'u@example.com');
  assert.strictEqual(s.spendableFor('u', 'tournament'), 0);
  assert.strictEqual(s.spendableFor('u', 'shop'), 200);
  const r = s.spendFor('u', 100, 'tournament', 'tourney:1');
  assert.deepStrictEqual([r.ok, r.error], [false, 'bonus-not-for-tournaments']);
  assert.strictEqual(s.balance('u'), 200);
  assert.strictEqual(s.bonusRemaining('u'), 200);
  // With a paid pack, the entry comes from the pack, not the welcome coins.
  const a = buy(s, 'u', 'coins-200');
  assert.strictEqual(s.spendableFor('u', 'tournament'), 200);
  const ok = s.spendFor('u', 150, 'tournament', 'tourney:2');
  assert.deepStrictEqual([ok.ok, ok.fromBonus], [true, 0]);
  assert.strictEqual(s.lot(a.lotId).remaining, 50);
  assert.strictEqual(s.bonusRemaining('u'), 200);
  // 100 more would need welcome coins: refused, nothing changes.
  assert.strictEqual(s.spendFor('u', 100, 'tournament').error, 'bonus-not-for-tournaments');
  assert.strictEqual(s.lot(a.lotId).remaining, 50);
  assert.strictEqual(s.spendFor('u', 500, 'tournament').error, 'not-enough-coins');
  // Admin adjust credits count like paid coins for tournaments.
  s.adjust('u', 60, 'goodwill');
  assert.ok(s.spendFor('u', 100, 'tournament').ok);
  assert.strictEqual(s.bonusRemaining('u'), 200);
  assert.ok(s.verify().ok);
  // A non-tournament purpose spends like the shop.
  const { s: s3 } = store();
  s3.grantSignupBonus('w', 'w@example.com');
  assert.ok(s3.spendFor('w', 50, 'other').ok);
  assert.strictEqual(s3.bonusRemaining('w'), 150);
});

test('R60: a negative admin adjust reduces adjust credits first, then welcome coins, and keeps the count right', () => {
  const { s } = store();
  s.grantSignupBonus('u', 'u@example.com');
  s.adjust('u', 30, 'goodwill');
  s.adjust('u', -50, 'correction');
  assert.deepStrictEqual(s.coinKinds('u'), { balance: 180, bonus: 180, paid: 0, adjust: 0 });
  assert.ok(s.verify().ok);
});

test('R60: a coins.db made before R60 is migrated: rows kept, append-only kept, bonus allowed', () => {
  const sqlite = loadSqlite();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r60-'));
  const file = path.join(dir, 'coins.db');
  const db = new sqlite.DatabaseSync(file);
  db.exec(`CREATE TABLE ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('bought', 'spent', 'refunded', 'adjust')),
  amount INTEGER NOT NULL CHECK (amount <> 0),
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  lot_id INTEGER,
  idem_key TEXT UNIQUE,
  ref TEXT,
  note TEXT
);
CREATE TABLE balances (account_id TEXT PRIMARY KEY, coins INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0));
CREATE TRIGGER ledger_no_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT, 'the coin ledger is append-only'); END;
CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT, 'the coin ledger is append-only'); END;
INSERT INTO ledger (account_id, at, type, amount, balance_after) VALUES ('old', 1, 'adjust', 40, 40);
INSERT INTO balances VALUES ('old', 40);`);
  db.close();
  const s = createCoinStore({ file });
  assert.strictEqual(s.balance('old'), 40);
  assert.strictEqual(s.history('old').length, 1);
  assert.strictEqual(s.bonusRemaining('old'), 0, 'no backfill on migration');
  assert.throws(() => s.db.exec('DELETE FROM ledger'), /append-only/);
  assert.throws(() => s.db.exec('UPDATE ledger SET amount = 1'), /append-only/);
  assert.strictEqual(s.grantSignupBonus('new', 'new@example.com').granted, 200);
  assert.ok(s.verify().ok);
  s.close();
  const again = createCoinStore({ file });
  assert.strictEqual(again.balance('new'), 200);
  assert.strictEqual(again.grantSignupBonus('new', 'new@example.com').duplicate, true);
  again.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('R60: one email one bonus, forever: different casing or spaces never grant again', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r60-email-'));
  const file = path.join(dir, 'coins.db');
  let s = createCoinStore({ file });
  assert.strictEqual(s.grantSignupBonus('acc_a', '  Maria@Example.COM ').granted, 200);
  assert.strictEqual(s.grantSignupBonus('acc_a', 'maria@example.com').duplicate, true);
  assert.strictEqual(s.grantSignupBonus('acc_b', 'MARIA@example.com').duplicate, true);
  assert.strictEqual(s.balance('acc_b'), 0);
  // Account deleted and re-created: new account id, same email. The grant
  // record is keyed to the email and survives reopening the database.
  s.close();
  s = createCoinStore({ file });
  const again = s.grantSignupBonus('acc_c_new_id', 'maria@example.com');
  assert.deepStrictEqual([again.duplicate, again.granted], [true, 0]);
  assert.strictEqual(s.balance('acc_c_new_id'), 0);
  assert.strictEqual(s.balance('acc_a'), 200);
  assert.strictEqual(s.db.prepare('SELECT COUNT(*) AS n FROM bonus').get().n, 1);
  s.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
