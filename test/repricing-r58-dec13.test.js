'use strict';
// Dec 13, 2026, 9:52 PM PT (Dannel), R58: "All decks 200 all card back 100
// Table cloth 50 coins _ no bundles for now". Free items stay free (R53);
// the Live Host unlock stays 500 (R54). Anyone who bought the Birra theme
// pack keeps its items.
delete process.env.STRIPE_SECRET_KEY;
delete process.env.CHINCHON_COINS;
const test = require('node:test');
const assert = require('node:assert');
const { createServer, _internals } = require('../server');
const { mailer } = _internals;
const shop = require('../public/deck-levels.js');
const H = require('./coins-helpers');
const coins = () => _internals.coinsRef();
let k = 0;
function give(accountId, packId = 'coins-600') {
  k += 1;
  const cents = { 'coins-200': 199, 'coins-600': 499 }[packId];
  return coins().creditPurchase({ eventId: `evt_r58_${k}`, sessionId: `cs_r58_${k}`, paymentIntent: `pi_r58_${k}`, accountId, packId, amountCents: cents });
}

test('R58 prices: every deck 200, every card back 100, every table cloth 50', () => {
  const want = { deck: 200, back: 100, table: 50 };
  for (const x of shop.CATALOG) {
    if (!(x.kind in want)) continue;
    assert.strictEqual(x.price, x.price === 0 ? 0 : want[x.kind], `${x.id} (${x.kind})`);
  }
  assert.deepStrictEqual(shop.itemsOfKind('deck').map((x) => x.price), [0, 0, 200, 200]);
  assert.deepStrictEqual(shop.itemsOfKind('back').map((x) => x.price), [0, 100, 100, 100]);
  assert.deepStrictEqual(shop.itemsOfKind('table').map((x) => x.price), [0, 50, 50, 50]); // + rainbow felt (Dec 14), Oro felt (Dec 29)
});

test('R58: free items stay free (R53); the Live Host unlock is 200 since Dec 15 (was 500, R54)', () => {
  assert.deepStrictEqual(shop.CATALOG.filter((x) => x.price === 0).map((x) => x.id).sort(), ['blue', 'classic', 'dos-esquinas', 'stained-glass']);
  assert.strictEqual(shop.item('bigger-rooms').price, 200);
});

test('R58: no bundles for now; the retired bundle id is handled safely', () => {
  assert.strictEqual(shop.CATALOG.filter((x) => x.kind === 'pack').length, 0);
  assert.strictEqual(shop.item('pack-birra'), null);
  assert.strictEqual(shop.packPrice('pack-birra', []), 0);
  assert.strictEqual(shop.isOpen('pack-birra', ['pack-birra'], false), false, 'a bundle id is not itself a usable item');
  assert.deepStrictEqual(shop.RETIRED_PACKS['pack-birra'], ['birra', 'horizonte', 'green-felt']);
});

test('R58: an account holding the retired bundle id still owns birra, horizonte and green felt', () => {
  const owned = ['pack-birra'];
  assert.deepStrictEqual(shop.openItems('deck', owned, false), ['stained-glass', 'classic']);
  assert.deepStrictEqual(shop.openItems('back', owned, false), ['dos-esquinas', 'horizonte']);
  assert.deepStrictEqual(shop.openItems('table', owned, false), ['blue', 'green-felt']);
  assert.deepStrictEqual(shop.expandOwned(['pack-birra', 'birra']), ['pack-birra', 'birra', 'horizonte', 'green-felt']);
  assert.deepStrictEqual(shop.expandOwned(undefined), []);
});

test('R58 server: buying at the new prices; the bundle cannot be bought; a stored bundle id keeps its items', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'r58@x.co', 'Repriced');
  const buy = (item) => H.api(base, 'POST', '/api/shop/buy', { item }, u.cookie);
  give(u.id, 'coins-600');
  for (const [id, left] of [['hispania', 600], ['rosa', 500], ['green-felt', 450]]) {
    const r = await buy(id);
    assert.strictEqual(r.status, 200, id);
    assert.strictEqual(r.json.balance, left, id);
  }
  const gone = await buy('pack-birra');
  assert.deepStrictEqual([gone.status, gone.json.error], [400, 'unknown-item']);
  assert.strictEqual(coins().balance(u.id), 450); // includes 200 welcome coins (R60)

  // Simulate an old row that stored the bundle id itself.
  const v = await H.signUp(base, mailer, 'r58pack@x.co', 'Packed');
  coins().db.prepare('INSERT INTO owned (account_id, item_id, at, ledger_id) VALUES (?, ?, ?, NULL)').run(v.id, 'pack-birra', Date.now());
  const c = (await H.api(base, 'GET', '/api/coins', null, v.cookie)).json;
  for (const id of ['horizonte', 'green-felt']) assert.ok(c.catalog.find((x) => x.id === id).open, id);
  assert.ok(!c.catalog.some((x) => x.id === 'birra'), 'Birra is no longer a shop deck');
  assert.ok(!c.catalog.some((x) => x.kind === 'pack'), 'no bundle in the shop');
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/equip', { kind: 'deck', item: 'birra' }, v.cookie)).status, 400);
  give(v.id, 'coins-200');
  assert.deepStrictEqual([(await H.api(base, 'POST', '/api/shop/buy', { item: 'birra' }, v.cookie)).json.error], ['unknown-item'], 'Birra cannot be sold');
  assert.strictEqual(coins().balance(v.id), 400); // 200 welcome (R60) + 200 bought, not charged
}));

test('R58 server: an account that bought the bundle (its items stored one by one) keeps them', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'r58old@x.co', 'Oldpack');
  for (const id of ['birra', 'horizonte', 'green-felt']) {
    coins().db.prepare('INSERT INTO owned (account_id, item_id, at, ledger_id) VALUES (?, ?, ?, NULL)').run(u.id, id, Date.now());
  }
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.ok(c.owned.includes('birra'), 'past Birra ownership stays on the ledger');
  assert.ok(!c.catalog.some((x) => x.id === 'birra'), 'Birra is not offered');
  for (const id of ['horizonte', 'green-felt']) assert.ok(c.owned.includes(id) && c.catalog.find((x) => x.id === id).open, id);
}));
