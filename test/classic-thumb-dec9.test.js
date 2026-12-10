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
  assert.strictEqual((html.match(/deck-thumb-classic/g) || []).length, 2, 'solo and room pickers');
});

test('Classic tile is filled with the brand-mark wild', () => {
  assert.match(app, /function fillClassicThumbs\(\)[\s\S]*?MARCA_SMALL/);
  assert.match(app, /fillClassicThumbs\(\);\s*$/);
});
