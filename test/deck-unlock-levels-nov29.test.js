'use strict';
// Nov 29, 2026: one shared config drives the server and the labels.
// Dec 10, 2026 (Dannel): levels no longer unlock anything.
// Dec 11, 2026 (coin shop): the config is the shop catalog. Classic is free;
// Stained Glass and Birra are 500 coins each, and a locked deck says
// "Buy for 500 coins" / "Comprar por 500 monedas" (no level text). The
// owner's full-access account has every deck open for testing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { _internals } = require('../server');
const shop = require('../public/deck-levels.js');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');

test('one catalog: classic free, the art decks 200 coins (R58)', () => {
  const decks = shop.itemsOfKind('deck').map((d) => [d.id, d.price]);
  assert.deepStrictEqual(decks, [['classic', 0], ['stained-glass', 0], ['birra', 200], ['hispania', 200], ['americana', 200]]);
  assert.deepStrictEqual(_internals.DEFAULT_UNLOCKED_DECKS, ['classic', 'stained-glass']);
  assert.strictEqual(_internals.DECK_UNLOCK_LEVELS, undefined, 'the level table is gone');
});

test('unlockedDecksFor: free decks only, whatever the level', () => {
  const { unlockedDecksFor } = _internals;
  for (const level of [0, 1, 3, 12, 99, -4, 'x']) assert.deepStrictEqual(unlockedDecksFor({ level }), ['classic', 'stained-glass'], String(level));
});

test('locked decks say "Buy for {n} coins" / "Comprar por 500 monedas" in the shop, no level text', () => {
  assert.ok(APP.includes("buyForCoins: 'Buy for {n} coins'"));
  assert.ok(APP.includes("buyForCoins: 'Comprar por {n} monedas'"));
  assert.match(APP, /t\('buyForCoins'\)\.replace\('\{n\}', it\.price\.toLocaleString\(\)\)/);
  assert.doesNotMatch(APP, /deckUnlocksAt|Unlocks at level/);
  assert.doesNotMatch(HTML, /data-unlock-deck/, 'no per-deck lock labels outside the shop');
  assert.ok(HTML.indexOf('/deck-levels.js') < HTML.indexOf('/app.js'), 'config loads before app.js');
});
