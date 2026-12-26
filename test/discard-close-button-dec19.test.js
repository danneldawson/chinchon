'use strict';

// Dec 19, 2026 (Dannel, phone): when Close is offered, the Discard button is
// redundant because a tap on the card already discards. Close stays, alone.
// Classic still gates Close on canClose. Minus 10 and Chinchon keep Close on
// every discard turn, including a false close.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

function body(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  return APP.slice(start, APP.indexOf('\nfunction ', start + 1));
}

test('Close is offered without a Discard button; a discard-phase tap throws the card', () => {
  assert.ok(!APP.includes("plain.id = 'btn-discard-plain'"), 'the Discard button is not built');
  assert.ok(!APP.includes("t('discardPlain')"), 'the Discard label is not rendered');
  assert.match(APP, /if \(pickClose\) \{\s*actionBar\.classList\.remove\('hidden'\);/);
  assert.match(APP, /actionBar\.appendChild\(closeThrowControl\(v\)\)/);
  assert.match(APP, /if \(pickingThrow\) \{ pickCloseThrow\(c\); return; \}/);
  assert.match(APP, /if \(discarding\) \{ doDiscard\(c, false\); return; \}/);
  assert.match(APP, /v\.gameMode === 'minus10' \|\| v\.gameMode === 'chinchon'/);
  assert.match(APP, /v\.gameMode === 'oneKillerRound'/);
});

test('Classic Close still refuses a throw that does not close; Minus 10 and Chinchon allow any throw', () => {
  const ctx = { t: (k) => k };
  vm.createContext(ctx);
  vm.runInContext(`${body('closeThrowAllowed')}\nthis.closeThrowAllowed = closeThrowAllowed;`, ctx);
  const card = { id: '12-Espadas-0' };
  const classicNo = { gameMode: 'classic', closeCards: [{ id: '12-Espadas-0', ok: false, reason: 'no' }] };
  const classicYes = { gameMode: 'classic', closeCards: [{ id: '12-Espadas-0', ok: true }] };
  const minus = { gameMode: 'minus10', closeCards: [{ id: '12-Espadas-0', ok: true }] };
  const chin = { gameMode: 'chinchon', closeCards: [{ id: '12-Espadas-0', ok: true }] };
  const killer = { gameMode: 'oneKillerRound', closeCards: [{ id: '12-Espadas-0', ok: true }] };
  assert.strictEqual(ctx.closeThrowAllowed(card, classicNo), false);
  assert.strictEqual(ctx.closeThrowAllowed(card, classicYes), true);
  assert.strictEqual(ctx.closeThrowAllowed(card, minus), true);
  assert.strictEqual(ctx.closeThrowAllowed(card, chin), true);
  assert.strictEqual(ctx.closeThrowAllowed(card, killer), true);
});

test('after Close, Confirm stays hidden until the throw is chosen', () => {
  assert.match(APP, /if \(!cm\.pickingThrow && !cm\.sel\.size && arrangeComplete\(cm, v\.yourHand\)\) btn\('btn-close-confirm'/);
  assert.match(APP, /if \(\(cm\.pendingDiscard \|\| cm\.pickingThrow\) && !cm\.committing && !state\.closeCommitting\) btn\('btn-close-cancel'/);
});
