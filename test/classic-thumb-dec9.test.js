'use strict';
// Dec 9, 2026 (Dannel): the Classic deck tile shows the updated classic 1 de
// Oros (the brand-mark wild), not the old rank-and-coin picture.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('Classic tile no longer draws the old rank and coin', () => {
  assert.ok(!/dt-rank|dt-coin/.test(html), 'old thumb markup is gone');
  // Dec 11, 2026: the pickers became the shop, which draws the Classic tile itself.
  assert.strictEqual((html.match(/deck-thumb-classic/g) || []).length, 0, 'no picker tiles in the page');
  assert.match(app, /'deck-thumb deck-thumb-classic shop-thumb( deck-preview-btn)?'/, 'the shop shows the Classic tile (a preview button since R55)');
});

test('Classic tile is filled with the brand-mark wild', () => {
  assert.match(app, /function fillClassicThumbs\(\)[\s\S]*?MARCA_SMALL/);
  assert.match(app, /fillClassicThumbs\(\);\s*$/);
});
