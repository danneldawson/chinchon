'use strict';
// New card backs + favicon (Dec 6, 2026).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const pub = (f) => path.join(__dirname, '..', 'public', f);
const css = fs.readFileSync(pub('style.css'), 'utf8');
const html = fs.readFileSync(pub('index.html'), 'utf8');
const js = fs.readFileSync(pub('app.js'), 'utf8');

function webpSize(file) {
  const b = fs.readFileSync(file);
  assert.strictEqual(b.toString('ascii', 0, 4), 'RIFF');
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8L') { const bits = b.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]; }
  if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

test('both backs ship as 228x330 WebP (3x the 76x110 slot) and stay small', () => {
  for (const f of ['card-back.webp', 'card-back-horizonte.webp', 'card-back-negro.webp', 'card-back-rosa.webp']) {
    assert.deepStrictEqual(webpSize(pub(f)), [228, 330], f);
    assert.ok(fs.statSync(pub(f)).size < 20000, f + ' size');
  }
  assert.ok(!fs.existsSync(pub('card-back.jpg')), 'old jpg removed');
});

test('every back is drawn from one variable, cover-fitted (no stretch)', () => {
  assert.ok(!/card-back\.jpg/.test(css));
  assert.match(css, /--card-back:\s*url\("\/card-back\.webp"\)/);
  assert.match(css, /body\.back-alt\s*\{\s*--card-back:\s*url\("\/card-back-horizonte\.webp\?v=20261209"\)/);
  const uses = css.match(/var\(--card-back\)[^;]*/g) || [];
  assert.ok(uses.length >= 5);
  for (const u of uses) assert.match(u, /cover/, u);
});

test('favicon links point at files that exist', () => {
  for (const f of ['favicon.svg', 'favicon-32.png', 'favicon-16.png', 'favicon-256.png']) {
    assert.ok(html.includes('href="/' + f + '"'), f + ' linked');
    assert.ok(fs.existsSync(pub(f)), f + ' exists');
  }
});

test('alternate back toggle is remembered per device and labelled in both languages', () => {
  assert.doesNotMatch(html, /id="btn-back"/, 'removed from the table Dec 14, 2026; backs are chosen in the shop');
  assert.match(js, /localStorage\.setItem\(BACK_KEY/);
  assert.match(js, /classList\.toggle\('back-alt'/);
  assert.strictEqual((js.match(/backName_rosa:/g) || []).length, 2);
});
