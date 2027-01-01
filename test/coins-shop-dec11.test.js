'use strict';
// Dec 11, 2026 (Dannel): the coin shop. Prices since R58 (Dec 13, 2026):
// decks 200, backs 100, tables 50, no bundles. Free for everyone: Classic deck, Dos esquinas back
// (plus Negro, Rosa and the blue table, flagged defaults). Ownership and the
// balance are checked on the server; the spend is atomic. Levels are status
// only. Selection is saved per account; guests keep free items only.
delete process.env.STRIPE_SECRET_KEY;
delete process.env.CHINCHON_COINS;
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createServer, rooms, _internals } = require('../server');
const { mailer, accounts } = _internals;
const shop = require('../public/deck-levels.js');
const H = require('./coins-helpers');
const coins = () => _internals.coinsRef();
let k = 0;
function give(accountId, packId = 'coins-600') {
  k += 1;
  const cents = { 'coins-200': 199, 'coins-600': 499 }[packId];
  return coins().creditPurchase({ eventId: `evt_shop_${k}`, sessionId: `cs_shop_${k}`, paymentIntent: `pi_shop_${k}`, accountId, packId, amountCents: cents });
}

test('the catalog: prices (R58), free items, no bundles, and about-a-cent-per-coin labels', () => {
  const price = (id) => shop.item(id).price;
  assert.deepStrictEqual(['stained-glass', 'classic', 'hispania', 'americana'].map(price), [0, 0, 200, 200]);
  assert.deepStrictEqual(['dos-esquinas', 'horizonte', 'negro', 'rosa'].map(price), [0, 100, 100, 100]);
  assert.deepStrictEqual(['blue', 'green-felt'].map(price), [0, 50]);
  assert.strictEqual(price('bigger-rooms'), 200, 'Live Host unlock: 200 since Dec 15 (was 500)');
  assert.strictEqual(shop.item('pack-birra'), null, 'R58: no bundles for now');
  assert.strictEqual(shop.CATALOG.filter((x) => x.kind === 'pack').length, 0);
  assert.strictEqual(shop.dollars(500), '$5.00');
  for (const x of shop.CATALOG) {
    assert.match(x.es, /^[\x20-\x7e\u00f1\u00d1]+$/, 'Spanish name has no accents: ' + x.es);
  }
});

test('a new design is one catalog entry (data-driven)', () => {
  const ids = new Set(shop.CATALOG.map((x) => x.id));
  assert.strictEqual(ids.size, shop.CATALOG.length, 'ids are unique');
  for (const x of shop.CATALOG) {
    assert.ok(['deck', 'back', 'table', 'unlock', 'pack'].includes(x.kind)); // unlock: R54 live host
    assert.ok(Number.isInteger(x.price) && x.price >= 0);
    if (x.kind === 'pack') x.items.forEach((i) => assert.ok(ids.has(i), i));
  }
});

test('guests see the catalog with no balance and cannot buy or equip', () => H.withServer(createServer, async (base) => {
  const c = (await H.api(base, 'GET', '/api/coins')).json;
  assert.deepStrictEqual([c.enabled, c.signedIn, c.balance, c.buyEnabled], [true, false, 0, false]);
  assert.ok(c.catalog.find((x) => x.id === 'classic').open);
  assert.ok(c.catalog.find((x) => x.id === 'stained-glass').open);
  assert.ok(!c.catalog.find((x) => x.id === 'hispania').open);
  assert.strictEqual(c.catalog.find((x) => x.id === 'hispania').dollars, '$2.00');
  assert.ok(!c.catalog.some((x) => x.id === 'birra'));
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/buy', { item: 'hispania' })).status, 401);
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/equip', { kind: 'back', item: 'rosa' })).status, 401);
  assert.strictEqual((await H.api(base, 'POST', '/api/coins/checkout', { pack: 'coins-200' })).status, 401);
}));

test('buying spends coins atomically on the server and refuses what you cannot afford', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'shopper@x.co', 'Shopper');
  const buy = (item) => H.api(base, 'POST', '/api/shop/buy', { item }, u.cookie);
  // R60: a new account starts with 200 welcome coins, so the refusal is checked on the 300-coin more-bots unlock.
  const poor = await buy('more-bots');
  assert.deepStrictEqual([poor.status, poor.json.error, poor.json.need], [402, 'not-enough-coins', 300]);
  give(u.id, 'coins-600');
  const ok = await buy('horizonte');
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.json.balance, 700); // 200 welcome (R60) + 600 - 100
  assert.ok(ok.json.owned.includes('horizonte'));
  assert.deepStrictEqual([(await buy('horizonte')).status, (await buy('horizonte')).json.error], [409, 'already-owned']);
  assert.strictEqual((await buy('classic')).json.error, 'free-item');
  assert.strictEqual((await buy('stained-glass')).json.error, 'free-item');
  assert.strictEqual((await buy('nope')).status, 400);
  assert.strictEqual((await buy('hispania')).status, 200, 'a paid deck is 200 (R58)');
  assert.strictEqual((await buy('americana')).status, 200, 'a paid deck is 200 (R58)');
  assert.strictEqual(coins().balance(u.id), 300);
  assert.strictEqual((await buy('negro')).status, 200);
  assert.strictEqual((await buy('rosa')).status, 200);
  assert.strictEqual(coins().balance(u.id), 100);
  assert.deepStrictEqual([(await buy('bigger-rooms')).status, (await buy('bigger-rooms')).json.need], [402, 200], '100 < 200');
  // R58: the retired bundle can no longer be bought; nothing is charged.
  give(u.id, 'coins-600');
  const pack = await buy('pack-birra');
  assert.deepStrictEqual([pack.status, pack.json.error], [400, 'unknown-item']);
  assert.strictEqual(coins().balance(u.id), 700);
  assert.deepStrictEqual([...coins().owned(u.id)].sort(), ['americana', 'hispania', 'horizonte', 'negro', 'rosa']);
  assert.ok(coins().verify().ok);
}));

test('ownership opens a deck for the host; levels open nothing', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const u = await H.signUp(base, mailer, 'decks@x.co', 'Decky');
  accounts.addXp(u.id, 50000, 'lots');
  const made = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'x', visibility: 'private' }, u.cookie);
  const code = made.json.code;
  const host = rooms.get(code).players[0];
  const pick = (deck) => H.api(base, 'POST', '/api/room/deck', { code, seat: host.id, deck });
  assert.strictEqual((await pick('hispania')).json.error, 'deck not unlocked', 'level 50 opens nothing');
  give(u.id, 'coins-600');
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/buy', { item: 'hispania' }, u.cookie)).status, 200);
  assert.strictEqual((await pick('hispania')).status, 200);
  assert.strictEqual((await pick('americana')).json.error, 'deck not unlocked');
  assert.deepStrictEqual((await H.api(base, 'GET', '/api/auth/me', null, u.cookie)).json.unlockedDecks, ['stained-glass', 'classic', 'hispania']);
  // A solo room opened with an owned deck keeps it.
  const solo = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'x', deck: 'hispania' }, u.cookie);
  assert.strictEqual(rooms.get(solo.json.code).cardDeck, 'hispania');
}));

test('equip: free or owned only, saved on the account per kind', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'equip@x.co', 'Equipo');
  const equip = (kind, item) => H.api(base, 'POST', '/api/shop/equip', { kind, item }, u.cookie);
  assert.strictEqual((await equip('back', 'horizonte')).status, 403);
  assert.strictEqual((await equip('table', 'green-felt')).status, 403);
  assert.strictEqual((await equip('deck', 'hispania')).status, 403);
  assert.strictEqual((await equip('deck', 'stained-glass')).status, 200);
  assert.strictEqual((await equip('back', 'deck')).status, 400);
  assert.strictEqual((await equip('deck', 'horizonte')).status, 400, 'kind must match');
  assert.strictEqual((await equip('back', 'rosa')).status, 403, 'Rosa costs coins (Dec 13)');
  assert.strictEqual((await equip('back', 'dos-esquinas')).json.equipped.back, 'dos-esquinas');
  give(u.id, 'coins-200');
  await H.api(base, 'POST', '/api/shop/buy', { item: 'green-felt' }, u.cookie);
  const t = await equip('table', 'green-felt');
  assert.deepStrictEqual(t.json.equipped, { deck: 'stained-glass', back: 'dos-esquinas', table: 'green-felt' });
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.deepStrictEqual(c.equipped, { deck: 'stained-glass', back: 'dos-esquinas', table: 'green-felt' });
}));

test('the full-access owner accounts still open every item without buying', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'owner@x.co', 'Dannel');
  require('../server')._internals.accounts.get(u.id).fullAccess = true;
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.ok(c.catalog.filter((x) => x.kind !== 'pack').every((x) => x.open));
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/equip', { kind: 'back', item: 'horizonte' }, u.cookie)).status, 200);
  assert.strictEqual(c.balance, 200); // R60 welcome coins
}));

test('the page: locked labels are coin prices, a balance line and shop panel, Spanish without accents', () => {
  const ROOT = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');
  assert.match(html, /id="coin-balance"/);
  assert.match(html, /id="btn-shop"/);
  assert.match(html, /id="shop-panel"/);
  assert.match(app, /buyForCoins: 'Comprar por \{n\} monedas'/);
  assert.match(app, /fetch\('\/api\/coins'\)/);
  assert.match(app, /postJson\('\/api\/shop\/buy'/);
  assert.match(app, /postJson\('\/api\/shop\/equip'/);
  assert.match(app, /postJson\('\/api\/coins\/checkout'/);
  assert.match(css, /body\.table-green-felt #game > #table::before \{/);
  const es = app.slice(app.indexOf("buyForCoins: 'Comprar"), app.indexOf("shopPackIncludes: 'Incluye"))
    .replace(/^\s*(promo\w+|shopType_promo|haveACode|dobUnderage|accountMember|accountItems|accountNoItems|accountItemCount|accountItemCountOne|accountEmailExists|countryLabel|birthYearLabel|usernameNextChange|usernameChangeWait|passPriceLine|passTrial\w+|shopRules|shopDesc_oro_felt|passCompare\w+):.*$/gm, '');
  assert.doesNotMatch(es, /[áéíóúÁÉÍÓÚüÜ¿¡]/);
  assert.doesNotMatch(app, /Unlocks at level|deckUnlocksAt/);
  for (const f of ['coins-success.html', 'coins-cancel.html']) {
    const page = fs.readFileSync(path.join(ROOT, 'public', f), 'utf8')
      .replace(/Listo\. Tu prueba del Pase Premier está activa\.[^']*/g, '');
    assert.doesNotMatch(page, /[áéíóúÁÉÍÓÚüÜ¿¡]/, f);
  }
});
