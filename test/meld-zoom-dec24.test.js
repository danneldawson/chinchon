'use strict';

// Dec 24, 2026: zoom a table meld large on a crowded phone felt.
// Dec 29, 2026: zoom is double-tap or press-and-hold; a single tap lays off.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

function fnSource(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} missing`);
  let i = start + `function ${name}(`.length;
  let paren = 1;
  for (; i < APP.length && paren > 0; i++) {
    if (APP[i] === '(') paren++;
    else if (APP[i] === ')') paren--;
  }
  i = APP.indexOf('{', i);
  let depth = 0;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) break;
  }
  return APP.slice(start, i + 1);
}

const meldPointerIntent = new Function(`${fnSource('meldPointerIntent')}; return meldPointerIntent;`)();
const meldZoomShouldDismiss = new Function(`${fnSource('meldZoomShouldDismiss')}; return meldZoomShouldDismiss;`)();

test('single tap with one selected card still attaches; a lone tap does not zoom', () => {
  assert.strictEqual(meldPointerIntent({
    inspectable: true, canAttach: true, selectedCount: 0, longPress: false,
  }), 'hint');
  assert.strictEqual(meldPointerIntent({
    inspectable: true, canAttach: true, selectedCount: 1, longPress: false,
  }), 'attach');
  assert.strictEqual(meldPointerIntent({
    inspectable: true, canAttach: false, selectedCount: 0, longPress: false,
  }), 'hint');
  assert.strictEqual(meldPointerIntent({
    inspectable: true, canAttach: false, selectedCount: 1, longPress: false,
  }), 'hint');
});

test('double-tap or long-press opens zoom without attaching, even with a card selected', () => {
  assert.strictEqual(meldPointerIntent({
    inspectable: true, canAttach: true, selectedCount: 1, longPress: true,
  }), 'zoom');
  assert.strictEqual(meldPointerIntent({
    inspectable: true, canAttach: true, selectedCount: 1, doubleTap: true,
  }), 'zoom');
  assert.match(APP, /const MELD_ZOOM_HOLD_MS = 350;/);
  const bind = fnSource('bindMeldInspect');
  assert.match(bind, /intentNow\(\{ longPress: true \}\)/);
  assert.match(bind, /if \(cancelled \|\| wasHeld\)/);
  assert.match(bind, /attachTo\(meldIndex\)/);
});

test('dismiss closes zoom when the table, round, or room goes away', () => {
  assert.strictEqual(meldZoomShouldDismiss({
    roomOpen: true, showingTable: true, meldIndex: 1, meldCount: 6,
  }), false);
  assert.strictEqual(meldZoomShouldDismiss({
    roomOpen: true, showingTable: false, meldIndex: 1, meldCount: 6,
  }), true);
  assert.strictEqual(meldZoomShouldDismiss({
    roomOpen: false, showingTable: true, meldIndex: 1, meldCount: 6,
  }), true);
  assert.strictEqual(meldZoomShouldDismiss({
    roomOpen: true, showingTable: true, meldIndex: 8, meldCount: 6,
  }), true);
  assert.match(APP, /function closeMeldZoom\(/);
  assert.match(APP, /e\.key === 'Escape' && meldZoom\.open/);
  assert.match(APP, /meld-zoom-backdrop/);
  const closeFn = fnSource('closeMeldZoom');
  assert.doesNotMatch(closeFn, /meldZoom\.groups = null/, 'closing zoom keeps the felt groups so a second tap can reopen at once');
});

test('zoom overlay markup, bilingual labels, deck-art cards, and reduced motion', () => {
  assert.ok(HTML.includes('id="meld-zoom"'));
  assert.ok(HTML.includes('id="meld-zoom-cards"'));
  assert.ok(HTML.includes('id="meld-zoom-locked"'));
  const block = (lang) => APP.slice(APP.indexOf(`  ${lang}: {`), APP.indexOf('\n  },', APP.indexOf(`  ${lang}: {`)));
  for (const key of ['meldZoomClose', 'meldZoomLocked', 'meldZoomLabel', 'meldTapHint', 'meldZoomHint']) {
    assert.match(block('en'), new RegExp(`\\b${key}:`));
    assert.match(block('es'), new RegExp(`\\b${key}:`));
  }
  assert.match(APP, /cardFaceHtml\(c, \{ mark: true \}\)/);
  assert.match(APP, /faceClass\(c\)/);
  assert.match(CSS, /\.felt-meld\.inspectable \{[^}]*user-select: none/);
  assert.match(CSS, /\.felt-meld\.inspectable \{[^}]*-webkit-touch-callout: none/);
  assert.match(CSS, /\.meld-zoom-cards \{[^}]*flex-wrap: wrap/);
  const reduced = CSS.split('@media (prefers-reduced-motion: reduce)').slice(1).join('');
  assert.match(reduced, /\.meld-zoom:not\(\.hidden\) \.meld-zoom-panel \{ animation: none; \}/);
});
