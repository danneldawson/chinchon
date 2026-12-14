// Card faces v2 (Dec 8, 2026): new suit emblems, 2px suit outline, bigger
// ranks and emblems, the brand-mark wild, and the level-4 Horizonte back.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const APP = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8');
const between = (a, b) => APP.slice(APP.indexOf(a), APP.indexOf(b));

function faces() {
  const src = between('const SUIT_SVG', '// Full card as a styled element') + '\n' +
    between('function faceClass(card)', '// Suit emblems (Dec 8');
  const ctx = {
    window: { __isWild: (c) => c.rank === 1 && c.suit === 'Oros' },
    usingStainedGlass: () => false, stainedGlassSrc: () => '', escapeHtml: String, console,
  };
  vm.createContext(ctx);
  vm.runInContext(src + '\nthis.cardFaceHtml = cardFaceHtml; this.suitEmblem = suitEmblem;', ctx);
  return ctx;
}

test('the four new emblems are flat and take the suit colour', () => {
  const { suitEmblem } = faces();
  for (const suit of ['Oros', 'Copas', 'Espadas', 'Bastos']) {
    const svg = suitEmblem(suit);
    assert.match(svg, /viewBox="0 0 100 100"/, suit);
    assert.match(svg, /fill="currentColor"/, suit);
    assert.doesNotMatch(svg, /#[0-9a-f]{3,6}/i, `${suit} has no hard-coded colour`);
  }
  // the v2 oros: a ring with a four-point star inside
  assert.match(suitEmblem('Oros'), /M50 22 57\.78 42\.22 78 50 57\.78 57\.78 50 78/);
});

test('the classic wild shows the brand mark and horizon, with no 1, coin or star', () => {
  const { cardFaceHtml } = faces();
  for (const compact of [false, true]) {
    const html = cardFaceHtml({ rank: 1, suit: 'Oros' }, { compact, mark: true });
    assert.match(html, /class="marca"/);
    assert.match(html, /marca-large/);
    assert.match(html, /marca-small/);
    assert.match(html, /class="horizon"/);
    assert.match(html, /sr-only">1 de Oros \(wild\)/);
    assert.doesNotMatch(html, /★/);
    assert.doesNotMatch(html, /class="(rank|tc-rank)"/);
  }
  const other = cardFaceHtml({ rank: 7, suit: 'Oros' }, {});
  assert.doesNotMatch(other, /marca|★/);
});

test('face-up classic cards get a 2px suit-coloured outline; the old wild styling is gone', () => {
  assert.match(CSS, /:where\(\.card, \.discard-top, \.tray-card, \.fm-card, \.fly-card:not\(\.face-down\)\):not\(\.sg\) \{\s*border: 2px solid currentColor;/);
  assert.doesNotMatch(CSS, /^\.card \.wild \{/m);
  assert.doesNotMatch(CSS, /^\.discard-top \.wild \{/m);
  assert.doesNotMatch(CSS, /\.(card|tray-card|fm-card|discard-top)\.has-wild \{ border-color/);
});

test('ranks and emblems scale from the card width (44.5/76 and 54/76)', () => {
  assert.match(CSS, /@property --face-w \{ syntax: '<length>'; inherits: true;/);
  assert.match(CSS, /font-size: calc\(var\(--face-w\) \* 0\.5855\); font-weight: 800; letter-spacing: -1px;/);
  assert.match(CSS, /width: min\(calc\(var\(--face-w\) \* 0\.7105\), calc\(var\(--face-w\) - 16px\)\);/);
  assert.match(CSS, /#hand \.card \{ --face-w: var\(--hc-w\); \}/);
});

test('the wild has the gold double frame and a full-width horizon over the mark', () => {
  assert.match(CSS, /\.has-wild:not\(\.sg\) \{\s*color: var\(--oros\); border: 3px solid var\(--oros\);/);
  assert.match(CSS, /\.has-wild:not\(\.sg\)::before \{\s*content: ''; position: absolute; inset: 1px; border: 2px solid var\(--oros\);/);
  assert.match(CSS, /\.horizon \{\s*position: absolute; left: 3px; right: 3px; top: 50%; z-index: 1;/);
  assert.match(CSS, /@container face \(max-width: 43\.99px\)/);
});

test('Dos esquinas is everyone\u2019s back; Horizonte is a shop item (Dec 11)', () => {
  const shop = require('../public/deck-levels.js');
  assert.strictEqual(shop.item('dos-esquinas').price, 0);
  assert.strictEqual(shop.item('horizonte').price, 100); // R58: card backs 100
  // The back button in the game opens the shop (it only cycles when coins are off).
  assert.match(APP, /if \(state\.coins && state\.coins\.enabled\) \{ setShopOpen\(true, 'back'\); return; \}/);
});
