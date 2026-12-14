'use strict';
// Dec 13, 2026 (Dannel), R56: the buyer covers the payment processing fee on
// refunds. refund = floor((paid - fee) * unused / coins), fee = round(paid * 2.9%) + 30.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createCoinStore } = require('../src/coins');
const F = require('../src/refund-fee');

function store() {
  const s = createCoinStore({});
  return s;
}
let n = 0;
function buy(s, accountId, packId, coins, cents) {
  n += 1;
  const r = s.creditPurchase({
    accountId, packId, coins, amountCents: cents, currency: 'usd', livemode: false,
    sessionId: `cs_fee_${n}`, paymentIntent: `pi_fee_${n}`, eventId: `evt_fee_${n}`,
  });
  assert.ok(r.ok !== false, JSON.stringify(r));
  return { lotId: r.lotId, pi: `pi_fee_${n}` };
}

test('R56 fee constants: Stripe standard US card pricing 2.9% + 30 cents, env can override', () => {
  assert.deepStrictEqual(F.feeSettings({}), { percent: 2.9, fixedCents: 30 });
  assert.deepStrictEqual(F.feeSettings({ CHINCHON_STRIPE_FEE_PERCENT: '3.5', CHINCHON_STRIPE_FEE_FIXED_CENTS: '25' }), { percent: 3.5, fixedCents: 25 });
  assert.deepStrictEqual([F.stripeFeeCents(499), F.stripeFeeCents(199), F.stripeFeeCents(999)], [44, 36, 59]);
});

// R57 (Dec 13, 2026) replaced R56's proportional partial refunds: only a wholly
// unused pack can be refunded, for the price minus the whole fee.
const CASES = [
  ['$4.99 pack, all 500 unused', 'coins-500', 500, 499, 44, 455],
  ['$1.99 pack, all 200 unused', 'coins-200', 200, 199, 36, 163],
  ['$9.99 pack, all 1000 unused', 'coins-1000', 1000, 999, 59, 940],
];

for (const [name, pack, coins, cents, fee, refund] of CASES) {
  test(`R56 quote: ${name} gives ${refund} cents and shows the fee`, () => {
    const s = store();
    const b = buy(s, 'u1', pack, coins, cents);
    const q = s.refundQuote(b.lotId);
    assert.deepStrictEqual(
      [q.ok, q.coins, q.cents, q.paidCents, q.feeCents, q.feeDeductedCents],
      [true, coins, refund, cents, fee, fee],
    );
  });

  test(`R56 pending path: ${name} still takes all ${coins} coins`, () => {
    const s = store();
    const b = buy(s, 'u1', pack, coins, cents);
    const q = s.refundQuote(b.lotId);
    // The script/admin flow notes the pending refund, then the webhook may land first.
    s.notePendingRefund(q.lotId, q.cents, q.coins);
    const r = s.applyRefund({ paymentIntent: b.pi, cumulativeCents: q.cents });
    assert.deepStrictEqual([r.coinsTaken, r.coinsShort, s.balance('u1'), s.lot(b.lotId).remaining], [coins, 0, 0, 0]);
  });

  test(`R56 dashboard refund: ${name} refunded directly in Stripe takes all ${coins} coins`, () => {
    const s = store();
    const b = buy(s, 'u1', pack, coins, cents);
    const q = s.refundQuote(b.lotId);
    const r = s.applyRefund({ paymentIntent: b.pi, cumulativeCents: q.cents });
    assert.deepStrictEqual([r.coinsTaken, r.partialRefund, s.lot(b.lotId).remaining], [coins, false, 0]);
  });
}

for (const [spent, unused] of [[300, 200], [200, 300]]) {
  test(`R57 replaces the partial refund: $4.99 pack with ${unused} of 500 unused is refused`, () => {
    const s = store();
    const b = buy(s, 'u1', 'coins-500', 500, 499);
    s.spend('u1', spent, ['x'], 'test');
    const q = s.refundQuote(b.lotId);
    assert.deepStrictEqual([q.ok, q.error, q.usedCoins], [false, 'pack-not-wholly-unused', spent]);
  });
}

test('R56 dashboard refund of the whole price still takes the whole pack', () => {
  const s = store();
  const b = buy(s, 'u1', 'coins-500', 500, 499);
  const r = s.applyRefund({ paymentIntent: b.pi, cumulativeCents: 499 });
  assert.strictEqual(r.coinsTaken, 500);
  assert.strictEqual(s.lot(b.lotId).status, 'refunded');
});

test('R56 a dispute is unchanged: it takes back every unused coin of the purchase', () => {
  const s = store();
  const b = buy(s, 'u1', 'coins-500', 500, 499);
  s.spend('u1', 200, ['x'], 'test');
  const r = s.applyDispute({ paymentIntent: b.pi });
  assert.strictEqual(r.coinsTaken, 300);
});
