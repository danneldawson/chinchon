'use strict';
// Dec 13, 2026 (Dannel), R57: "Coins are refundable only if the pack bought in
// the shop is wholly unused; no partial refunds." Still within 14 days, still
// minus the buyer's share of Stripe's fee (R56): refund = price - fee,
// fee = round(price * 2.9%) + 30.
const test = require('node:test');
const assert = require('node:assert');
const { createCoinStore, REFUND_WINDOW_MS } = require('../src/coins');

const DAY = 24 * 60 * 60 * 1000;
function store() {
  const clock = { t: Date.UTC(2026, 11, 13) };
  return { s: createCoinStore({ now: () => clock.t }), clock };
}
let n = 0;
function buy(s, accountId, packId, coins, cents) {
  n += 1;
  const r = s.creditPurchase({
    accountId, packId, coins, amountCents: cents, currency: 'usd', livemode: false,
    sessionId: `cs_r57_${n}`, paymentIntent: `pi_r57_${n}`, eventId: `evt_r57_${n}`,
  });
  assert.ok(r.ok !== false, JSON.stringify(r));
  return { lotId: r.lotId, pi: `pi_r57_${n}` };
}

for (const [pack, coins, cents, refund] of [['coins-500', 500, 499, 455], ['coins-200', 200, 199, 163], ['coins-1000', 1000, 999, 940]]) {
  test(`R57 whole unused pack: \$${(cents / 100).toFixed(2)} / ${coins} coins refunds ${refund} cents`, () => {
    const { s } = store();
    const b = buy(s, 'u1', pack, coins, cents);
    const q = s.refundQuote(b.lotId);
    assert.deepStrictEqual([q.ok, q.coins, q.cents], [true, coins, refund]);
    assert.strictEqual(s.lot(b.lotId).refundableNow, coins);
    // The refund takes back the whole pack.
    s.notePendingRefund(q.lotId, q.cents, q.coins);
    const r = s.applyRefund({ lotId: b.lotId, cumulativeCents: q.cents, coins: q.coins });
    assert.deepStrictEqual([r.coinsTaken, s.balance('u1')], [coins, 0]);
    assert.strictEqual(s.refundQuote(b.lotId).ok, false);
    assert.ok(s.verify().ok);
  });
}

test('R57 a pack with some coins spent (200 of 500) is refused, with a clear message', () => {
  const { s } = store();
  const b = buy(s, 'u1', 'coins-500', 500, 499);
  s.spend('u1', 200, ['horizonte'], 'test');
  const q = s.refundQuote(b.lotId);
  assert.strictEqual(q.ok, false);
  assert.strictEqual(q.error, 'pack-not-wholly-unused');
  assert.match(q.message, /200 of this pack's 500 coins have been used/);
  assert.match(q.message, /no partial refunds/);
  assert.strictEqual(s.lot(b.lotId).refundableNow, 0);
  assert.strictEqual(s.balance('u1'), 300, 'nothing changed');
});

test('R57 a wholly used pack is refused', () => {
  const { s } = store();
  const b = buy(s, 'u1', 'coins-200', 200, 199);
  s.spend('u1', 200, ['horizonte'], 'test');
  assert.strictEqual(s.refundQuote(b.lotId).error, 'pack-not-wholly-unused');
});

test('R57 past 14 days a wholly unused pack is refused', () => {
  const { s, clock } = store();
  const b = buy(s, 'u1', 'coins-500', 500, 499);
  clock.t += REFUND_WINDOW_MS;
  assert.strictEqual(s.refundQuote(b.lotId).ok, true, 'day 14 exactly is still inside');
  clock.t += 1;
  const q = s.refundQuote(b.lotId);
  assert.deepStrictEqual([q.ok, q.error], [false, 'outside-14-days']);
  assert.strictEqual(s.lot(b.lotId).refundableNow, 0);
});

test('R57 two packs: spending uses the oldest first, so only the untouched newer pack is refundable', () => {
  const { s } = store();
  const a = buy(s, 'u1', 'coins-500', 500, 499);
  const b = buy(s, 'u1', 'coins-200', 200, 199);
  s.spend('u1', 200, ['horizonte'], 'test'); // all from the oldest pack
  assert.deepStrictEqual([s.lot(a.lotId).remaining, s.lot(b.lotId).remaining], [300, 200]);
  assert.strictEqual(s.refundQuote(a.lotId).error, 'pack-not-wholly-unused');
  const q = s.refundQuote(b.lotId);
  assert.deepStrictEqual([q.ok, q.coins, q.cents], [true, 200, 163]);
  assert.deepStrictEqual(s.lots('u1').map((l) => l.refundableNow), [0, 200]);
});

test('R57 two packs: spending past the oldest pack reaches the newer one, then neither is refundable', () => {
  const { s } = store();
  const a = buy(s, 'u1', 'coins-200', 200, 199);
  const b = buy(s, 'u1', 'coins-1000', 1000, 999);
  s.spend('u1', 500, ['deck'], 'test');
  assert.strictEqual(s.refundQuote(a.lotId).error, 'pack-not-wholly-unused');
  assert.strictEqual(s.refundQuote(b.lotId).error, 'pack-not-wholly-unused');
});

test('R57 dashboard refund of the fee-adjusted whole-pack amount removes the pack, not flagged as partial', () => {
  const { s } = store();
  const b = buy(s, 'u1', 'coins-1000', 1000, 999);
  const r = s.applyRefund({ paymentIntent: b.pi, cumulativeCents: 940 });
  assert.deepStrictEqual([r.coinsTaken, r.partialRefund, s.balance('u1'), s.flags('u1').length], [1000, false, 0, 0]);
});

test('R57 dashboard partial refund: does not crash, removes the pack unspent coins and flags the account', () => {
  const { s } = store();
  const a = buy(s, 'u1', 'coins-500', 500, 499);
  const b = buy(s, 'u1', 'coins-200', 200, 199);
  const r = s.applyRefund({ paymentIntent: a.pi, cumulativeCents: 100 });
  assert.deepStrictEqual([r.ok, r.coinsTaken, r.partialRefund, r.flagged], [true, 500, true, true]);
  assert.strictEqual(s.balance('u1'), 200, 'the other pack is untouched');
  assert.strictEqual(s.lot(b.lotId).remaining, 200);
  assert.match(s.flags('u1')[0].reason, /partial refund in Stripe: 100 of 499 cents/);
  assert.strictEqual(s.refundQuote(a.lotId).ok, false);
  assert.ok(s.applyRefund({ paymentIntent: a.pi, cumulativeCents: 100 }).duplicate);
  assert.ok(s.verify().ok);
});

