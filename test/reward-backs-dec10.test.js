'use strict';
// Dec 10, 2026 (Dannel): Negro unlocks at level 5 and Rosa strong at level 7.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const L = require('../public/deck-levels.js');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

test('reward backs unlock at levels 4, 5 and 7', () => {
  assert.deepStrictEqual(L.unlockedCardBacks(0), ['dos-esquinas']);
  assert.deepStrictEqual(L.unlockedCardBacks(4), ['dos-esquinas', 'horizonte']);
  assert.deepStrictEqual(L.unlockedCardBacks(6), ['dos-esquinas', 'horizonte', 'negro']);
  assert.deepStrictEqual(L.unlockedCardBacks(7), ['dos-esquinas', 'horizonte', 'negro', 'rosa']);
});

test('a saved back above your level falls back to Dos esquinas; old "alt" means Horizonte', () => {
  assert.strictEqual(L.resolveCardBack('rosa', 5), 'dos-esquinas');
  assert.strictEqual(L.resolveCardBack('rosa', 7), 'rosa');
  assert.strictEqual(L.resolveCardBack('alt', 4), 'horizonte');
  assert.strictEqual(L.resolveCardBack('main', 9), 'dos-esquinas');
});

test('the toggle steps through unlocked backs and wraps round', () => {
  assert.strictEqual(L.nextCardBack('dos-esquinas', 5), 'horizonte');
  assert.strictEqual(L.nextCardBack('horizonte', 5), 'negro');
  assert.strictEqual(L.nextCardBack('negro', 5), 'dos-esquinas');
  assert.strictEqual(L.nextCardBack('negro', 7), 'rosa');
  assert.strictEqual(L.nextCardBack('rosa', 7), 'dos-esquinas');
});

test('locked hint names the next reward level', () => {
  assert.strictEqual(L.nextCardBackLevel(0), 4);
  assert.strictEqual(L.nextCardBackLevel(4), 5);
  assert.strictEqual(L.nextCardBackLevel(5), 7);
  assert.strictEqual(L.nextCardBackLevel(7), 0);
});

test('each reward back has a cache-busted CSS variable', () => {
  assert.match(css, /body\.back-negro \{ --card-back: url\("\/card-back-negro\.webp\?v=20261210"\); \}/);
  assert.match(css, /body\.back-rosa \{ --card-back: url\("\/card-back-rosa\.webp\?v=20261210"\); \}/);
});
