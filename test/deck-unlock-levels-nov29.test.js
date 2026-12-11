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

test('one catalog: classic free, the art decks 500 coins', () => {
  const decks = shop.itemsOfKind('deck').map((d) => [d.id, d.price]);
  assert.deepStrictEqual(decks, [['classic', 0], ['stained-glass', 500], ['birra', 500]]);
  assert.deepStrictEqual(_internals.DEFAULT_UNLOCKED_DECKS, ['classic']);
  assert.strictEqual(_internals.DECK_UNLOCK_LEVELS, undefined, 'the level table is gone');
});

test('unlockedDecksFor: classic only, whatever the level', () => {
  const { unlockedDecksFor } = _internals;
  for (const level of [0, 1, 3, 12, 99, -4, 'x']) assert.deepStrictEqual(unlockedDecksFor({ level }), ['classic'], String(level));
});

test('both pickers say "Buy for 500 coins" on locked decks, in English and Spanish without accents', () => {
  assert.strictEqual((HTML.match(/data-unlock-deck="stained-glass">Buy for 500 coins</g) || []).length, 2);
  assert.strictEqual((HTML.match(/data-unlock-deck="birra">Buy for 500 coins</g) || []).length, 2);
  assert.ok(APP.includes("buyForCoins: 'Buy for {n} coins'"));
  assert.ok(APP.includes("buyForCoins: 'Comprar por {n} monedas'"));
  assert.ok(APP.includes("deckComingSoon: 'Proximamente'"), 'kept for when the shop is off');
  assert.doesNotMatch(APP, /deckUnlocksAt|Unlocks at level/);
  assert.ok(HTML.indexOf('/deck-levels.js') < HTML.indexOf('/app.js'), 'config loads before app.js');
});
