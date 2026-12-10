'use strict';

// Dec 9, 2026 (Dannel, solo with bots): closing with one leftover card, the
// Confirm button came back while the close was still going through, and a
// second press did nothing. Confirm must stay hidden until the server answers.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
function body(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  const next = APP.indexOf('\nfunction ', start + 1);
  return APP.slice(start - (APP.slice(start - 6, start) === 'async ' ? 6 : 0), next);
}

test('Confirm stays hidden while a close with a leftover is going through', async () => {
  const c = (id, rank, suit) => ({ id, rank, suit });
  const seven = [c('a', 5, 'Copas'), c('b', 6, 'Copas'), c('d', 7, 'Copas'), c('e', 11, 'Oros'), c('f', 11, 'Espadas'), c('g', 11, 'Bastos'), c('h', 2, 'Bastos')];
  const throwCard = c('x', 12, 'Espadas');
  const groups = [['a', 'b', 'd'], ['e', 'f', 'g']];
  let release; const slow = new Promise((r) => { release = r; });
  const calls = [];
  const ctx = {
    state: { view: { phase: 'discard', yourHand: [...seven, throwCard] }, closeMode: { arrange: true, groups, sel: new Set(), pendingDiscard: 'x' } },
    t: (k) => k, render() {}, window: {},
    async doDiscard() {
      calls.push('discard');
      // The poll after the discard rebuilds closeMode from scratch (new hand key).
      ctx.state.view = { phase: 'arrange', yourHand: seven };
      ctx.state.closeMode = { arrange: true, groups: ctx.state.pendingCloseMelds.map((g) => [...g]), sel: new Set() };
    },
    async apiPost(p) { calls.push(p); await slow; ctx.state.view = { phase: 'layoff', yourHand: seven }; },
  };
  vm.createContext(ctx);
  vm.runInContext(['looseCards', 'arrangeComplete', 'closeCardValue', 'confirmArrange', 'confirmArrangeInner'].map(body).join('\n'), ctx);
  assert.strictEqual(ctx.arrangeComplete(ctx.state.closeMode, ctx.state.view.yourHand), true, 'Confirm shows before the press');
  const first = ctx.confirmArrange();
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(calls, ['discard', '/api/close-confirm']);
  assert.strictEqual(ctx.arrangeComplete(ctx.state.closeMode, seven), false, 'no Confirm while the close is in flight');
  await ctx.confirmArrange();
  assert.deepStrictEqual(calls, ['discard', '/api/close-confirm'], 'a second press sends nothing');
  release(); await first;
  assert.strictEqual(ctx.state.closeCommitting, false);
});

test('a Closing note shows in place of Confirm while committing', () => {
  assert.match(APP, /if \(state\.closeCommitting\) \{[\s\S]{0,200}close-wait[\s\S]{0,200}t\('closingBadge'\)/);
});
