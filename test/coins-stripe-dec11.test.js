'use strict';
// Dec 11, 2026 (Dannel): Stripe Checkout, test mode first. Coins are credited
// ONLY by a verified webhook, exactly once per payment. Signed fake events
// with a test secret; no network (Stripe calls go to a fake fetch).
process.env.STRIPE_SECRET_KEY = 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_FAKE_FOR_TESTS_ONLY';
delete process.env.CHINCHON_COINS;
const test = require('node:test');
const assert = require('node:assert');
const stripe = require('../src/stripe');
const { createServer, _internals } = require('../server');
const { mailer } = _internals;
const H = require('./coins-helpers');
const SECRET = process.env.STRIPE_WEBHOOK_SECRET;
const coins = () => _internals.coinsRef();

test('signature check: Stripe header format, HMAC-SHA256 of "t.body", 5-minute tolerance', () => {
  const body = '{"id":"evt_1"}';
  const t = 1765000000;
  const hdr = stripe.signPayload(body, 'whsec_x', t);
  assert.match(hdr, /^t=1765000000,v1=[0-9a-f]{64}$/);
  assert.ok(stripe.verifySignature(body, hdr, 'whsec_x', t + 10).ok);
  assert.ok(stripe.verifySignature(Buffer.from(body), `${hdr},v1=deadbeef`, 'whsec_x', t).ok, 'any matching v1 passes');
  assert.strictEqual(stripe.verifySignature(body, hdr, 'whsec_y', t).error, 'signature-mismatch');
  assert.strictEqual(stripe.verifySignature(body + ' ', hdr, 'whsec_x', t).error, 'signature-mismatch', 'raw body must be exact');
  assert.strictEqual(stripe.verifySignature(body, hdr, 'whsec_x', t + 301).error, 'stale-signature');
  assert.strictEqual(stripe.verifySignature(body, 'nonsense', 'whsec_x', t).error, 'bad-signature-header');
  assert.strictEqual(stripe.verifySignature(body, hdr, '', t).error, 'no-webhook-secret');
  assert.strictEqual(stripe.isLiveKey('sk_live_x'), true);
  assert.strictEqual(stripe.isLiveKey('rk_live_x'), true);
  assert.strictEqual(stripe.isLiveKey('sk_test_x'), false);
});

test('webhook credits a paid session once, however often Stripe retries', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'buyer@x.co', 'Buyer');
  const ev = H.paidSession(u.id, { pack: 'coins-500', cents: 499, session: 'cs_once', pi: 'pi_once' });
  const r1 = await H.sendEvent(base, ev, SECRET);
  assert.deepStrictEqual([r1.status, r1.json.result], [200, 'credited 500']);
  const r2 = await H.sendEvent(base, ev, SECRET);
  assert.deepStrictEqual([r2.status, r2.json.result], [200, 'duplicate'], 'same event replayed');
  const again = { ...ev, id: 'evt_other_id', type: 'checkout.session.async_payment_succeeded' };
  assert.strictEqual((await H.sendEvent(base, again, SECRET)).json.result, 'duplicate', 'same session, another event');
  const me = await H.api(base, 'GET', '/api/coins', null, u.cookie);
  assert.strictEqual(me.json.balance, 700); // 200 welcome (R60) + 500
  assert.strictEqual(me.json.history.length, 2); // the R60 welcome coins row and the purchase
  assert.strictEqual(me.json.history[0].type, 'bought');
  assert.strictEqual((await H.api(base, 'GET', '/api/auth/me', null, u.cookie)).json.coins, 700); // 200 welcome (R60) + 500
}));

test('webhook refuses bad signatures and ignores anything that is not a paid, matching coin pack', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'picky@x.co', 'Picky');
  const bad = await H.sendEvent(base, H.paidSession(u.id), SECRET, { badSig: true });
  assert.strictEqual(bad.status, 400);
  const wrongSecret = await H.sendEvent(base, H.paidSession(u.id), 'whsec_wrong');
  assert.deepStrictEqual([wrongSecret.status, wrongSecret.json.error], [400, 'signature-mismatch']);
  const stale = await H.sendEvent(base, H.paidSession(u.id), SECRET, { t: Math.floor(Date.now() / 1000) - 3600 });
  assert.deepStrictEqual([stale.status, stale.json.error], [400, 'stale-signature']);
  const noSig = await H.request(base, 'POST', '/api/stripe/webhook', { raw: JSON.stringify(H.paidSession(u.id)) });
  assert.strictEqual(noSig.status, 400);
  const res = async (ev) => (await H.sendEvent(base, ev, SECRET)).json.result;
  assert.strictEqual(await res(H.paidSession(u.id, { livemode: true })), 'ignored: live/test mode mismatch');
  assert.strictEqual(await res(H.paidSession(u.id, { paid: false })), 'waiting: not paid yet');
  assert.strictEqual(await res(H.paidSession(u.id, { pack: 'coins-1000', cents: 499 })), 'ignored: amount mismatch');
  assert.strictEqual(await res(H.paidSession(u.id, { currency: 'eur' })), 'ignored: amount mismatch');
  assert.strictEqual(await res(H.paidSession(u.id, { pack: 'coins-9999' })), 'ignored: not a chinchon coin pack');
  assert.strictEqual(await res(H.paidSession('acct-nobody')), 'ignored: unknown account');
  assert.strictEqual(await res({ id: 'evt_misc', type: 'customer.created', data: { object: {} } }), 'ignored');
  assert.strictEqual((await H.api(base, 'GET', '/api/coins', null, u.cookie)).json.balance, 200, 'nothing credited (only the 200 R60 welcome coins)');
}));

test('charge.refunded takes back unused coins once; spent coins are flagged, never negative', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'refund@x.co', 'Refundy');
  await H.sendEvent(base, H.paidSession(u.id, { pack: 'coins-500', cents: 499, pi: 'pi_ref' }), SECRET);
  // R60: welcome coins are spent first, so spend 300 to use 100 of the pack.
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/buy', { item: 'stained-glass' }, u.cookie)).status, 200);
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/buy', { item: 'horizonte' }, u.cookie)).status, 200);
  const full = H.chargeRefunded('pi_ref', 499, 'evt_ref_1');
  assert.strictEqual((await H.sendEvent(base, full, SECRET)).json.result, 'refund applied');
  assert.strictEqual((await H.sendEvent(base, full, SECRET)).json.result, 'duplicate');
  assert.strictEqual((await H.sendEvent(base, H.chargeRefunded('pi_ref', 499), SECRET)).json.result, 'duplicate', 'same total, new event');
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(c.balance, 0); // welcome coins spent; the pack's coins were already spent
  assert.ok(c.owned.includes('horizonte'), 'a bought item is kept; the account is flagged instead');
  assert.strictEqual(coins().flags(u.id).length, 1);
  assert.match(coins().flags(u.id)[0].reason, /100 coins already spent/);
  assert.ok(coins().verify().ok);
}));

test('charge.dispute.created claws back unused coins and flags the account', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'dispute@x.co', 'Disputa');
  await H.sendEvent(base, H.paidSession(u.id, { pack: 'coins-1000', cents: 999, pi: 'pi_dis' }), SECRET);
  const ev = H.disputeCreated('pi_dis', 'evt_dis_1');
  assert.strictEqual((await H.sendEvent(base, ev, SECRET)).json.result, 'dispute applied');
  assert.strictEqual((await H.sendEvent(base, ev, SECRET)).json.result, 'duplicate');
  assert.strictEqual((await H.api(base, 'GET', '/api/coins', null, u.cookie)).json.balance, 200); // R60 welcome coins stay after the dispute
  assert.strictEqual(coins().flags(u.id).length, 1);
}));

test('checkout: signed-in only; sends the pack, account and return pages to Stripe; never leaks the key', () => H.withServer(createServer, async (base) => {
  const calls = [];
  stripe.setFetch(async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ id: 'cs_test_fake', url: 'https://checkout.stripe.com/c/pay/cs_test_fake' }) };
  });
  try {
    assert.strictEqual((await H.api(base, 'POST', '/api/coins/checkout', { pack: 'coins-200' })).status, 401, 'guests cannot buy');
    const u = await H.signUp(base, mailer, 'checkout@x.co', 'Checko');
    assert.strictEqual((await H.api(base, 'POST', '/api/coins/checkout', { pack: 'coins-77' }, u.cookie)).status, 400);
    const r = await H.api(base, 'POST', '/api/coins/checkout', { pack: 'coins-200' }, u.cookie);
    assert.deepStrictEqual([r.status, r.json.url], [200, 'https://checkout.stripe.com/c/pay/cs_test_fake']);
    assert.doesNotMatch(r.text, /sk_test|whsec/);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].url, 'https://api.stripe.com/v1/checkout/sessions');
    assert.strictEqual(calls[0].init.headers.Authorization, `Bearer ${process.env.STRIPE_SECRET_KEY}`);
    assert.ok(calls[0].init.headers['Idempotency-Key']);
    const form = new URLSearchParams(calls[0].init.body);
    assert.strictEqual(form.get('mode'), 'payment');
    assert.strictEqual(form.get('client_reference_id'), u.id);
    assert.strictEqual(form.get('metadata[account_id]'), u.id);
    assert.strictEqual(form.get('metadata[pack]'), 'coins-200');
    assert.strictEqual(form.get('payment_intent_data[metadata][account_id]'), u.id);
    assert.strictEqual(form.get('line_items[0][price_data][unit_amount]'), '199');
    assert.strictEqual(form.get('line_items[0][price_data][currency]'), 'usd');
    assert.match(form.get('success_url'), /\/coins-success\.html\?session_id=\{CHECKOUT_SESSION_ID\}$/);
    assert.match(form.get('cancel_url'), /\/coins-cancel\.html$/);
    assert.strictEqual(coins().checkoutSession('cs_test_fake').account_id, u.id);
    // The webhook for that session credits the account it was opened for.
    const ev = H.paidSession('someone-else', { session: 'cs_test_fake', pack: 'coins-200', cents: 199 });
    assert.strictEqual((await H.sendEvent(base, ev, SECRET)).json.result, 'credited 200');
    assert.strictEqual(coins().balance(u.id), 400); // 200 welcome (R60) + 200 bought
    // A Stripe Price id from the env is used instead of the inline price.
    process.env.STRIPE_PRICE_500 = 'price_FAKE500';
    await H.api(base, 'POST', '/api/coins/checkout', { pack: 'coins-500' }, u.cookie);
    const form2 = new URLSearchParams(calls[1].init.body);
    assert.strictEqual(form2.get('line_items[0][price]'), 'price_FAKE500');
    assert.strictEqual(form2.get('line_items[0][price_data][unit_amount]'), null);
  } finally {
    stripe.setFetch(null);
    delete process.env.STRIPE_PRICE_500;
  }
}));

test('GET /api/coins tells the page buying is on, in test mode', () => H.withServer(createServer, async (base) => {
  const c = (await H.api(base, 'GET', '/api/coins')).json;
  assert.deepStrictEqual([c.enabled, c.buyEnabled, c.testMode, c.signedIn], [true, true, true, false]);
  assert.deepStrictEqual(c.packs.map((p) => p.price), ['$1.99', '$4.99', '$9.99']);
}));
