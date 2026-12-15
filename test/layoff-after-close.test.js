'use strict';

// Dec 15, 2026 (Dannel, room TOMO): when a bot closes, the lay-off board must
// not replace your hand until the bot's close has replayed on the table.

const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const def = APP.match(/window\.__layoffShown\s*=\s*([^;]+);/);
const shown = new Function(`return (${def[1]});`)();
const lo = { layoff: { phase: 'layoff' } };
const none = { layoff: null };

test('lay-off board waits for the replayed close', () => {
  assert.strictEqual(shown(lo, none, true), false, 'bot close still replaying');
  assert.strictEqual(shown(lo, lo, true), true, 'close has landed in the replay');
  assert.strictEqual(shown(lo, lo, false), true, 'no replay running');
  assert.strictEqual(shown(none, none, false), false, 'no lay-off at all');
  assert.strictEqual(shown({ layoff: { done: true } }, none, false), true);
});

test('render uses the helper', () => {
  assert.match(APP, /const inLayoff = window\.__layoffShown\(live, v, replaying\);/);
});
