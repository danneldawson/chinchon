'use strict';
// R55 (Dec 13, 2026, Dannel): "Locked decks can show in the shop just shop-able,
// a hover over should bring 4 cards sample with joker, another 1, a 7 and a king."
// The shop is the single place to use and buy decks. Every shop deck, owned or
// locked, previews 4 cards in its own art: 1 de Oros (the joker/wild), 1 de
// Bastos, 7 de Copas, 12 de Espadas.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const shop = require('../public/deck-levels.js');
const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

function src(decl) {
  const start = APP.indexOf(decl);
  assert.ok(start >= 0, decl + ' missing');
  let i = APP.indexOf('{', start);
  let depth = 0;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) break;
  }
  return APP.slice(start, i + 1);
}

test('locked decks are shown in the shop, where they can be bought', () => {
  const render = src('function renderShop(');
  assert.match(render, /for \(const it of c\.catalog\) if \(it\.kind === active\) list\.appendChild\(shopItemCard\(it, c, eq\)\)/, 'every deck of the catalog is listed, locked or not');
  assert.doesNotMatch(render, /kind === 'deck'[^\n]*\.open/, 'no ownership filter on the deck list');
  const card = src('function shopItemCard(');
  assert.match(card, /buyForCoins/, 'a locked item shows its price with Buy');
  const locked = shop.itemsOfKind('deck').filter((d) => d.price > 0).map((d) => d.id);
  assert.deepStrictEqual(locked, ['stained-glass', 'birra']);
});

test('no deck list outside the shop: solo and waiting room show the deck name and open the shop', () => {
  assert.match(HTML, /id="deck-picker-solo"[\s\S]*?id="solo-deck-name"[\s\S]*?data-open-shop/);
  assert.match(HTML, /id="room-deck-chosen"[\s\S]*?id="room-deck-name"[\s\S]*?id="btn-room-shop"[^>]*data-open-shop/);
  // No deck tiles or deck options anywhere except the shop's own thumbnails.
  assert.doesNotMatch(HTML, /data-deck=|class="deck-option|deck-choice/);
  assert.doesNotMatch(HTML, /deck-thumb/);
  // A deck the player does not own falls back to Classic outside the shop.
  assert.match(src('function applyDeckChoice('), /if \(!deckIsUnlocked\(value\)\) value = 'classic';/);
});

test('the preview has exactly 4 cards: joker (1 de Oros), another 1, a 7 and a king', () => {
  const m = /const DECK_SAMPLE_CARDS = (\[[\s\S]*?\]);/.exec(APP);
  assert.ok(m, 'DECK_SAMPLE_CARDS missing');
  const cards = JSON.parse(JSON.stringify(vm.runInNewContext(m[1])));
  assert.strictEqual(cards.length, 4);
  assert.deepStrictEqual(cards.map((c) => [c.rank, c.suit]), [[1, 'Oros'], [1, 'Bastos'], [7, 'Copas'], [12, 'Espadas']]);
  assert.strictEqual(new Set(cards.map((c) => c.suit)).size, 4, 'one of each suit');
  // Art decks use their own files; Classic uses its own faces and brand-mark wild.
  const face = src('function deckFaceHtml(');
  assert.match(face, /\/decks\/\$\{deck\}\/\$\{nn\}-\$\{suit\}\.webp/);
  assert.match(face, /if \(wild\) return marcaFaceHtml\(\);/);
  for (const deck of ['stained-glass', 'birra']) {
    for (const f of ['01-oros', '01-bastos', '07-copas', '12-espadas']) {
      assert.ok(fs.existsSync(path.join(ROOT, 'public/decks', deck, f + '.webp')), deck + '/' + f);
    }
  }
  // Every deck in the shop gets the preview, owned or locked.
  const card = src('function shopItemCard(');
  assert.match(card, /if \(it\.kind === 'deck'\) \{/);
  assert.match(card, /sample\.innerHTML = DECK_SAMPLE_CARDS\.map/);
  assert.doesNotMatch(card.slice(card.indexOf("if (it.kind === 'deck')"), card.indexOf('card.appendChild(sample)')), /it\.open|it\.owned/);
});

test('hover, keyboard focus and tap open the preview; tapping the preview never buys', () => {
  const card = src('function shopItemCard(');
  assert.match(card, /pointerenter', \(e\) => \{ if \(e\.pointerType === 'mouse'\) setDeckPreview/);
  assert.match(card, /focus', \(\) => \{ if \(th\.matches\(':focus-visible'\)\) setDeckPreview/);
  const click = card.slice(card.indexOf("th.addEventListener('click'"), card.indexOf('pointerenter'));
  assert.match(click, /e\.stopPropagation\(\)/);
  assert.doesNotMatch(click, /buyItem|useItem/);
  assert.match(card, /shopEl\('button', it\.id === 'classic'/);
  assert.match(APP, /document\.addEventListener\('click', \(e\) => \{\s*if \(!\(e\.target\.closest && e\.target\.closest\('\.deck-preview-btn'\)\)\)/, 'a tap elsewhere closes it');
  // Buy stays on its own button.
  assert.match(card, /b\.addEventListener\('click', \(\) => buyItem\(it\.id, b\)\)/);
});

test('preview layout and labels: one row of 4, smaller on phones, EN/ES labels without accents', () => {
  assert.match(CSS, /\.shop-item\.preview-open \.deck-sample \{ display: flex; \}/);
  assert.match(CSS, /@media \(max-width: 420px\) \{\s*\.shop-item \.deck-sample/);
  assert.match(APP, /deckPreviewLabel: 'Preview: joker, 1, 7, king'/);
  assert.match(APP, /deckPreviewLabel: 'Vista previa: comodin, 1, 7, rey'/);
  assert.match(src('function shopItemCard('), /th\.setAttribute\('aria-label', t\('deckPreviewLabel'\)\)/);
});
