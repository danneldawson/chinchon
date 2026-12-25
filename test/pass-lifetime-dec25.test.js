'use strict';
// Dec 25, 2026: Premier Pass is a one-time $8.99 lifetime payment.
process.env.STRIPE_SECRET_KEY = 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_FAKE_FOR_TESTS_ONLY';
delete process.env.CHINCHON_COINS;
delete process.env.CHINCHON_STRIPE_PASS_PRICE_ID;
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const pass = require('../src/pass');
const stripe = require('../src/stripe');
const { createServer, _internals } = require('../server');
const H = require('./coins-helpers');

const ROOT = path.join(__dirname, '..');
const SECRET = process.env.STRIPE_WEBHOOK_SECRET;
const coins = () => _internals.coinsRef();
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const LEGAL = fs.readFileSync(path.join(ROOT, 'public/legal.js'), 'utf8');
const PAGES = fs.readFileSync(path.join(ROOT, 'src/public-pages.js'), 'utf8');

let n = 0;
stripe.setFetch(async () => {
  n += 1;
  return { ok: true, status: 200, json: async () => ({ id: 'cs_life_' + n, url: 'https://checkout.stripe.com/c/pay/cs_life_' + n }) };
});

function ev(type, object, { created = Math.floor(Date.now() / 1000), id, livemode = false } = {}) {
  n += 1;
  return { id: id || 'evt_life_' + n, object: 'event', type, created, livemode, data: { object } };
}

function get(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.request({ method: 'GET', hostname: '127.0.0.1', port, path: pathname }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

const FORBIDDEN = [/yearly/i, /\/year/i, /\banual\b/i, /\/año/i, /\$6\.99/];

function assertNoYearlyCopy(label, text) {
  for (const re of FORBIDDEN) assert.doesNotMatch(text, re, label + ' still has ' + re);
}

test('lifetime passState stays active with no expiry; legacy yearly rows still work', () => {
  const now = Date.now();
  assert.strictEqual(pass.isPassActive({ status: 'active', lifetime: true, currentPeriodEnd: 0, expiresAt: null }, now), true);
  assert.deepStrictEqual(
    [pass.passState({ status: 'active', lifetime: true }, now).active, pass.passState({ status: 'active', lifetime: true }, now).expiresAt],
    [true, null],
  );
  assert.strictEqual(pass.isPassActive({ status: 'refunded', lifetime: true }, now), false);
  assert.strictEqual(pass.isPassActive({ status: 'active', currentPeriodEnd: now + 86400000, cancelAtPeriodEnd: false }, now), true);
  assert.strictEqual(pass.isPassActive({ status: 'active', currentPeriodEnd: now - 1 }, now), false);
});

test('checkout.session.completed grants a permanent lifetime Premier Pass', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'life-pass@x.co', 'Lifey');
  const cs = 'cs_life_paid';
  coins().recordPassCheckout(cs, u.id);
  const paid = ev('checkout.session.completed', {
    id: cs, object: 'checkout.session', mode: 'payment', payment_status: 'paid',
    amount_total: 899, currency: 'usd', payment_intent: 'pi_life_1', customer: 'cus_life_1',
    client_reference_id: u.id, metadata: { app: 'chinchon', account_id: u.id, product: 'all-access-pass' },
  });
  const r = await H.sendEvent(base, paid, SECRET);
  assert.strictEqual(r.json.result, 'pass: lifetime recorded', JSON.stringify(r.json));
  const row = coins().passFor(u.id);
  assert.strictEqual(row.lifetime, true);
  assert.strictEqual(row.paymentIntent, 'pi_life_1');
  assert.strictEqual(row.expiresAt, null);
  assert.strictEqual(pass.isPassActive(row), true);
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(c.pass.active, true);
  assert.strictEqual(c.pass.lifetime, true);
  assert.strictEqual(c.pass.expiresAt, null);
  assert.strictEqual((await H.sendEvent(base, paid, SECRET)).json.result, 'duplicate');
  const refund = await H.sendEvent(base, H.chargeRefunded('pi_life_1', 899), SECRET);
  assert.match(refund.json.result, /pass: refund revoked|duplicate/);
  assert.strictEqual(pass.isPassActive(coins().passFor(u.id)), false);
}));

test('legacy subscription checkout events still grant a period pass and later events stay safe', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'legacy-pass@x.co', 'Legacy');
  const endS = Math.floor(Date.now() / 1000) + 30 * 86400;
  const e = ev('checkout.session.completed', {
    id: 'cs_legacy_1', object: 'checkout.session', mode: 'subscription', payment_status: 'paid',
    subscription: 'sub_legacy_1', customer: 'cus_legacy_1', client_reference_id: u.id,
    metadata: { app: 'chinchon', account_id: u.id, product: 'all-access-pass' },
  });
  coins().recordPassCheckout('cs_legacy_1', u.id);
  const r = await H.sendEvent(base, e, SECRET);
  assert.match(r.json.result, /pass: subscription recorded|pass: lifetime recorded/);
  const unknown = await H.sendEvent(base, ev('customer.subscription.updated', {
    id: 'sub_nobody', object: 'subscription', customer: 'cus_nobody', status: 'active', current_period_end: endS,
  }), SECRET);
  assert.match(unknown.json.result, /ignored/);
}));

test('player-facing EN/ES UI and legal pages have no yearly, /year, anual, /año, or $6.99', () => H.withServer(createServer, async (base) => {
  const port = Number(new URL(base).port);
  assertNoYearlyCopy('app.js', APP);
  assertNoYearlyCopy('index.html', HTML);
  assertNoYearlyCopy('legal.js', LEGAL);
  assertNoYearlyCopy('public-pages.js', PAGES);
  for (const p of ['/', '/es/', '/terms', '/terms?lang=es', '/refunds', '/refunds?lang=es', '/faq', '/faq?lang=es', '/privacy', '/privacy?lang=es']) {
    const page = await get(port, p);
    assert.strictEqual(page.status, 200, p);
    assertNoYearlyCopy(p, page.body);
  }
}));
