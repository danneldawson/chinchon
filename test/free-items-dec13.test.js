'use strict';
// Dec 13, 2026 (Dannel): "Everything will be to shop except the classic deck
// and dos esquinas card back", corrected the same day: the blue table is free
// too. Free for everyone: Classic deck, Dos esquinas back, blue table.
// Everything else costs coins.
const test = require('node:test');
const assert = require('node:assert');
const shop = require('../public/deck-levels.js');

test('the only free items are Classic, Dos esquinas and the blue table', () => {
  const free = shop.CATALOG.filter((x) => x.price === 0).map((x) => x.id).sort();
  assert.deepStrictEqual(free, ['blue', 'classic', 'dos-esquinas', 'stained-glass']);
  assert.deepStrictEqual(shop.freeItems('deck'), ['classic', 'stained-glass']);
  assert.deepStrictEqual(shop.freeItems('back'), ['dos-esquinas']);
  assert.deepStrictEqual(shop.freeItems('table'), ['blue']);
});

test('Negro and Rosa cost the backs price (100 since R58); every paid item uses its kind price', () => {
  assert.strictEqual(shop.item('negro').price, 100);
  assert.strictEqual(shop.item('rosa').price, 100);
  const tier = { deck: 200, back: 100, table: 50, unlock: 200 }; // R58 prices; unlock: Live Host, 200 since Dec 15
  for (const x of shop.CATALOG) if (x.price !== 0 && x.kind !== 'pack') assert.strictEqual(x.price, (x.id === 'more-bots' || x.id === 'game-modes') ? 300 : tier[x.kind], x.id); // more-bots and game-modes: 300
});

test('a player who owns nothing can use only the free items; the defaults are all free', () => {
  assert.deepStrictEqual(shop.openItems('back', [], false), ['dos-esquinas']);
  assert.deepStrictEqual(shop.openItems('deck', [], false), ['classic', 'stained-glass']);
  assert.deepStrictEqual(shop.openItems('table', [], false), ['blue']);
  assert.strictEqual(shop.isOpen('negro', [], false), false);
  assert.strictEqual(shop.isOpen('negro', ['negro'], false), true);
  for (const kind of shop.KINDS) assert.strictEqual(shop.item(shop.DEFAULTS[kind]).price, 0, kind);
  assert.strictEqual(shop.DEFAULTS.table, 'blue');
});
