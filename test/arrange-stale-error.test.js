'use strict';

// Nov 27, 2026 (Dannel, live game in room ABLE): the closer pressed Confirmar
// with one run laid, got "too many leftover cards", then laid the second run,
// and the old refusal stayed on screen as if the close were stuck. Any arrange
// edit must clear that refusal.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

function body(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  const next = APP.indexOf('\nfunction ', start + 1);
  return APP.slice(start, next);
}

test('clearArrangeError empties the status line', () => {
  assert.match(body('clearArrangeError'), /\$\('status'\)[\s\S]*textContent = ''/);
});

test('every arrange edit clears an old refusal', () => {
  const tap = body('arrangeTap');
  assert.strictEqual((tap.match(/clearArrangeError\(\)/g) || []).length, 2, 'lifting a card and selecting');
  assert.match(body('makeMeld'), /clearArrangeError\(\)/);
});

// Nov 27, 2026 (Dannel, same game): four 11s could not be laid as one set.
// Dec 9, 2026: nothing groups by itself any more; the four are raised and laid
// with one press of Lay (see test/arrange-lay.test.js).
test('four 11s are laid as one set with Lay', () => {
  const vm = require('node:vm');
  const hand = [
    { id: 'a', rank: 11, suit: 'Oros' }, { id: 'b', rank: 11, suit: 'Copas' },
    { id: 'c', rank: 11, suit: 'Espadas' }, { id: 'd', rank: 11, suit: 'Bastos' },
    { id: 'e', rank: 4, suit: 'Copas' },
  ];
  const ctx = { state: { closeMode: { groups: [], sel: new Set(), msg: '' }, view: { yourHand: hand } }, render() {}, clearArrangeError() {}, confirmArrange() { ctx.confirmed = (ctx.confirmed || 0) + 1; }, t: (k) => k, window: {} };
  vm.createContext(ctx);
  vm.runInContext(['legalMeld', 'arrangeTap', 'makeMeld', 'looseCards', 'arrangeComplete', 'autoLayRest', 'closeCardValue'].map(body).join('\n'), ctx);
  ctx.confirmArrange = () => { ctx.confirmed = (ctx.confirmed || 0) + 1; };
  ['a', 'b', 'c', 'd'].forEach((id) => ctx.arrangeTap(id));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.state.closeMode.groups)), [], 'nothing groups by itself');
  ctx.makeMeld();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.state.closeMode.groups)), [['a', 'b', 'c', 'd']]);
});
