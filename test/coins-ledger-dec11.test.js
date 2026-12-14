'use strict';
// Dec 11, 2026 (Dannel): the coin ledger. Coins are bought only (games give
// XP, never coins); the ledger has exactly four types: bought, spent,
// refunded, adjust. It is append-only and a balance can never go below zero.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createCoinStore, PACKS, REFUND_WINDOW_MS, TYPES, coinsFileFromEnv } = require('../src/coins');

const DAY = 24 * 60 * 60 * 1000;
function store(t0 = Date.UTC(2026, 11, 11)) {
  const clock = { t: t0 };
  const s = createCoinStore({ now: () => clock.t });
  return { s, clock };
}
let k = 0;
function buy(s, accountId, packId = 'coins-500', extra = {}) {
  k += 1;
  const pack = PACKS.find((p) => p.id === packId);
  return s.creditPurchase({ eventId: `evt_${k}`, sessionId: `cs_${k}`, paymentIntent: `pi_${k}`, accountId, packId, amountCents: pack.cents, currency: 'usd', ...extra });
}

test('packs are 200/$1.99, 500/$4.99, 1000/$9.99 and the ledger has only bought, spent, refunded, adjust, bonus (R60)', () => {
  assert.deepStrictEqual(PACKS.map((p) => [p.coins, p.cents]), [[200, 199], [500, 499], [1000, 999]]);
  assert.deepStrictEqual(TYPES, ['bought', 'spent', 'refunded', 'adjust', 'bonus']);
  const { s } = store();
  assert.throws(() => s.db.prepare("INSERT INTO ledger (account_id, at, type, amount, balance_after) VALUES ('a', 1, 'earned', 10, 10)").run(), /CHECK/);
});

test('no game ever earns coins: nothing in the server or the store awards them', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const award = server.slice(server.indexOf('function awardMatchXp'), server.indexOf('function awardMatchXp') + 3000);
  assert.doesNotMatch(award, /coins|creditPurchase|adjust\(/, 'match end awards XP only');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'coins.js'), 'utf8');
  assert.doesNotMatch(src, /'earned'|earnCoins|COINS_PER_/);
});

test('a purchase is credited exactly once (event, session and payment ids are unique)', () => {
  const { s } = store();
  const r = s.creditPurchase({ eventId: 'evt_a', sessionId: 'cs_a', paymentIntent: 'pi_a', accountId: 'u1', packId: 'coins-500', amountCents: 499 });
  assert.deepStrictEqual([r.ok, r.coins, r.balance], [true, 500, 500]);
  assert.ok(s.creditPurchase({ eventId: 'evt_a', sessionId: 'cs_a', paymentIntent: 'pi_a', accountId: 'u1', packId: 'coins-500', amountCents: 499 }).duplicate, 'same event');
  assert.ok(s.creditPurchase({ eventId: 'evt_b', sessionId: 'cs_a', paymentIntent: 'pi_a', accountId: 'u1', packId: 'coins-500', amountCents: 499 }).duplicate, 'same session, new event');
  assert.ok(s.creditPurchase({ eventId: 'evt_c', sessionId: 'cs_c', paymentIntent: 'pi_a', accountId: 'u1', packId: 'coins-500', amountCents: 499 }).duplicate, 'same payment');
  assert.strictEqual(s.balance('u1'), 500);
  assert.strictEqual(s.history('u1').length, 1);
  assert.strictEqual(s.creditPurchase({ eventId: 'e', sessionId: 's', accountId: 'u1', packId: 'coins-7', amountCents: 1 }).error, 'unknown-pack');
});

test('the ledger is append-only and balances never go below zero', () => {
  const { s } = store();
  buy(s, 'u1', 'coins-200');
  assert.throws(() => s.db.exec("UPDATE ledger SET amount = 9999"), /append-only/);
  assert.throws(() => s.db.exec('DELETE FROM ledger'), /append-only/);
  assert.throws(() => s.db.exec("UPDATE balances SET coins = -1 WHERE account_id = 'u1'"), /CHECK/);
  s.db.exec("INSERT INTO owned (account_id, item_id, at) VALUES ('u9', 'birra', 1)");
  assert.throws(() => s.db.exec('DELETE FROM owned'), /never taken away/);
  assert.deepStrictEqual(s.spend('u1', 201, ['horizonte'], 'x'), { ok: false, error: 'not-enough-coins', balance: 200, need: 201 });
  assert.strictEqual(s.adjust('u1', -500, 'too much').error, 'not-enough-coins');
  assert.strictEqual(s.balance('u1'), 200);
  assert.ok(s.verify().ok);
});

test('spending is atomic, grants the items, and refuses a second buy of the same item', () => {
  const { s } = store();
  buy(s, 'u1', 'coins-500');
  const r = s.spend('u1', 200, ['horizonte'], 'shop:horizonte');
  assert.deepStrictEqual([r.ok, r.balance], [true, 300]);
  assert.deepStrictEqual(s.owned('u1'), ['horizonte']);
  assert.strictEqual(s.spend('u1', 200, ['horizonte'], 'again').error, 'already-owned');
  assert.strictEqual(s.balance('u1'), 300);
  // A failed spend changes nothing.
  assert.strictEqual(s.spend('u1', 500, ['birra'], 'x').error, 'not-enough-coins');
  assert.deepStrictEqual(s.owned('u1'), ['horizonte']);
  assert.strictEqual(s.history('u1').length, 2);
  assert.ok(s.verify().ok);
});

test('spending takes adjust credits first, then the oldest purchase, so newer ones stay refundable', () => {
  const { s, clock } = store();
  const a = buy(s, 'u1', 'coins-200');
  clock.t += DAY;
  const b = buy(s, 'u1', 'coins-500');
  s.adjust('u1', 50, 'goodwill');
  s.spend('u1', 300, ['x1'], 'test');
  assert.strictEqual(s.lot(a.lotId).remaining, 0, 'oldest first');
  assert.strictEqual(s.lot(b.lotId).remaining, 450, '50 from adjust, 200 from lot a, 50 from lot b');
  assert.strictEqual(s.balance('u1'), 450);
});

test('refund quote: only a wholly unused pack, only within 14 days, price minus fee', () => {
  const { s, clock } = store();
  const r = buy(s, 'u1', 'coins-500');
  // R57 (Dec 13): the whole unused $4.99 pack: 499 - 44 = 455.
  assert.deepStrictEqual(((q) => [q.ok, q.coins, q.cents])(s.refundQuote(r.lotId)), [true, 500, 455]);
  clock.t += REFUND_WINDOW_MS;
  assert.ok(s.refundQuote(r.lotId).ok, 'day 14 exactly is still inside');
  clock.t += 1;
  assert.strictEqual(s.refundQuote(r.lotId).error, 'outside-14-days');
  assert.strictEqual(REFUND_WINDOW_MS, 14 * DAY);
  const { s: s3 } = store();
  const r3 = buy(s3, 'u3', 'coins-500');
  s3.spend('u3', 200, ['horizonte'], 'x');
  // R57: any coin used means no refund (was a partial refund of 300 coins).
  assert.strictEqual(s3.refundQuote(r3.lotId).error, 'pack-not-wholly-unused');
  const { s: s2 } = store();
  const r2 = buy(s2, 'u2', 'coins-200');
  s2.spend('u2', 200, ['horizonte'], 'x');
  assert.strictEqual(s2.refundQuote(r2.lotId).error, 'pack-not-wholly-unused');
});

test('applyRefund is idempotent on the cumulative refunded amount and never goes below zero', () => {
  const { s } = store();
  const r = buy(s, 'u1', 'coins-500', { paymentIntent: 'pi_r' });
  s.spend('u1', 200, ['horizonte'], 'x');
  // R57: a dashboard refund removes the pack's unspent coins; 273 cents is a
  // partial amount, so the account is flagged for review.
  const a = s.applyRefund({ paymentIntent: 'pi_r', cumulativeCents: 273 });
  // The 200 spent coins cannot be taken back, so they are counted as short.
  assert.deepStrictEqual([a.coinsTaken, a.coinsShort, a.balance, a.partialRefund], [300, 200, 0, true]);
  assert.ok(s.applyRefund({ paymentIntent: 'pi_r', cumulativeCents: 273 }).duplicate, 'same total again');
  // The rest of the money goes back later: the spent coins were already
  // counted as short above, so nothing more is taken and the balance stays 0.
  const b = s.applyRefund({ paymentIntent: 'pi_r', cumulativeCents: 499 });
  assert.deepStrictEqual([b.coinsTaken, b.coinsShort, b.balance], [0, 0, 0]);
  assert.strictEqual(s.lot(r.lotId).status, 'refunded');
  // R57: flagged once for the spent coins and once for the partial amount.
  assert.strictEqual(s.flags('u1').length, 2);
  assert.ok(s.verify().ok);
  assert.deepStrictEqual(s.history('u1').map((h) => h.type), ['refunded', 'spent', 'bought']);
});

test('a dispute takes back unused coins once and flags the account', () => {
  const { s } = store();
  const r = buy(s, 'u1', 'coins-500', { paymentIntent: 'pi_d' });
  s.spend('u1', 100, ['x'], 'x');
  const d = s.applyDispute({ paymentIntent: 'pi_d' });
  assert.deepStrictEqual([d.coinsTaken, d.coinsShort, d.balance, d.flagged], [400, 100, 0, true]);
  assert.ok(s.applyDispute({ paymentIntent: 'pi_d' }).duplicate);
  assert.strictEqual(s.lot(r.lotId).status, 'disputed');
  assert.strictEqual(s.refundQuote(r.lotId).error, 'already-disputed');
  assert.strictEqual(s.applyDispute({ paymentIntent: 'pi_none' }).error, 'no-such-purchase');
});

test('a file database uses WAL, survives a reopen, and backs up with VACUUM INTO', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coins-'));
  try {
    const file = path.join(dir, 'coins.db');
    const s = createCoinStore({ file });
    assert.strictEqual(Object.values(s.db.prepare('PRAGMA journal_mode').get())[0], 'wal');
    s.creditPurchase({ eventId: 'e1', sessionId: 's1', paymentIntent: 'p1', accountId: 'u1', packId: 'coins-1000', amountCents: 999 });
    s.backupTo(path.join(dir, 'b', 'copy.db'));
    s.close();
    const again = createCoinStore({ file });
    assert.strictEqual(again.balance('u1'), 1000);
    again.close();
    const copy = createCoinStore({ file: path.join(dir, 'b', 'copy.db') });
    assert.strictEqual(copy.balance('u1'), 1000);
    assert.ok(copy.verify().ok);
    copy.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('coins.db lives beside the state file unless CHINCHON_COINS_DB is set', () => {
  assert.strictEqual(coinsFileFromEnv({ CHINCHON_STATE_FILE: '/data/rooms.json' }), path.join('/data', 'coins.db'));
  assert.strictEqual(coinsFileFromEnv({ CHINCHON_COINS_DB: '/x/c.db', CHINCHON_STATE_FILE: '/data/rooms.json' }), '/x/c.db');
  assert.strictEqual(coinsFileFromEnv({}), ':memory:');
});
