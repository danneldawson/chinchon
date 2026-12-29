'use strict';

// Dec 29, 2026 (Dannel): every UI yellow is Spanish Oros Gold.
// Palette: #F4BE37 primary, #F7DC8C / #C9951E / #D4A12A tones, dark text #111317.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', 'public');
const PALETTE = new Set(['F4BE37', 'F7DC8C', 'C9951E', 'D4A12A', '111317']);
// Card-face oros ink, cream faces, felt wood, rainbow cloth art, Google mark.
const ALLOW = new Set([
  ...PALETTE,
  '86630C', '735308',
  'F7F3E9', 'F3EFE2', 'F7F4E9', 'F4F1EA',
  '6E4524', '3F2713',
  '9C8A31',
  'FBBC05',
]);

function hexes(text) {
  const out = [];
  for (const m of text.matchAll(/#([0-9A-Fa-f]{3,8})\b/g)) {
    let h = m[1];
    if (h.length === 3) h = [...h].map((c) => c + c).join('');
    if (h.length === 8) h = h.slice(0, 6);
    if (h.length === 6) out.push(h.toUpperCase());
  }
  return out;
}

function isUiYellow(hex) {
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return s >= 0.35 && h >= 32 && h <= 68 && l >= 0.22 && l <= 0.88;
}

test('public CSS has no stray off-palette yellow hex outside the allowlist', () => {
  const files = fs.readdirSync(ROOT).filter((f) => f.endsWith('.css'));
  const stray = [];
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const hex of hexes(text)) {
      if (isUiYellow(hex) && !ALLOW.has(hex)) stray.push(file + ' #' + hex);
    }
  }
  assert.deepStrictEqual(stray, []);
});

test('legacy gold #ffcf4d is gone from public CSS, the brand mark, and level badges', () => {
  for (const file of fs.readdirSync(ROOT).filter((f) => /\.(css|svg)$/.test(f))) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.doesNotMatch(text, /#ffcf4d/i, file);
  }
  const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  assert.doesNotMatch(app, /#ffcf4d/i);
  assert.match(fs.readFileSync(path.join(ROOT, 'brand-mark-yellow.svg'), 'utf8'), /#F4BE37/);
});
