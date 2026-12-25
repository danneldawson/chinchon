'use strict';
// Dec 14, 2026: Stripe Managed Payments (Stripe is seller of record), behind CHINCHON_STRIPE_MANAGED=on.
const test = require('node:test');
const assert = require('node:assert');
const stripe = require('../src/stripe');
const coinsMod = require('../src/coins');
const passMod = require('../src/pass');

function capture() {
  const calls = [];
  stripe.setFetch(async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' }) }; });
  return calls;
}
const args = { key: 'sk_test_x', accountId: 'acc1', email: 'a@b.c', successUrl: 'https://x/s', cancelUrl: 'https://x/c' };

test('managedOn reads CHINCHON_STRIPE_MANAGED', () => {
  assert.strictEqual(stripe.managedOn({}), false);
  assert.strictEqual(stripe.managedOn({ CHINCHON_STRIPE_MANAGED: 'off' }), false);
  assert.strictEqual(stripe.managedOn({ CHINCHON_STRIPE_MANAGED: 'on' }), true);
  assert.strictEqual(stripe.managedOn({ CHINCHON_STRIPE_MANAGED: ' TRUE ' }), true);
});

test('coin pack checkout with Managed Payments sends enabled flag, tax code and basil version', async () => {
  const calls = capture();
  try {
    await stripe.createCheckoutSession({ ...args, pack: coinsMod.packById('coins-200'), managed: true });
    const f = new URLSearchParams(calls[0].init.body);
    assert.strictEqual(f.get('managed_payments[enabled]'), 'true');
    assert.strictEqual(f.get('line_items[0][price_data][product_data][tax_code]'), stripe.TAX_CODE_COINS);
    assert.strictEqual(f.get('line_items[0][price_data][unit_amount]'), '199');
    assert.strictEqual(f.get('automatic_tax[enabled]'), null);
    assert.strictEqual(calls[0].init.headers['Stripe-Version'], stripe.MANAGED_API_VERSION);
  } finally { stripe.setFetch(null); }
});

test('coin pack checkout without Managed Payments is unchanged', async () => {
  const calls = capture();
  try {
    await stripe.createCheckoutSession({ ...args, pack: coinsMod.packById('coins-200') });
    const f = new URLSearchParams(calls[0].init.body);
    assert.strictEqual(f.get('managed_payments[enabled]'), null);
    assert.strictEqual(f.get('line_items[0][price_data][product_data][tax_code]'), null);
    assert.strictEqual(calls[0].init.headers['Stripe-Version'], '2024-06-20');
  } finally { stripe.setFetch(null); }
});

test('pass checkout with Managed Payments uses the one-time tax code; a price id needs no inline tax code', async () => {
  const calls = capture();
  try {
    await stripe.createPassCheckoutSession({ ...args, pass: passMod.PASS, managed: true });
    let f = new URLSearchParams(calls[0].init.body);
    assert.strictEqual(f.get('managed_payments[enabled]'), 'true');
    assert.strictEqual(f.get('mode'), 'payment');
    assert.strictEqual(f.get('line_items[0][price_data][unit_amount]'), '899');
    assert.strictEqual(f.get('line_items[0][price_data][recurring][interval]'), null);
    assert.strictEqual(f.get('line_items[0][price_data][product_data][tax_code]'), stripe.TAX_CODE_PASS);
    await stripe.createPassCheckoutSession({ ...args, pass: passMod.PASS, priceId: 'price_123', managed: true });
    f = new URLSearchParams(calls[1].init.body);
    assert.strictEqual(f.get('line_items[0][price]'), 'price_123');
    assert.strictEqual(f.get('managed_payments[enabled]'), 'true');
    assert.strictEqual(calls[1].init.headers['Stripe-Version'], stripe.MANAGED_API_VERSION);
  } finally { stripe.setFetch(null); }
});

test('other Stripe calls keep the old API version', async () => {
  const calls = capture();
  try {
    await stripe.retrieveSubscription({ key: 'sk_test_x', subscriptionId: 'sub_1' });
    assert.strictEqual(calls[0].init.headers['Stripe-Version'], '2024-06-20');
  } finally { stripe.setFetch(null); }
});
