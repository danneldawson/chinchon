// Nov 29, 2026: one shared unlock config drives the server and the labels.
// Dec 10, 2026 (Dannel): levels no longer unlock anything. Only classic is
// open until the coin shop; locked decks say "Coming soon". The owner's
// full-access account has every deck open for testing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { _internals } = require('../server');
const { DECK_UNLOCK_LEVELS } = require('../public/deck-levels.js');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');

test('one unlock config: classic open, the art decks locked', () => {
  assert.deepStrictEqual({ ...DECK_UNLOCK_LEVELS }, { classic: 0, 'stained-glass': null, birra: null });
  assert.strictEqual(_internals.DECK_UNLOCK_LEVELS, DECK_UNLOCK_LEVELS, 'the server uses the same object');
});

test('unlockedDecksFor: classic only, whatever the level', () => {
  const { unlockedDecksFor } = _internals;
  for (const level of [0, 1, 3, 12, 99, -4, 'x']) assert.deepStrictEqual(unlockedDecksFor({ level }), ['classic'], String(level));
});

test('both pickers say "Coming soon" on locked decks, in English and Spanish without accents', () => {
  assert.strictEqual((HTML.match(/data-unlock-deck="stained-glass">Coming soon</g) || []).length, 2);
  assert.strictEqual((HTML.match(/data-unlock-deck="birra">Coming soon</g) || []).length, 2);
  assert.ok(APP.includes("deckComingSoon: 'Coming soon'"));
  assert.ok(APP.includes("deckComingSoon: 'Proximamente'"));
  assert.doesNotMatch(APP, /deckUnlocksAt|Unlocks at level/);
  assert.ok(HTML.indexOf('/deck-levels.js') < HTML.indexOf('/app.js'), 'config loads before app.js');
});
