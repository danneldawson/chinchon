'use strict';

// Dec 18, 2026 (Dannel): when closing or finishing lay-off (e.g. tapping
// "Count me"), cards already laid on the table must never flash back into #hand.

const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const m = APP.match(/window\.__tabledHandIds\s*=\s*([\s\S]*?\n\};)/);
assert.ok(m, 'window.__tabledHandIds helper exists');
const tabledHandIds = new Function(`return (${m[1].slice(0, -1)});`)();

test('tabledHandIds excludes cards already on the table during close, lay-off, and round-end replay', () => {
  const c1 = { id: '1-oros' }, c2 = { id: '2-oros' }, c3 = { id: '3-oros' };
  const c4 = { id: '7-copas' }, c5 = { id: '7-espadas' }, c6 = { id: '7-bastos' };
  const loose = { id: '4-copas' };

  // Normal play: nothing tabled
  assert.strictEqual(tabledHandIds({ layoff: null, finalTable: null }, { layoff: null }).size, 0);

  // Just confirmed close: live.layoff has the closer's melds while shadow.layoff is still null
  const afterClose = tabledHandIds(
    { layoff: { phase: 'layoff', table: [[c1, c2, c3], [c4, c5, c6]] } },
    { layoff: null }
  );
  assert.deepStrictEqual([...afterClose].sort(), ['1-oros', '2-oros', '3-oros', '7-bastos', '7-copas', '7-espadas']);
  assert.strictEqual(afterClose.has(loose.id), false);

  // Tapped Count me -> live.roundEnd + finalTable while bots' lay-off steps still replay
  const onRoundEnd = tabledHandIds(
    { layoff: null, roundEnd: true, finalTable: { table: [[c1, c2, c3]] } },
    { layoff: { phase: 'layoff', table: [[c4, c5, c6]] } }
  );
  assert.deepStrictEqual([...onRoundEnd].sort(), ['1-oros', '2-oros', '3-oros', '7-bastos', '7-copas', '7-espadas']);
});

test('render filters tabled cards from #hand and playWatch applies your own close without waiting', () => {
  assert.ok(APP.includes('for (const id of window.__tabledHandIds(live, v)) grouped.add(id);'));
  assert.ok(APP.includes("if (mine && step.type !== 'falseClose' && step.type !== 'lay' && step.type !== 'attach') {"));
});
