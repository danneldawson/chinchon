'use strict';
// Dec 9, 2026 (Dannel): CHINCHON_TEST_LEVELS sets a level bonus on named
// accounts for testing, without touching their real XP.
// Dec 26, 2026: the bonus is additive, so earned XP still advances the bar.
const test = require('node:test');
const assert = require('node:assert');
const acc = require('../src/accounts');
const xp = require('../src/xp');

function signUp(s, email, name) {
  const r = s.requestCode(email, '1.1.1.1');
  const v = s.verifyCode(email, r.code, '1.1.1.1');
  return s.claimName(v.token, name, true, { dateOfBirth: '1990-01-15' }).account;
}

test('env parsing folds names and drops junk', () => {
  assert.deepStrictEqual(acc.testLevelsFromEnv({ CHINCHON_TEST_LEVELS: ' Dannel:20, x:abc, Ana:3,bad, Big:500' }), { dannel: 20, ana: 3 });
  assert.deepStrictEqual(acc.testLevelsFromEnv({}), {});
});

test('env parsing keeps account-id keys so a rename cannot drop the override', () => {
  const parsed = acc.testLevelsFromEnv({ CHINCHON_TEST_LEVELS: 'acc_qwGdennNIah0:20, Dannel:20' });
  assert.strictEqual(parsed.dannel, 20);
  assert.strictEqual(parsed.acc_qwGdennNIah0, 20);
});

test('a test level adds bonus XP on top of real XP, others unchanged', () => {
  const s = acc.createStore({ testLevels: { dannel: 20 } });
  const d = signUp(s, 'dannel@example.com', 'Dannel');
  const o = signUp(s, 'other@example.com', 'Otro');
  assert.strictEqual(s.levelOf(d.id), 20);
  assert.strictEqual(s.publicAccount(s.get(d.id)).level, 20);
  assert.strictEqual(s.publicAccount(s.get(d.id)).xp, 20 * xp.XP_PER_LEVEL);
  assert.strictEqual(s.get(d.id).xp, 0, 'stored XP is not changed');
  assert.strictEqual(s.levelOf(o.id), 0);
  // Earned XP adds on top of the bonus, so the bar and level keep moving.
  s.addXp(d.id, 250, 'g0');
  const afterWin = s.publicAccount(s.get(d.id));
  assert.strictEqual(s.get(d.id).xp, 250);
  assert.strictEqual(afterWin.xp, 20 * xp.XP_PER_LEVEL + 250);
  assert.strictEqual(afterWin.level, 20);
  assert.strictEqual(afterWin.intoLevel, 250);
  s.addXp(d.id, 25000, 'g1');
  assert.strictEqual(s.get(d.id).xp, 25250);
  assert.strictEqual(s.levelOf(d.id), 45);
  assert.strictEqual(s.publicAccount(s.get(d.id)).xp, 20 * xp.XP_PER_LEVEL + 25250);
});
