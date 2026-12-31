'use strict';

// Dec 28, 2026 (Dannel): "Delete Birra deck". The art folder is gone, the
// catalog no longer lists it, and a leftover birra value falls back to
// Stained Glass.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { _internals } = require('../server');
const shop = require('../public/deck-levels.js');

test('birra is not a catalog deck, not accepted, and falls back to stained-glass', () => {
  assert.strictEqual(shop.item('birra'), null);
  assert.ok(!shop.itemsOfKind('deck').some((d) => d.id === 'birra'));
  assert.strictEqual(_internals.isCardDeck('birra'), false);
  assert.strictEqual(_internals.cardDeckOf('birra'), 'stained-glass');
  assert.ok(!fs.existsSync(path.join(__dirname, '..', 'public', 'decks', 'birra')));
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8'), /deckBirra/);
});
