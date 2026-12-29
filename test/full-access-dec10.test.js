'use strict';
// Dec 10, 2026 (Dannel): his own account always has every deck and back open,
// because he tests the game. Checked on the server by the claimed name.
const test = require('node:test');
const assert = require('node:assert');
const { _internals } = require('../server');
const { accounts, unlockedDecksFor } = _internals;

function add(id, name) {
  accounts._data().accounts[id] = { id, name, email: id + '@x.co', xp: 0, createdAt: 0, awarded: [] };
  return id;
}

test('the Dannel account has every deck and is flagged fullAccess; others are not', () => {
  const me = add('fa-dannel', 'Dannel');
  const other = add('fa-other', 'Dannel3');
  const high = add('fa-high', 'Veterana');
  accounts._data().accounts[high].xp = 50000;
  try {
    assert.strictEqual(accounts.hasFullAccess(me), true);
    assert.strictEqual(accounts.publicAccount(accounts.get(me)).fullAccess, true);
    assert.deepStrictEqual(unlockedDecksFor({ accountId: me }), ['classic', 'stained-glass', 'birra', 'hispania', 'americana']);
    assert.strictEqual(accounts.hasFullAccess(other), false);
    assert.strictEqual(accounts.publicAccount(accounts.get(other)).fullAccess, false);
    assert.deepStrictEqual(unlockedDecksFor({ accountId: other }), ['classic', 'stained-glass']);
    assert.deepStrictEqual(unlockedDecksFor({ accountId: high }), ['classic', 'stained-glass'], 'a high level opens nothing');
    assert.strictEqual(accounts.hasFullAccess('nobody'), false);
    const tester = add('fa-lorena', 'Lorena');
    assert.strictEqual(accounts.hasFullAccess(tester), true, 'Lorena tests the game too');
    assert.deepStrictEqual(unlockedDecksFor({ accountId: tester }), ['classic', 'stained-glass', 'birra', 'hispania', 'americana']);
  } finally {
    for (const id of [me, other, high, 'fa-lorena']) delete accounts._data().accounts[id];
  }
});
