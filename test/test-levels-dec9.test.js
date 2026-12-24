'use strict';
// Dec 9, 2026 (Dannel): CHINCHON_TEST_LEVELS sets a level floor on named
// accounts for testing, without touching their real XP.
const test = require('node:test');
const assert = require('node:assert');
const acc = require('../src/accounts');

function signUp(s, email, name) {
  const r = s.requestCode(email, '1.1.1.1');
  const v = s.verifyCode(email, r.code, '1.1.1.1');
  return s.claimName(v.token, name, true, { dateOfBirth: '1990-01-15' }).account;
}

test('env parsing folds names and drops junk', () => {
  assert.deepStrictEqual(acc.testLevelsFromEnv({ CHINCHON_TEST_LEVELS: ' Dannel:20, x:abc, Ana:3,bad, Big:500' }), { dannel: 20, ana: 3 });
  assert.deepStrictEqual(acc.testLevelsFromEnv({}), {});
});

test('a test level lifts level and progress, real XP untouched, others unchanged', () => {
  const s = acc.createStore({ testLevels: { dannel: 20 } });
  const d = signUp(s, 'dannel@example.com', 'Dannel');
  const o = signUp(s, 'other@example.com', 'Otro');
  assert.strictEqual(s.levelOf(d.id), 20);
  assert.strictEqual(s.publicAccount(s.get(d.id)).level, 20);
  assert.strictEqual(s.get(d.id).xp, 0, 'stored XP is not changed');
  assert.strictEqual(s.levelOf(o.id), 0);
  // Real XP above the floor still counts.
  s.addXp(d.id, 25000, 'g1');
  assert.strictEqual(s.levelOf(d.id), 25);
});
