'use strict';
// Dec 11, 2026: CHINCHON_COINS=off hides the shop and every buy route. Free
// items and the game itself keep working.
process.env.CHINCHON_COINS = 'off';
process.env.STRIPE_SECRET_KEY = 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_FAKE_FOR_TESTS_ONLY';
const test = require('node:test');
const assert = require('node:assert');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');

test('kill switch: no store, no shop, no checkout, no webhook, no buying', () => H.withServer(createServer, async (base) => {
  assert.strictEqual(_internals.coinsRef(), null);
  assert.strictEqual(_internals.coinsEnabled(), false);
  const c = (await H.api(base, 'GET', '/api/coins')).json;
  assert.deepStrictEqual([c.enabled, c.buyEnabled, c.balance], [false, false, 0]);
  const u = await H.signUp(base, _internals.mailer, 'off@x.co', 'Offy');
  assert.strictEqual((await H.api(base, 'POST', '/api/coins/checkout', { pack: 'coins-200' }, u.cookie)).status, 404);
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/buy', { item: 'hispania' }, u.cookie)).status, 404);
  // R59: the pass routes are off too, and the Pass tab is hidden (shopTabsAvailable needs c.enabled).
  assert.strictEqual((await H.api(base, 'POST', '/api/pass/checkout', {}, u.cookie)).status, 404);
  assert.strictEqual((await H.api(base, 'POST', '/api/pass/portal', {}, u.cookie)).status, 404);
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/equip', { kind: 'back', item: 'rosa' }, u.cookie)).status, 404);
  const wh = await H.sendEvent(base, H.paidSession(u.id), process.env.STRIPE_WEBHOOK_SECRET);
  assert.strictEqual(wh.status, 404);
  assert.strictEqual((await H.api(base, 'GET', '/api/auth/me', null, u.cookie)).json.coins, null);
  // The game still runs, on free items.
  const solo = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'x', deck: 'hispania' }, u.cookie);
  assert.strictEqual(solo.status, 200);
  assert.strictEqual(rooms.get(solo.json.code).cardDeck, 'stained-glass');
}));
