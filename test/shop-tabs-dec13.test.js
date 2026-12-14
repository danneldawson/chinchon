'use strict';
// Dec 13, 2026 (Dannel): the shop is split into tabs, one section at a time:
// Coins, Decks, Card backs, Tables, Live Host, Bundles. Catalog kinds in
// public/deck-levels.js: 'deck', 'back', 'table', 'unlock' (Live Host), 'pack' (bundles).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const shop = require('../public/deck-levels.js');
const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

function src(decl) {
  const start = APP.indexOf(decl);
  assert.ok(start >= 0, `${decl} missing`);
  let i = APP.indexOf('{', start);
  let depth = 0;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) break;
  }
  return APP.slice(start, i + 1);
}
function constSrc(name) {
  const start = APP.indexOf(`const ${name} = [`);
  assert.ok(start >= 0, `${name} missing`);
  return APP.slice(start, APP.indexOf('];', start) + 2);
}
function load(state = {}) {
  const code = `${constSrc('SHOP_TABS')}\n${src('function shopTabsAvailable(')}\n${src('function shopDefaultTab(')}\nreturn { SHOP_TABS, shopTabsAvailable, shopDefaultTab };`;
  return new Function('state', code)(state);
}
const full = () => ({ enabled: true,
  signedIn: true, buyEnabled: true,
  packs: [{ id: 'coins-200' }, { id: 'coins-600' }, { id: 'coins-1000' }],
  catalog: shop.CATALOG.map((x) => ({ id: x.id, kind: x.kind })),
});

test('tab list and order: Coins, Decks, Card backs, Tables, Live Host, Bundles', () => {
  const { SHOP_TABS, shopTabsAvailable } = load();
  assert.deepStrictEqual(SHOP_TABS.map((x) => x.id), ['coins', 'deck', 'back', 'table', 'unlock', 'pass', 'pack']);
  assert.deepStrictEqual(SHOP_TABS.map((x) => x.key), ['shopTabCoins', 'shopTabDecks', 'shopTabBacks', 'shopTabTables', 'shopTabLiveHost', 'shopTabPass', 'shopTabBundles']);
  // R58 (Dec 13, 2026): no bundles for now, so the Bundles tab is hidden.
  // R59: the Pass tab comes after Live Host.
  assert.deepStrictEqual(shopTabsAvailable(full()), ['coins', 'deck', 'back', 'table', 'unlock', 'pass']);
  // Every catalog kind has a tab.
  for (const x of shop.CATALOG) assert.ok(SHOP_TABS.some((tb) => tb.id === x.kind), x.kind);
});

test('items land in the right tab: each item tab lists only its own kind', () => {
  const render = src('function renderShop(');
  assert.match(render, /for \(const it of c\.catalog\) if \(it\.kind === active\) list\.appendChild\(shopItemCard\(it, c, eq\)\)/);
  // The Coins tab holds the coin packs and the sign-in / buy-off / test-mode notes.
  const coins = render.slice(render.indexOf("if (active === 'coins')"), render.indexOf('} else if (active)'));
  for (const k of ['shopPacks', 'shopSignIn', 'shopBuyOff', 'shopTestMode', 'buyPack']) assert.ok(coins.includes(k), k);
  assert.doesNotMatch(coins, /shopItemCard/);
});

test('a tab with zero items is hidden', () => {
  const { shopTabsAvailable } = load();
  const noPacks = full(); noPacks.catalog = noPacks.catalog.filter((x) => x.kind !== 'pack');
  assert.deepStrictEqual(shopTabsAvailable(noPacks), ['coins', 'deck', 'back', 'table', 'unlock', 'pass']);
  const noUnlock = full(); noUnlock.catalog = noUnlock.catalog.filter((x) => x.kind !== 'unlock');
  assert.deepStrictEqual(shopTabsAvailable(noUnlock), ['coins', 'deck', 'back', 'table', 'pass']);
  const noTables = full(); noTables.catalog = noTables.catalog.filter((x) => x.kind !== 'table');
  assert.ok(!shopTabsAvailable(noTables).includes('table'));
  const noCoinPacks = full(); noCoinPacks.packs = [];
  assert.ok(!shopTabsAvailable(noCoinPacks).includes('coins'));
  assert.deepStrictEqual(shopTabsAvailable(null), []);
  // R59: coins off hides the Pass tab.
  const off = full(); off.enabled = false;
  assert.ok(!shopTabsAvailable(off).includes('pass'));
});

test('default tab: Get more coins opens Coins, the back button opens Card backs, otherwise Decks', () => {
  const { shopDefaultTab, shopTabsAvailable } = load();
  const tabs = shopTabsAvailable(full());
  assert.strictEqual(shopDefaultTab('coins', tabs), 'coins');
  assert.strictEqual(shopDefaultTab('back', tabs), 'back');
  assert.strictEqual(shopDefaultTab(null, tabs), 'deck');
  assert.strictEqual(shopDefaultTab(null, ['coins', 'back', 'table']), 'back', 'first item tab if there are no decks');
  assert.strictEqual(shopDefaultTab('coins', ['deck', 'back']), 'deck', 'wanted tab hidden: fall back');
  assert.match(APP, /b\.id === 'btn-more-coins' \? 'coins' : b\.id === 'solo-bots-shop' \? 'unlock' : null/);
  assert.match(APP, /setShopOpen\(true, 'back'\)/);
  assert.match(src('function setShopOpen('), /state\.shopTab = shopDefaultTab\(want \|\| null, shopTabsAvailable\(state\.coins\)\)/);
});

test('the selected tab stays across re-renders while the shop is open', () => {
  const render = src('function renderShop(');
  // renderShop only picks a default when the current tab is missing or hidden.
  assert.match(render, /if \(!tabs\.includes\(state\.shopTab\)\) state\.shopTab = shopDefaultTab\(null, tabs\)/);
  assert.strictEqual((render.match(/shopDefaultTab\(/g) || []).length, 1);
  // Buying or using an item re-renders through renderCoins, not by reopening.
  assert.match(APP, /function selectShopTab\(id, focus\) \{\s*state\.shopTab = id;/);
});

test('accessible tabs: tablist, tab, tabpanel, aria-selected, arrow keys', () => {
  const render = src('function renderShop(');
  assert.match(render, /setAttribute\('role', 'tablist'\)/);
  assert.match(render, /setAttribute\('role', 'tab'\)/);
  assert.match(render, /panel\.setAttribute\('role', 'tabpanel'\)/);
  assert.match(render, /setAttribute\('aria-selected', id === active \? 'true' : 'false'\)/);
  assert.match(render, /ArrowRight/);
  assert.match(render, /ArrowLeft/);
  assert.match(CSS, /\.shop-tabs \{[^}]*flex-wrap: wrap/);
  assert.match(CSS, /\.shop-tab\.active/);
});

test('tab labels exist in English and Spanish, Spanish without accents', () => {
  const want = { shopTabCoins: ['Coins', 'Monedas'], shopTabDecks: ['Decks', 'Barajas'], shopTabBacks: ['Card backs', 'Reversos'], shopTabTables: ['Tables', 'Mesas'], shopTabBundles: ['Bundles', 'Paquetes'], shopTabLiveHost: ['Extras', 'Extras'], shopTabsLabel: ['Shop sections', 'Secciones de la tienda'] };
  for (const [k, [en, es]] of Object.entries(want)) {
    const hits = [...APP.matchAll(new RegExp(`\\b${k}: '([^']*)'`, 'g'))].map((m) => m[1]);
    assert.deepStrictEqual(hits, [en, es], k);
    assert.doesNotMatch(es, /[áéíóúÁÉÍÓÚü]/, `${k} Spanish has accents`);
  }
  // Rules and balance stay above the tabs.
  const render = src('function renderShop(');
  assert.ok(render.indexOf("t('shopRules')") < render.indexOf("'tablist'"));
  assert.ok(render.indexOf("$('shop-balance')") < render.indexOf("'tablist'"));
});
