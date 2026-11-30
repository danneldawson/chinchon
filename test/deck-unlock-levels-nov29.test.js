// Nov 29, 2026 (Dannel): locked decks say when they unlock instead of "Locked".
// Stained glass unlocks at level 1, birra at level 3 (corrected from 2), classic
// is open to everyone. One shared config drives both the server and the labels.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { _internals } = require('../server');
const { DECK_UNLOCK_LEVELS } = require('../public/deck-levels.js');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');

test('one unlock config: classic 0, stained-glass 1, birra 3', () => {
  assert.deepStrictEqual({ ...DECK_UNLOCK_LEVELS }, { classic: 0, 'stained-glass': 1, birra: 3 });
  assert.strictEqual(_internals.DECK_UNLOCK_LEVELS, DECK_UNLOCK_LEVELS, 'the server uses the same object');
});

test('unlockedDecksFor follows the level: 0 classic, 1 adds stained glass, 3 adds birra', () => {
  const { unlockedDecksFor } = _internals;
  assert.deepStrictEqual(unlockedDecksFor({ level: 0 }), ['classic']);
  assert.deepStrictEqual(unlockedDecksFor({ level: 1 }), ['classic', 'stained-glass']);
  assert.deepStrictEqual(unlockedDecksFor({ level: 2 }), ['classic', 'stained-glass'], 'birra is not open at level 2');
  assert.deepStrictEqual(unlockedDecksFor({ level: 3 }), ['classic', 'stained-glass', 'birra']);
  assert.deepStrictEqual(unlockedDecksFor({ level: 12 }), ['classic', 'stained-glass', 'birra']);
  assert.deepStrictEqual(unlockedDecksFor({ level: -4 }), ['classic']);
  assert.deepStrictEqual(unlockedDecksFor({ level: 'x' }), ['classic']);
});

test('both pickers label the locked decks with their unlock level, in English and Spanish without accents', () => {
  assert.strictEqual((HTML.match(/data-unlock-deck="stained-glass">Unlocks at level 1</g) || []).length, 2);
  assert.strictEqual((HTML.match(/data-unlock-deck="birra">Unlocks at level 3</g) || []).length, 2);
  assert.doesNotMatch(HTML, /data-i18n="deckLocked"/);
  assert.ok(APP.includes("deckUnlocksAt: 'Unlocks at level {n}'"));
  assert.ok(APP.includes("deckUnlocksAt: 'Se desbloquea en nivel {n}'"));
  assert.doesNotMatch(APP, /deckLocked|Bloqueada/);
  assert.match(APP, /window\.DECK_UNLOCK_LEVELS/, 'the label number comes from the shared config');
  assert.ok(HTML.indexOf('/deck-levels.js') < HTML.indexOf('/app.js'), 'config loads before app.js');
});
