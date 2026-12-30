'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { _internals } = require('../server');
const shop = require('../public/deck-levels');

const PUB = path.join(__dirname, '..', 'public');
const DECK = path.join(PUB, 'decks', 'americana');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const REVEAL = fs.readFileSync(path.join(PUB, 'shuffled-reveal.js'), 'utf8');

test('americana deck has all 40 faces plus preview under 400 KB budget', () => {
  const suits = ['oros', 'copas', 'espadas', 'bastos'];
  const ranks = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
  let total = 0;
  for (const suit of suits) {
    for (const rank of ranks) {
      const file = `${String(rank).padStart(2, '0')}-${suit}.webp`;
      const stat = fs.statSync(path.join(DECK, file));
      assert.ok(stat.size > 0, `${file} non-empty`);
      total += stat.size;
    }
  }
  const prev = fs.statSync(path.join(DECK, 'preview.webp'));
  assert.ok(prev.size > 0, 'preview.webp non-empty');
  total += prev.size;
  assert.ok(total <= 409600, `total ${total} bytes within 409600-byte budget`);
});

test('americana is wired in shop, server, shuffled reveal, and app.js', () => {
  assert.strictEqual(_internals.cardDeckOf('americana'), 'americana');
  assert.strictEqual(_internals.isCardDeck('americana'), true);
  assert.ok(_internals.CARD_DECKS.includes('americana'));
  assert.deepStrictEqual(shop.item('americana'), {
    id: 'americana', kind: 'deck', price: 200, en: 'Americana', es: 'Americana',
  });
  assert.ok(shop.unlockedDecks(['americana'], false).includes('americana'));
  assert.ok(shop.unlockedDecks([], true).includes('americana'));
  assert.match(APP, /deckAmericana: 'Americana'/);
  assert.match(APP, /shopDesc_americana: 'Vintage banknote art/);
  assert.match(APP, /shopDesc_americana: 'Arte estilo billete clasico/);
  assert.match(REVEAL, /'americana'/);
});

test('signed-in landing preview uses full marcaFaceHtml for Classic wild card', () => {
  assert.match(APP, /function paintLandingPreview\(\)[\s\S]*?if \(state\.account\) \{\s*box\.innerHTML = `<span class="landing-card card oros has-wild">\$\{marcaFaceHtml\(\)\}<\/span>`/);
});
