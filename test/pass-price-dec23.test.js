'use strict';
// Dec 25, 2026: Premier Pass is a one-time USD 8.99 lifetime payment.
// Server catalog, Stripe Checkout inline price, and EN/ES UI/copy all use $8.99.
process.env.STRIPE_SECRET_KEY = 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_FAKE_FOR_TESTS_ONLY';
delete process.env.CHINCHON_COINS;
delete process.env.CHINCHON_STRIPE_PASS_PRICE_ID;
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const pass = require('../src/pass');
const stripe = require('../src/stripe');
const { createServer, _internals } = require('../server');
const H = require('./coins-helpers');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const LEGAL = fs.readFileSync(path.join(ROOT, 'public/legal.js'), 'utf8');
const PAGES = fs.readFileSync(path.join(ROOT, 'src/public-pages.js'), 'utf8');

test('Premier Pass product price is USD 8.99 (899 cents) one-time lifetime', () => {
  assert.strictEqual(pass.PASS.cents, 899);
  assert.strictEqual(pass.PASS.currency, 'usd');
  assert.strictEqual(pass.PASS.lifetime, true);
  assert.strictEqual(pass.PASS.interval, undefined);
  assert.strictEqual('$' + (pass.PASS.cents / 100).toFixed(2), '$8.99');
});

test('GET /api/coins reports the Premier Pass at $8.99 lifetime', () => H.withServer(createServer, async (base) => {
  const c = (await H.api(base, 'GET', '/api/coins')).json;
  assert.strictEqual(c.pass.price, '$8.99');
  assert.strictEqual(c.pass.lifetime, true);
  assert.strictEqual(c.pass.en, 'Premier Pass');
  assert.strictEqual(c.pass.es, 'Pase Premier');
}));

test('Stripe Checkout sends inline unit_amount 899 when no pass Price id is set', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'pass-899@x.co', 'Ocho');
  const calls = [];
  stripe.setFetch(async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ id: 'cs_pass_899', url: 'https://checkout.stripe.com/c/pay/cs_pass_899' }) };
  });
  try {
    const r = await H.api(base, 'POST', '/api/pass/checkout', {}, u.cookie);
    assert.deepStrictEqual([r.status, r.json.url], [200, 'https://checkout.stripe.com/c/pay/cs_pass_899']);
    const form = new URLSearchParams(calls[0].init.body);
    assert.strictEqual(form.get('mode'), 'payment');
    assert.strictEqual(form.get('line_items[0][price_data][unit_amount]'), '899');
    assert.strictEqual(form.get('line_items[0][price_data][currency]'), 'usd');
    assert.strictEqual(form.get('line_items[0][price_data][recurring][interval]'), null);
    assert.strictEqual(form.get('line_items[0][price]'), null);
    assert.strictEqual(form.get('line_items[0][price_data][product_data][name]'), 'Chinchón Premier Pass');
    assert.strictEqual(form.get('line_items[0][price_data][product_data][description]'), 'Lifetime access');
  } finally {
    stripe.setFetch(null);
  }
}));

test('Pass tab EN/ES copy and shop fallbacks show $8.99 lifetime access', () => {
  assert.match(APP, /passPriceLine: '\{price\} · Lifetime access'/);
  assert.match(APP, /passPriceLine: '\{price\} · Acceso de por vida'/);
  assert.doesNotMatch(APP, /one-time · Lifetime access/);
  assert.doesNotMatch(APP, /pago único · Acceso de por vida/);
  assert.match(APP, /ps\.price \|\| '\$8\.99'/);
  assert.doesNotMatch(APP, /passCompareSave/);
  assert.doesNotMatch(APP, /\$6\.99/);
  assert.doesNotMatch(APP, /\|\| 6\.99/);
});

test('EN and ES billing, terms, and refunds copy show $8.99 lifetime access', () => {
  assert.match(HTML, /The Premier Pass is \$8\.99 · Lifetime access\./);
  assert.match(LEGAL, /The Premier Pass is \$8\.99 · Lifetime access\./);
  assert.match(LEGAL, /El Pase Premier es \$8\.99 · Acceso de por vida\./);
  assert.match(PAGES, /The Premier Pass is \$8\.99 · Lifetime access/);
  assert.match(PAGES, /El Pase Premier es \$8\.99 · Acceso de por vida/);
  assert.doesNotMatch(HTML, /one-time · Lifetime access/);
  assert.doesNotMatch(LEGAL, /one-time · Lifetime access/);
  assert.doesNotMatch(PAGES, /one-time · Lifetime access/);
  assert.doesNotMatch(HTML, /\$6\.99/);
  assert.doesNotMatch(LEGAL, /\$6\.99/);
  assert.doesNotMatch(PAGES, /\$6\.99/);
});
