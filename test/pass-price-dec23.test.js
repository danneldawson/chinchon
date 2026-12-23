'use strict';
// Dec 23, 2026 (Dannel): "Put the yearly pass at 6.99".
// Server catalog, Stripe Checkout inline price, and EN/ES UI/copy all use $6.99.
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

test('Yearly Pass product price is USD 6.99 (699 cents)', () => {
  assert.strictEqual(pass.PASS.cents, 699);
  assert.strictEqual(pass.PASS.currency, 'usd');
  assert.strictEqual(pass.PASS.interval, 'year');
  assert.strictEqual('$' + (pass.PASS.cents / 100).toFixed(2), '$6.99');
});

test('GET /api/coins reports the Yearly Pass at $6.99', () => H.withServer(createServer, async (base) => {
  const c = (await H.api(base, 'GET', '/api/coins')).json;
  assert.strictEqual(c.pass.price, '$6.99');
  assert.strictEqual(c.pass.interval, 'year');
  assert.strictEqual(c.pass.en, 'All-access pass');
  assert.strictEqual(c.pass.es, 'Pase de acceso total');
}));

test('Stripe Checkout sends inline unit_amount 699 when no pass Price id is set', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'pass-699@x.co', 'Seis');
  const calls = [];
  stripe.setFetch(async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ id: 'cs_pass_699', url: 'https://checkout.stripe.com/c/pay/cs_pass_699' }) };
  });
  try {
    const r = await H.api(base, 'POST', '/api/pass/checkout', {}, u.cookie);
    assert.deepStrictEqual([r.status, r.json.url], [200, 'https://checkout.stripe.com/c/pay/cs_pass_699']);
    const form = new URLSearchParams(calls[0].init.body);
    assert.strictEqual(form.get('line_items[0][price_data][unit_amount]'), '699');
    assert.strictEqual(form.get('line_items[0][price_data][currency]'), 'usd');
    assert.strictEqual(form.get('line_items[0][price_data][recurring][interval]'), 'year');
    assert.strictEqual(form.get('line_items[0][price]'), null);
  } finally {
    stripe.setFetch(null);
  }
}));

test('Pass tab EN/ES copy and shop fallbacks show $6.99, never the old $8.99', () => {
  assert.match(APP, /passPriceLine: '\{price\} a year\. Renews every year until you cancel\.'/);
  assert.match(APP, /passPriceLine: '\{price\} al ano\. Se renueva cada ano hasta que lo canceles\.'/);
  assert.match(APP, /ps\.price \|\| '\$6\.99'/);
  assert.match(APP, /\(c && c\.pass && c\.pass\.price\) \|\| '\$6\.99'/);
  assert.match(APP, /\|\| 6\.99/);
  assert.doesNotMatch(APP, /\$8\.99/);
  assert.doesNotMatch(APP, /\|\| 8\.99/);
});

test('EN and ES billing, terms, and refunds copy show $6.99', () => {
  assert.match(HTML, /The All-access pass \(\$6\.99\/year\) renews automatically unless canceled before renewal\./);
  assert.match(LEGAL, /The All-access pass \(\$6\.99\/year\) renews automatically unless canceled before renewal\./);
  assert.match(LEGAL, /El pase de acceso total \(\$6\.99\/año\) se renueva automáticamente salvo que se cancele antes de la renovación\./);
  assert.match(PAGES, /The All-access pass \(\$6\.99\/year\)/);
  assert.match(PAGES, /El pase de acceso total \(\$6\.99\/año\)/);
  assert.doesNotMatch(HTML, /\$8\.99/);
  assert.doesNotMatch(LEGAL, /\$8\.99/);
  assert.doesNotMatch(PAGES, /\$8\.99/);
  assert.doesNotMatch(PAGES, /8\\.99/);
});
