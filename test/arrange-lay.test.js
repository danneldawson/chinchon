'use strict';

// Dec 9, 2026 (Dannel): when closing, cards no longer group by themselves at
// three. The player raises as many as the group needs (3, 4, or all 7), presses
// Lay once, and whatever is left that makes a group is laid for them.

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
const c = (rank, suit, d = 0) => ({ rank, suit, deckId: d, id: `${rank}-${suit}-${d}` });
function setup(hand, pendingDiscard = null) {
  const ctx = { state: { closeMode: { groups: [], sel: new Set(), msg: '', arrange: true, pendingDiscard }, view: { yourHand: hand } }, render() {}, clearArrangeError() {}, confirmArrange() { ctx.confirmed = (ctx.confirmed || 0) + 1; }, t: (k) => k, window: {} };
  vm.createContext(ctx);
  vm.runInContext(['legalMeld', 'arrangeTap', 'makeMeld', 'looseCards', 'arrangeComplete', 'autoLayRest', 'closeCardValue'].map(body).join('\n'), ctx);
  ctx.confirmArrange = () => { ctx.confirmed = (ctx.confirmed || 0) + 1; };
  return ctx;
}
const groups = (ctx) => JSON.parse(JSON.stringify(ctx.state.closeMode.groups));

test('four 4s (two decks) then Lay: the 6-7-10 run lays itself (-10)', () => {
  const hand = [c(4, 'Oros'), c(4, 'Espadas'), c(4, 'Oros', 1), c(4, 'Espadas', 1), c(6, 'Espadas'), c(7, 'Espadas'), c(10, 'Espadas'), c(7, 'Copas', 1)];
  const ctx = setup(hand, '7-Copas-1');
  hand.slice(0, 3).forEach((x) => ctx.arrangeTap(x.id));
  assert.deepStrictEqual(groups(ctx), [], 'three raised cards do not group by themselves');
  ctx.arrangeTap(hand[3].id);
  ctx.makeMeld();
  assert.deepStrictEqual(groups(ctx), [hand.slice(0, 4).map((x) => x.id), hand.slice(4, 7).map((x) => x.id)]);
  assert.strictEqual(ctx.confirmed, 1, 'every card placed: Lay closes the round, no Confirm');
});

test('a chinchon is seven raised cards and one Lay', () => {
  const hand = [1, 2, 3, 4, 5, 6, 7].map((r) => c(r, 'Copas')).concat([c(12, 'Bastos')]);
  const ctx = setup(hand, '12-Bastos-0');
  hand.slice(0, 7).forEach((x) => ctx.arrangeTap(x.id));
  ctx.makeMeld();
  assert.deepStrictEqual(groups(ctx), [hand.slice(0, 7).map((x) => x.id)]);
  assert.strictEqual(ctx.confirmed, 1);
});

test('3+3+1: the rest lays itself and the loose card stays out', () => {
  const hand = [c(5, 'Copas'), c(5, 'Oros'), c(5, 'Bastos'), c(10, 'Espadas'), c(11, 'Espadas'), c(12, 'Espadas'), c(2, 'Bastos'), c(12, 'Copas')];
  const ctx = setup(hand, '12-Copas-0');
  hand.slice(0, 3).forEach((x) => ctx.arrangeTap(x.id));
  ctx.makeMeld();
  assert.deepStrictEqual(groups(ctx), [hand.slice(0, 3).map((x) => x.id), hand.slice(3, 6).map((x) => x.id)]);
  assert.strictEqual(ctx.confirmed, undefined, 'a loose card: Lay does not close, Confirm shows instead');
  assert.strictEqual(ctx.arrangeComplete(ctx.state.closeMode, hand), true, 'the close is ready for Confirm');
});

test('Lay does not close while too much is still loose', () => {
  const hand = [c(5, 'Copas'), c(5, 'Oros'), c(5, 'Bastos'), c(10, 'Espadas'), c(2, 'Copas'), c(12, 'Bastos'), c(6, 'Oros'), c(12, 'Copas')];
  const ctx = setup(hand, '12-Copas-0');
  hand.slice(0, 3).forEach((x) => ctx.arrangeTap(x.id));
  ctx.makeMeld();
  assert.deepStrictEqual(groups(ctx), [hand.slice(0, 3).map((x) => x.id)]);
  assert.strictEqual(ctx.confirmed, undefined);
});

test('the arrange screen shows Confirm only as a fallback when all is placed', () => {
  assert.match(APP, /if \(!cm\.pickingThrow && !cm\.sel\.size && arrangeComplete\(cm, v\.yourHand\)\) btn\('btn-close-confirm'/);
});

test('Lay refuses cards that are not a group and keeps them raised', () => {
  const hand = [c(5, 'Copas'), c(6, 'Oros'), c(7, 'Bastos'), c(1, 'Copas')];
  const ctx = setup(hand);
  hand.slice(0, 3).forEach((x) => ctx.arrangeTap(x.id));
  ctx.makeMeld();
  assert.deepStrictEqual(groups(ctx), []);
  assert.strictEqual(ctx.state.closeMode.msg, 'notMeld');
  assert.strictEqual(ctx.state.closeMode.sel.size, 3);
});

test('tapping a laid card lifts it back out', () => {
  const hand = [c(4, 'Oros'), c(4, 'Espadas'), c(4, 'Copas'), c(4, 'Bastos')];
  const ctx = setup(hand);
  hand.forEach((x) => ctx.arrangeTap(x.id));
  ctx.makeMeld();
  ctx.arrangeTap('4-Bastos-0');
  assert.deepStrictEqual(groups(ctx), [['4-Oros-0', '4-Espadas-0', '4-Copas-0']]);
});
