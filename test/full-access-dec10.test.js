'use strict';
// Dec 10, 2026 (Dannel): his own account always has every deck and back open,
// because he tests the game. Dec 29, 2026: matched by account id, not name.
const test = require('node:test');
const assert = require('node:assert');
const { _internals } = require('../server');
const { accounts, unlockedDecksFor } = _internals;
const { ADMIN_ACCOUNT_ID } = require('../src/accounts');

function add(id, name) {
  accounts._data().accounts[id] = { id, name, email: id + '@x.co', xp: 0, createdAt: 0, awarded: [] };
  return id;
}

test('the Dannel account has every deck and is flagged fullAccess; others are not', () => {
  const me = add(ADMIN_ACCOUNT_ID, 'Dan');
  const other = add('fa-other', 'Dannel');
  const high = add('fa-high', 'Veterana');
  accounts._data().accounts[high].xp = 50000;
  try {
    assert.strictEqual(accounts.hasFullAccess(me), true);
    assert.strictEqual(accounts.publicAccount(accounts.get(me)).fullAccess, true);
    assert.deepStrictEqual(unlockedDecksFor({ accountId: me }), ['stained-glass', 'classic', 'hispania', 'americana']);
    assert.strictEqual(accounts.hasFullAccess(other), false);
    assert.strictEqual(accounts.publicAccount(accounts.get(other)).fullAccess, false);
    assert.deepStrictEqual(unlockedDecksFor({ accountId: other }), ['stained-glass', 'classic']);
    assert.deepStrictEqual(unlockedDecksFor({ accountId: high }), ['stained-glass', 'classic'], 'a high level opens nothing');
    assert.strictEqual(accounts.hasFullAccess('nobody'), false);
    const tester = add('fa-lorena', 'Lorena');
    assert.strictEqual(accounts.hasFullAccess(tester), true, 'Lorena tests the game too');
    assert.deepStrictEqual(unlockedDecksFor({ accountId: tester }), ['stained-glass', 'classic', 'hispania', 'americana']);
  } finally {
    for (const id of [me, other, high, 'fa-lorena']) delete accounts._data().accounts[id];
  }
});
