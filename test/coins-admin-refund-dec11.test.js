'use strict';
// Dec 11, 2026 (Dannel): unused bought coins are refundable within 14 days.
// The admin endpoint (Bearer CHINCHON_ADMIN_TOKEN) asks Stripe for the refund
// (fake fetch here) and writes the ledger entry; the charge.refunded webhook
// that follows does not take coins twice.
process.env.STRIPE_SECRET_KEY = 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_FAKE_FOR_TESTS_ONLY';
process.env.CHINCHON_ADMIN_TOKEN = 'admin-token-FAKE-FOR-TESTS';
delete process.env.CHINCHON_COINS;
const test = require('node:test');
const assert = require('node:assert');
const stripe = require('../src/stripe');
const { createServer, _internals } = require('../server');
const H = require('./coins-helpers');
const coins = () => _internals.coinsRef();
const SECRET = process.env.STRIPE_WEBHOOK_SECRET;
const AUTH = { Authorization: `Bearer ${process.env.CHINCHON_ADMIN_TOKEN}` };

test('admin routes need the token', () => H.withServer(createServer, async (base) => {
  assert.strictEqual((await H.api(base, 'GET', '/api/admin/coins')).status, 401);
  assert.strictEqual((await H.api(base, 'GET', '/api/admin/coins', null, null, { Authorization: 'Bearer wrong' })).status, 401);
  assert.strictEqual((await H.api(base, 'POST', '/api/admin/refund', { lotId: 1 })).status, 401);
  const ok = await H.api(base, 'GET', '/api/admin/coins', null, null, AUTH);
  assert.strictEqual(ok.status, 200);
  assert.ok(ok.json.verify.ok);
}));

test('refund within 14 days of a pack with coins used is refused (R57); Stripe is not called', () => H.withServer(createServer, async (base) => {
  const calls = [];
  stripe.setFetch(async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ id: 're_fake_1', status: 'succeeded' }) };
  });
  try {
    const u = await H.signUp(base, _internals.mailer, 'r@x.co', 'Reembolso');
    await H.sendEvent(base, H.paidSession(u.id, { pack: 'coins-500', cents: 499, pi: 'pi_admin' }), SECRET);
    const lots = (await H.api(base, 'GET', `/api/admin/coins?account=${u.id}`, null, null, AUTH)).json.lots;
    assert.strictEqual(lots.length, 1);
    assert.strictEqual(lots[0].refundableNow, 500);
    // R60: new accounts hold 200 welcome coins, spent first; 300 uses them and 100 of the pack.
    await H.api(base, 'POST', '/api/shop/buy', { item: 'stained-glass' }, u.cookie);
    await H.api(base, 'POST', '/api/shop/buy', { item: 'horizonte' }, u.cookie);
    const after = (await H.api(base, 'GET', `/api/admin/coins?account=${u.id}`, null, null, AUTH)).json.lots;
    assert.strictEqual(after[0].refundableNow, 0);
    const refused = await H.api(base, 'POST', '/api/admin/refund', { lotId: lots[0].id }, null, AUTH);
    assert.deepStrictEqual([refused.status, refused.json.error], [400, 'pack-not-wholly-unused']);
    assert.match(refused.json.message, /no partial refunds/);
    assert.strictEqual(calls.length, 0);
    assert.strictEqual(coins().balance(u.id), 400); // 200 welcome + 500 pack - 200 - 100
  } finally {
    stripe.setFetch(null);
  }
}));

test('refund of a wholly unused pack: Stripe gets 455 cents for $4.99; webhook is a duplicate', () => H.withServer(createServer, async (base) => {
  const calls = [];
  stripe.setFetch(async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ id: 're_fake_2', status: 'succeeded' }) };
  });
  try {
    const u = await H.signUp(base, _internals.mailer, 'whole@x.co', 'Entero');
    await H.sendEvent(base, H.paidSession(u.id, { pack: 'coins-500', cents: 499, pi: 'pi_whole' }), SECRET);
    const lot = coins().lots(u.id)[0];
    const r = await H.api(base, 'POST', '/api/admin/refund', { lotId: lot.id }, null, AUTH);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.deepStrictEqual([r.json.cents, r.json.coins, r.json.refundId], [455, 500, 're_fake_2']);
    assert.strictEqual(calls.length, 1);
    const form = new URLSearchParams(calls[0].init.body);
    assert.deepStrictEqual([form.get('payment_intent'), form.get('amount')], ['pi_whole', '455']);
    assert.match(calls[0].init.headers['Idempotency-Key'], /^chinchon-refund-lot\d+-500-455$/);
    assert.strictEqual(coins().balance(u.id), 200); // R60: the 200 welcome coins are not refunded and stay
    assert.strictEqual(coins().history(u.id)[0].type, 'refunded');
    const wh = await H.sendEvent(base, H.chargeRefunded('pi_whole', 455), SECRET);
    assert.strictEqual(wh.json.result, 'duplicate');
    assert.strictEqual(coins().history(u.id).length, 3); // welcome (R60), bought, refunded
    assert.strictEqual((await H.api(base, 'POST', '/api/admin/refund', { lotId: lot.id }, null, AUTH)).status, 400);
    assert.ok(coins().verify().ok);
  } finally {
    stripe.setFetch(null);
  }
}));

test('after 14 days the refund is refused and Stripe is not called', () => H.withServer(createServer, async (base) => {
  let called = 0;
  stripe.setFetch(async () => { called += 1; return { ok: true, status: 200, json: async () => ({}) }; });
  try {
    const u = await H.signUp(base, _internals.mailer, 'late@x.co', 'Tarde');
    await H.sendEvent(base, H.paidSession(u.id, { pack: 'coins-200', cents: 199, pi: 'pi_late' }), SECRET);
    const lot = coins().lots(u.id)[0];
    // Age the purchase to 14 days and one minute (lots are not the ledger).
    coins().db.prepare('UPDATE lots SET created_at = ? WHERE id = ?').run(Date.now() - (14 * 24 * 60 + 1) * 60 * 1000, lot.id);
    const r = await H.api(base, 'POST', '/api/admin/refund', { lotId: lot.id }, null, AUTH);
    assert.deepStrictEqual([r.status, r.json.error], [400, 'outside-14-days']);
    assert.strictEqual(called, 0);
    assert.strictEqual(coins().balance(u.id), 400); // 200 welcome (R60) + the 200 pack, not refunded
  } finally {
    stripe.setFetch(null);
  }
}));
