'use strict';
// Dec 14, 2026 (Dannel): "Build a rainbow table cloth" - a 50-coin table item.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const shop = require('../public/deck-levels.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');

test('rainbow felt is a 50-coin table in the shop, named in English and Spanish without accents', () => {
  const it = shop.item('rainbow-felt');
  assert.deepStrictEqual([it.kind, it.price, it.en, it.es], ['table', 50, 'Rainbow felt', 'Paño arcoiris']);
  assert.doesNotMatch(it.es, /[áéíóú]/);
});

test('rainbow felt opens only once owned (or for full access), like the green felt', () => {
  assert.ok(!shop.openItems('table', [], false).includes('rainbow-felt'));
  assert.ok(shop.openItems('table', ['rainbow-felt'], false).includes('rainbow-felt'));
  assert.ok(shop.openItems('table', [], true).includes('rainbow-felt'));
  assert.strictEqual(shop.resolveTable('rainbow-felt', ['blue']), 'blue', 'not owned falls back to blue');
  assert.strictEqual(shop.resolveTable('rainbow-felt', shop.openItems('table', ['rainbow-felt'], false)), 'rainbow-felt');
});

test('the table gets its own class and a pure-CSS rainbow felt with the dark vignette', () => {
  assert.match(read('app.js'), /classList\.toggle\('table-rainbow-felt', id === 'rainbow-felt'\)/);
  const css = read('style.css');
  const rule = css.slice(css.indexOf('body.table-rainbow-felt #game > #table::before {'));
  assert.ok(css.includes('body.table-rainbow-felt #game > #table::before {'));
  assert.match(rule.slice(0, 500), /linear-gradient\(115deg/);
  assert.match(rule.slice(0, 500), /rgba\(0,0,0,\.38\)/);
  // Dec 31, 2026 (Dannel): the only image is the tiny shared brand-mark SVG.
  const urls = rule.slice(0, rule.indexOf('}')).match(/url\([^)]*\)/g) || [];
  assert.deepStrictEqual(urls, ['url(/felt-mark-rainbow.svg)'], 'only the small felt mark');
});
