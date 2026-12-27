'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const gt = fs.readFileSync(path.join(__dirname, '..', 'public', 'guided-tutorial.js'), 'utf8');

test('app.js exposes window.renderCard and window.renderCardBack for the guided tutorial', () => {
  assert.match(app, /window\.renderCard\s*=\s*renderCardEl;/);
  assert.match(app, /window\.renderCardBack\s*=\s*function renderCardBack/);
  assert.match(gt, /typeof window\.renderCard === 'function'/);
});
