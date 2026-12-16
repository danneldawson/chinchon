'use strict';
// Dec 15, 2026 (Dannel, "Yes, go ahead"): the yearly pass sells with a live
// key too, using the live Price id when CHINCHON_STRIPE_PASS_PRICE_ID is set.
process.env.STRIPE_SECRET_KEY = 'rk_live_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_FAKE_FOR_TESTS_ONLY';
process.env.CHINCHON_STRIPE_PASS_PRICE_ID = 'price_FAKE_LIVE_PASS';
delete process.env.CHINCHON_COINS;
const test = require('node:test');
const assert = require('node:assert');
const stripe = require('../src/stripe');
const { createServer, _internals } = require('../server');
const H = require('./coins-helpers');

test('live key: pass checkout works and uses the live Price id', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'pass-live@x.co', 'Livey');
  const calls = [];
  stripe.setFetch(async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({ id: 'cs_live_pass', url: 'https://checkout.stripe.com/c/pay/cs_live_pass' }) }; });
  const r = await H.api(base, 'POST', '/api/pass/checkout', {}, u.cookie);
  assert.deepStrictEqual([r.status, r.json.url], [200, 'https://checkout.stripe.com/c/pay/cs_live_pass']);
  const form = new URLSearchParams(calls[0].init.body);
  assert.deepStrictEqual([form.get('mode'), form.get('line_items[0][price]')], ['subscription', 'price_FAKE_LIVE_PASS']);
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(c.testMode, false);
}));
