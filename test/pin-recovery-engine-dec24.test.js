'use strict';
// Dec 24, 2026: optional 4-digit recovery PIN. Engine tests with an injected clock.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const acc = require('../src/accounts');

function store(extra = {}) {
  let t = 1_000_000;
  let n = 0;
  const s = acc.createStore({
    now: () => t,
    randomCode: () => String(200000 + n++).padStart(6, '0'),
    ...extra,
  });
  return { s, tick: (ms) => { t += ms; }, now: () => t };
}

function signup(s, email, name) {
  const r = s.requestCode(email, `ip-${email}`);
  const v = s.verifyCode(email, r.code, `ip-${email}`);
  const c = s.claimName(v.token, name, true, { dateOfBirth: '1950-01-15' });
  assert.ok(c.ok, JSON.stringify(c));
  return { token: v.token, account: s.accountForToken(v.token), id: c.account.id };
}

test('PIN format: only 4 digits are accepted', () => {
  assert.strictEqual(acc.normPin('1234'), '1234');
  assert.strictEqual(acc.normPin('12'), null);
  assert.strictEqual(acc.normPin('12345'), null);
  assert.strictEqual(acc.normPin('12a4'), null);
  assert.strictEqual(acc.normPin(''), null);
});

test('set, change and remove a PIN; the plain PIN is never stored', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-pin-'));
  const file = path.join(dir, 'accounts.json');
  const { s } = store({ file });
  const u = signup(s, 'pinset@example.com', 'Pinset');
  assert.strictEqual(s.pinIsSet(u.id), false);
  assert.strictEqual(s.setPin(u.id, '12', '12').error, 'pin-invalid');
  assert.strictEqual(s.setPin(u.id, '1234', '0000').error, 'pin-mismatch');
  assert.deepStrictEqual(s.setPin(u.id, '1234', '1234'), { ok: true, pinSet: true });
  const stored = s.get(u.id);
  assert.ok(stored.pinSalt && stored.pinHash);
  assert.notStrictEqual(stored.pinHash, '1234');
  const disk = fs.readFileSync(file, 'utf8');
  assert.equal(disk.includes('1234'), false, 'plain PIN is not written to disk');
  assert.equal(disk.includes(stored.pinHash), true);
  assert.equal(JSON.stringify(s.publicAccount(stored)).includes(stored.pinHash), false);
  assert.equal(JSON.stringify(s.publicAccount(stored)).includes('pinHash'), false);

  assert.strictEqual(s.setPin(u.id, '5678', '5678').error, 'invalid-credentials', 'change needs the current PIN');
  assert.deepStrictEqual(s.setPin(u.id, '5678', '5678', '1234'), { ok: true, pinSet: true });
  const after = fs.readFileSync(file, 'utf8');
  assert.equal(after.includes('5678'), false);
  assert.equal(after.includes('1234'), false);

  assert.strictEqual(s.removePin(u.id, '1234').error, 'invalid-credentials');
  assert.deepStrictEqual(s.removePin(u.id, '5678'), { ok: true, pinSet: false });
  assert.strictEqual(s.pinIsSet(u.id), false);
  assert.strictEqual(s.get(u.id).pinHash, undefined);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('PIN sign-in: valid PIN works; wrong PIN, missing account and no PIN share a generic error', () => {
  const { s } = store();
  const u = signup(s, 'quick@example.com', 'Quick');
  s.setPin(u.id, '2468', '2468');
  const ok = s.signInWithPin('Quick@Example.com', '2468', '9.9.9.9');
  assert.ok(ok.ok && ok.token);
  assert.strictEqual(s.accountForToken(ok.token).id, u.id);
  assert.strictEqual(s.signInWithPin('quick@example.com', '0000', '9.9.9.9').error, 'invalid-credentials');
  assert.strictEqual(s.signInWithPin('nobody@example.com', '2468', '8.8.8.8').error, 'invalid-credentials');
  const other = signup(s, 'nopin@example.com', 'Nopin');
  assert.strictEqual(s.signInWithPin('nopin@example.com', '2468', '8.8.8.8').error, 'invalid-credentials');
  assert.ok(other.id);
});

test('lockout: 5 wrong tries start a 1-hour cooldown; 10 wrong tries hard-lock until email-code sign-in', () => {
  const { s, tick } = store();
  const u = signup(s, 'lock@example.com', 'Locker');
  s.setPin(u.id, '1357', '1357');
  for (let i = 0; i < 4; i++) {
    assert.strictEqual(s.signInWithPin('lock@example.com', '0000', `ip-${i}`).error, 'invalid-credentials');
  }
  const fifth = s.signInWithPin('lock@example.com', '0000', 'ip-5');
  assert.strictEqual(fifth.error, 'pin-cooldown');
  assert.ok(fifth.retryAfterMs > 0);
  assert.strictEqual(s.signInWithPin('lock@example.com', '1357', 'ip-ok').error, 'pin-cooldown', 'correct PIN waits out the cooldown');
  tick(60 * 60 * 1000);
  const afterWait = s.signInWithPin('lock@example.com', '1357', 'ip-ok2');
  assert.ok(afterWait.ok, 'cooldown expiry allows the correct PIN');

  // Fresh lock path through 10 failures.
  s.setPin(u.id, '1357', '1357', '1357');
  for (let i = 0; i < 4; i++) assert.strictEqual(s.signInWithPin('lock@example.com', '9999', `a${i}`).error, 'invalid-credentials');
  assert.strictEqual(s.signInWithPin('lock@example.com', '9999', 'a5').error, 'pin-cooldown');
  tick(60 * 60 * 1000);
  for (let i = 0; i < 4; i++) assert.strictEqual(s.signInWithPin('lock@example.com', '9999', `b${i}`).error, 'invalid-credentials');
  const tenth = s.signInWithPin('lock@example.com', '9999', 'b5');
  assert.strictEqual(tenth.error, 'pin-locked');
  assert.strictEqual(s.get(u.id).pinHardLocked, true);
  tick(2 * 60 * 60 * 1000);
  assert.strictEqual(s.signInWithPin('lock@example.com', '1357', 'later').error, 'pin-locked');

  tick(31 * 1000);
  const code = s.requestCode('lock@example.com', 'mail');
  const verified = s.verifyCode('lock@example.com', code.code, 'mail');
  assert.ok(verified.ok);
  assert.strictEqual(s.get(u.id).pinHardLocked, false);
  assert.strictEqual(s.get(u.id).pinFailedAttempts, 0);
  const unlocked = s.signInWithPin('lock@example.com', '1357', 'after-mail');
  assert.ok(unlocked.ok);
});

test('successful PIN sign-in or PIN change resets the failed-attempt counter', () => {
  const { s } = store();
  const u = signup(s, 'reset@example.com', 'Reset');
  s.setPin(u.id, '1111', '1111');
  s.signInWithPin('reset@example.com', '0000', 'r1');
  s.signInWithPin('reset@example.com', '0000', 'r2');
  assert.strictEqual(s.get(u.id).pinFailedAttempts, 2);
  assert.ok(s.signInWithPin('reset@example.com', '1111', 'r3').ok);
  assert.strictEqual(s.get(u.id).pinFailedAttempts, 0);
  s.signInWithPin('reset@example.com', '0000', 'r4');
  assert.strictEqual(s.setPin(u.id, '2222', '2222', '1111').ok, true);
  assert.strictEqual(s.get(u.id).pinFailedAttempts, 0);
});

test('admin reset clears PIN lockout without removing the PIN', () => {
  const { s } = store();
  const u = signup(s, 'adminpin@example.com', 'Adminpin');
  s.setPin(u.id, '1212', '1212');
  for (let i = 0; i < 5; i++) s.signInWithPin('adminpin@example.com', '0000', `z${i}`);
  assert.strictEqual(s.get(u.id).pinLockedUntil > 0, true);
  assert.deepStrictEqual(s.adminResetPinLockout('adminpin@example.com'), { ok: true, email: 'adminpin@example.com', pinSet: true });
  assert.ok(s.signInWithPin('adminpin@example.com', '1212', 'ok').ok);
});

test('lost-email recovery updates the same account in place and keeps XP, handle and promo records', () => {
  const { s, tick } = store();
  const u = signup(s, 'old@example.com', 'Keeper');
  s.addXp(u.id, 1500, 'g1');
  s.recordPromoRedemption(u.id, 'UP200');
  s.get(u.id).fullAccess = true;
  s.setPin(u.id, '4242', '4242');
  const before = { id: u.id, name: s.get(u.id).name, handle: s.get(u.id).handle, xp: s.get(u.id).xp };

  assert.strictEqual(s.startEmailRecovery('old@example.com', '4242', 'old@example.com', 'rec').error, 'same-email');
  signup(s, 'taken@example.com', 'Taken');
  tick(31 * 1000);
  assert.strictEqual(s.startEmailRecovery('old@example.com', '4242', 'taken@example.com', 'rec').error, 'email-exists');
  assert.strictEqual(s.startEmailRecovery('old@example.com', '0000', 'new@example.com', 'rec').error, 'invalid-credentials');
  assert.strictEqual(s.startEmailRecovery('missing@example.com', '4242', 'new@example.com', 'rec').error, 'invalid-credentials');

  const started = s.startEmailRecovery('old@example.com', '4242', 'new@example.com', 'rec');
  assert.ok(started.ok);
  assert.strictEqual(started.email, 'new@example.com');
  const recovered = s.verifyEmailRecovery('new@example.com', started.code, 'rec');
  assert.ok(recovered.ok);
  assert.strictEqual(recovered.accountId, before.id);
  const live = s.get(before.id);
  assert.strictEqual(live.email, 'new@example.com');
  assert.strictEqual(live.name, before.name);
  assert.strictEqual(live.handle, before.handle);
  assert.strictEqual(live.xp, before.xp);
  assert.strictEqual(live.fullAccess, true);
  assert.deepStrictEqual(s.promoCodesOf(before.id), ['UP200']);
  assert.strictEqual(s.accountByEmail('old@example.com'), null);
  assert.strictEqual(s.accountByEmail('new@example.com').id, before.id);
  assert.strictEqual(s.accountForToken(recovered.token).id, before.id);
  assert.strictEqual(Object.keys(s._data().accounts).length, 2, 'recovery never creates a second account');
});

test('recovery uses the same 5-try cooldown and 10-try hard lock as PIN sign-in', () => {
  const { s, tick } = store();
  const u = signup(s, 'rec-lock@example.com', 'Reclock');
  s.setPin(u.id, '7777', '7777');
  for (let i = 0; i < 4; i++) {
    assert.strictEqual(s.startEmailRecovery('rec-lock@example.com', '0000', `n${i}@example.com`, `p${i}`).error, 'invalid-credentials');
  }
  assert.strictEqual(s.startEmailRecovery('rec-lock@example.com', '0000', 'n5@example.com', 'p5').error, 'pin-cooldown');
  tick(60 * 60 * 1000);
  for (let i = 0; i < 4; i++) {
    assert.strictEqual(s.startEmailRecovery('rec-lock@example.com', '0000', `m${i}@example.com`, `q${i}`).error, 'invalid-credentials');
  }
  assert.strictEqual(s.startEmailRecovery('rec-lock@example.com', '0000', 'm5@example.com', 'q5').error, 'pin-locked');
});
