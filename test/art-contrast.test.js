'use strict';
// Art audit (Dec 6, 2026): suit inks and the stock count must be readable.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

function lum(hex) {
  const c = hex.replace('#', '').match(/../g).map((h) => parseInt(h, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
const token = (n) => (css.match(new RegExp('--' + n + ':\\s*(#[0-9a-fA-F]{6})')) || [])[1];

test('every suit ink clears 4.5:1 on the cream face (deeper suit colours, Dannel)', () => {
  assert.ok(ratio(token('oros'), '#f7f3e9') >= 4.5, 'oros ' + ratio(token('oros'), '#f7f3e9').toFixed(2));
  for (const s of ['oros', 'copas', 'espadas', 'bastos']) {
    assert.ok(token(s), s + ' token');
    assert.ok(ratio(token(s), '#f7f3e9') >= 4.5, s + ' ' + ratio(token(s), '#f7f3e9').toFixed(2));
  }
});

test('suit colours come from one token each (no stray hardcoded oros gold)', () => {
  assert.ok(!/#c9971b/i.test(css));
  assert.ok(/\.card\.oros\s*\{\s*color:\s*var\(--oros\)/.test(css));
});

test('stock count uses light ink on its dark chip', () => {
  const rule = css.match(/\.stock-count\s*\{[^}]*\}/)[0];
  assert.match(rule, /color:\s*var\(--ink\)/);
  assert.ok(ratio(token('ink'), '#11161d') >= 4.5);
});

test('photo-deck wild badge scales with the card, not a fixed 16px', () => {
  const rule = css.match(/\.card\.sg \.wild, \.discard-top\.sg \.wild\s*\{[^}]*\}/)[0];
  assert.doesNotMatch(rule, /width:\s*16px/);
  assert.match(rule, /var\(--hc-w/);
  assert.match(css, /\.discard-top\.sg \.wild\s*\{\s*--wild-d:\s*calc\(var\(--pc-w/);
});
