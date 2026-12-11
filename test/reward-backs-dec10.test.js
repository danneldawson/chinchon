'use strict';
// Dec 10, 2026 (Dannel): Negro and Rosa strong join the card backs.
// Dec 11, 2026 (coin shop): Dos esquinas, Negro and Rosa are free for
// everyone; Horizonte is bought with coins (200). Levels unlock nothing. The
// owner's full-access account has every back, and the toggle steps through
// whatever is open.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const L = require('../public/deck-levels.js');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

test('everyone gets the free backs; Horizonte only when owned', () => {
  assert.deepStrictEqual(L.unlockedCardBacks([], false), ['dos-esquinas', 'negro', 'rosa']);
  assert.deepStrictEqual(L.unlockedCardBacks(['horizonte'], false), ['dos-esquinas', 'horizonte', 'negro', 'rosa']);
  assert.deepStrictEqual(L.unlockedCardBacks(undefined, false), ['dos-esquinas', 'negro', 'rosa']);
});

test('full access opens every back and every deck', () => {
  assert.deepStrictEqual(L.unlockedCardBacks([], true), ['dos-esquinas', 'horizonte', 'negro', 'rosa']);
  assert.deepStrictEqual(L.unlockedDecks([], true), ['classic', 'stained-glass', 'birra']);
});

test('a saved locked back falls back to Dos esquinas; old "alt" means Horizonte', () => {
  const free = L.unlockedCardBacks([], false);
  const all = L.unlockedCardBacks([], true);
  assert.strictEqual(L.resolveCardBack('horizonte', free), 'dos-esquinas');
  assert.strictEqual(L.resolveCardBack('alt', free), 'dos-esquinas');
  assert.strictEqual(L.resolveCardBack('rosa', free), 'rosa');
  assert.strictEqual(L.resolveCardBack('alt', all), 'horizonte');
  assert.strictEqual(L.resolveCardBack('main', all), 'dos-esquinas');
});

test('the toggle steps through open backs and wraps round', () => {
  const free = L.unlockedCardBacks([], false);
  const all = L.unlockedCardBacks([], true);
  assert.strictEqual(L.nextCardBack('dos-esquinas', free), 'negro');
  assert.strictEqual(L.nextCardBack('rosa', free), 'dos-esquinas');
  assert.strictEqual(L.nextCardBack('dos-esquinas', all), 'horizonte');
  assert.strictEqual(L.nextCardBack('negro', all), 'rosa');
  assert.strictEqual(L.nextCardBack('rosa', all), 'dos-esquinas');
});

test('each new back has a cache-busted CSS variable', () => {
  assert.match(css, /body\.back-negro \{ --card-back: url\("\/card-back-negro\.webp\?v=20261210"\); \}/);
  assert.match(css, /body\.back-rosa \{ --card-back: url\("\/card-back-rosa\.webp\?v=20261210"\); \}/);
});
