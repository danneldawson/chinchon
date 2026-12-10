'use strict';
// Dec 10, 2026 (Dannel): Negro and Rosa strong join the card backs. Until the
// coin shop opens, only Dos esquinas is open; the owner's full-access account
// has every back, and the toggle steps through whatever is open.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const L = require('../public/deck-levels.js');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

test('everyone gets only Dos esquinas, at any level', () => {
  for (const lv of [0, 4, 7, 50]) assert.deepStrictEqual(L.unlockedCardBacks(lv, false), ['dos-esquinas']);
});

test('full access opens every back and every deck', () => {
  assert.deepStrictEqual(L.unlockedCardBacks(0, true), ['dos-esquinas', 'horizonte', 'negro', 'rosa']);
  assert.deepStrictEqual(L.unlockedDecks(0, true), ['classic', 'stained-glass', 'birra']);
});

test('a saved locked back falls back to Dos esquinas; old "alt" means Horizonte', () => {
  assert.strictEqual(L.resolveCardBack('rosa', 9, false), 'dos-esquinas');
  assert.strictEqual(L.resolveCardBack('rosa', 0, true), 'rosa');
  assert.strictEqual(L.resolveCardBack('alt', 0, true), 'horizonte');
  assert.strictEqual(L.resolveCardBack('main', 0, true), 'dos-esquinas');
});

test('the toggle steps through open backs and wraps round', () => {
  assert.strictEqual(L.nextCardBack('dos-esquinas', 9, false), 'dos-esquinas');
  assert.strictEqual(L.nextCardBack('dos-esquinas', 0, true), 'horizonte');
  assert.strictEqual(L.nextCardBack('negro', 0, true), 'rosa');
  assert.strictEqual(L.nextCardBack('rosa', 0, true), 'dos-esquinas');
});

test('each new back has a cache-busted CSS variable', () => {
  assert.match(css, /body\.back-negro \{ --card-back: url\("\/card-back-negro\.webp\?v=20261210"\); \}/);
  assert.match(css, /body\.back-rosa \{ --card-back: url\("\/card-back-rosa\.webp\?v=20261210"\); \}/);
});
