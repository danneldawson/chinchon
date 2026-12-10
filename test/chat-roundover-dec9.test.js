// Dec 9, 2026 (Dannel via Game Art Director): the lobby chat Send button gets
// its full 44px touch area on phones, and "Round over" shows only once.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');

test('phone lobby chat is tall enough and does not clip the Send hit area', () => {
  assert.match(css, /@media \(max-width: 640px\) and \(orientation: portrait\) \{\s*#lobby-chat \{ min-height: 118px; overflow: visible; \}/);
});

test('the turn marker hides during the round-over pause; the sheet title says it', () => {
  const i = app.indexOf('if (v.roundEnd && !lo) {');
  assert.ok(i > 0);
  const block = app.slice(i, i + 120);
  assert.match(block, /el\.classList\.add\('hidden'\);\s*return;/);
  assert.doesNotMatch(block, /roundOverTitle/);
  assert.match(app, /\$\('re-title'\)\.textContent = t\('roundOverTitle'\)/);
});
