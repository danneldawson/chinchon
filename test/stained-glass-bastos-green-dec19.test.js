'use strict';

// Dec 19, 2026 (Dannel): the Stained Glass Bastos clubs had blue diamond tips.
// Those tips now use the same green as the staff. Espadas stays the blue suit.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const DECK = path.join(__dirname, '..', 'public', 'decks', 'stained-glass');
const BASTOS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12].map((n) => `${String(n).padStart(2, '0')}-bastos.webp`);

function hsv(r, g, b) {
  const rf = r / 255, gf = g / 255, bf = b / 255;
  const mx = Math.max(rf, gf, bf), mn = Math.min(rf, gf, bf);
  const df = mx - mn;
  let h = 0;
  if (df !== 0) {
    if (mx === rf) h = (60 * ((gf - bf) / df) + 360) % 360;
    else if (mx === gf) h = (60 * ((bf - rf) / df) + 120) % 360;
    else h = (60 * ((rf - gf) / df) + 240) % 360;
  }
  return { h, s: mx === 0 ? 0 : df / mx, v: mx };
}

function decodeRgb(file) {
  const ff = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], {
    encoding: 'buffer',
    maxBuffer: 2 * 1024 * 1024,
  });
  if (ff.error || ff.status !== 0) return null;
  return ff.stdout;
}

test('Stained Glass Bastos files are present for every rank', () => {
  for (const name of BASTOS) {
    assert.ok(fs.existsSync(path.join(DECK, name)), name);
  }
});

test('Stained Glass Bastos tips are green, not blue', (t) => {
  const probe = decodeRgb(path.join(DECK, '01-bastos.webp'));
  if (!probe) {
    t.skip('ffmpeg is needed to read the WebP faces');
    return;
  }
  assert.strictEqual(probe.length, 200 * 330 * 3);

  for (const name of BASTOS) {
    const raw = decodeRgb(path.join(DECK, name));
    assert.ok(raw && raw.length === 200 * 330 * 3, name);
    let brightBlue = 0;
    let tipGreen = 0;
    for (let i = 0; i < raw.length; i += 3) {
      const r = raw[i], g = raw[i + 1], b = raw[i + 2];
      const { h, s, v } = hsv(r, g, b);
      if (v >= 0.35 && s >= 0.35 && h >= 190 && h <= 250) brightBlue += 1;
      if (v >= 0.28 && s >= 0.35 && h >= 120 && h <= 165 && g > b + 20) tipGreen += 1;
    }
    assert.ok(brightBlue <= 8, `${name} still has ${brightBlue} bright blue pixels`);
    assert.ok(tipGreen > 80, `${name} is missing green suit pixels (${tipGreen})`);
  }

  // 1 de Bastos: the top diamond tip sits near the upper centre of the card.
  const raw = decodeRgb(path.join(DECK, '01-bastos.webp'));
  const i = (50 * 200 + 106) * 3;
  const r = raw[i], g = raw[i + 1], b = raw[i + 2];
  assert.ok(g > b + 20, `1 de Bastos tip is not green: rgb(${r},${g},${b})`);
  assert.ok(g > r + 20, `1 de Bastos tip is not green: rgb(${r},${g},${b})`);
});
