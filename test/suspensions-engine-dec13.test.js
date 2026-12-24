'use strict';
// Dec 13, 2026 (Dannel): suspend accounts for misconduct, bots/cheating or
// abusing other users. Engine layer: the store and the accounts it gates.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const acc = require('../src/accounts');
const susp = require('../src/suspensions');

const DAY = 24 * 60 * 60 * 1000;
function setup(extra = {}) {
  let t = Date.UTC(2026, 11, 13, 12, 0, 0);
  const now = () => t;
  const suspensions = susp.createSuspensionStore({ now, ...(extra.suspFile ? { file: extra.suspFile } : {}) });
  let n = 0;
  const accounts = acc.createStore({ now, randomCode: () => String(123456 + n++), suspensions, ...(extra.accFile ? { file: extra.accFile } : {}) });
  return { suspensions, accounts, tick: (ms) => { t += ms; }, now };
}
function signUp(accounts, email, name) {
  const r = accounts.requestCode(email);
  const v = accounts.verifyCode(email, r.code);
  const c = accounts.claimName(v.token, name, true, { dateOfBirth: '1990-01-15' });
  assert.ok(c.ok, JSON.stringify(c));
  return { token: v.token, id: c.account.id };
}

test('store: an entry holds reason, start, optional end and who set it; the key is the normalised email', () => {
  const { suspensions, now } = setup();
  const r = suspensions.suspend({ email: '  Bad.Player@Example.COM ', reason: 'harassing players', until: now() + 7 * DAY });
  assert.ok(r.ok);
  assert.strictEqual(r.email, 'bad.player@example.com');
  assert.deepStrictEqual(r.entry, { reason: 'harassing players', startedAt: now(), until: now() + 7 * DAY, by: 'admin' });
  // Any spelling of the same email finds it.
  assert.ok(suspensions.active('BAD.PLAYER@example.com'));
  const perm = suspensions.suspend({ email: 'bot@example.com', reason: 'running a bot' });
  assert.strictEqual(perm.entry.until, null, 'no until = permanent');
});

test('store: bad input is refused (email, reason, until in the past or not a date)', () => {
  const { suspensions, now } = setup();
  assert.strictEqual(suspensions.suspend({ email: 'nope', reason: 'x' }).error, 'bad-email');
  assert.strictEqual(suspensions.suspend({ email: 'a@b.co', reason: '   ' }).error, 'reason-required');
  assert.strictEqual(suspensions.suspend({ email: 'a@b.co' }).error, 'reason-required');
  assert.strictEqual(suspensions.suspend({ email: 'a@b.co', reason: 'x', until: 'tomorrow-ish' }).error, 'bad-until');
  assert.strictEqual(suspensions.suspend({ email: 'a@b.co', reason: 'x', until: now() - 1 }).error, 'until-in-the-past');
  assert.strictEqual(suspensions.list().length, 0, 'nothing was stored');
  assert.strictEqual(suspensions.suspend({ email: 'a@b.co', reason: 'x', until: '2026-12-20' }).ok, true, 'ISO dates work');
});

test('store: a temporary suspension expires on its own after until', () => {
  const { suspensions, tick, now } = setup();
  suspensions.suspend({ email: 't@x.co', reason: 'cheating', until: now() + 2 * DAY });
  assert.ok(suspensions.active('t@x.co'));
  tick(2 * DAY - 1);
  assert.ok(suspensions.active('t@x.co'), 'still suspended one ms before the end');
  tick(1);
  assert.strictEqual(suspensions.active('t@x.co'), null, 'over at until');
  assert.strictEqual(suspensions.list().length, 0);
  assert.strictEqual(suspensions.list({ includeEnded: true }).length, 1, 'kept for the record until swept');
  assert.strictEqual(suspensions.sweep(), 1);
});

test('store: a permanent suspension never expires; unsuspend lifts it', () => {
  const { suspensions, tick } = setup();
  suspensions.suspend({ email: 'p@x.co', reason: 'abuse' });
  tick(3650 * DAY);
  assert.ok(suspensions.active('p@x.co'));
  assert.deepStrictEqual(suspensions.unsuspend(' P@X.co '), { ok: true, removed: true, email: 'p@x.co' });
  assert.strictEqual(suspensions.active('p@x.co'), null);
  assert.strictEqual(suspensions.unsuspend('p@x.co').removed, false, 'lifting twice is harmless');
});

test('store: survives a restart (file), and a corrupt file is kept, not overwritten', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'susp-'));
  const file = path.join(dir, 'suspensions.json');
  const a = setup({ suspFile: file });
  a.suspensions.suspend({ email: 'r@x.co', reason: 'harassment' });
  const b = setup({ suspFile: file });
  assert.strictEqual(b.suspensions.load(), true);
  assert.ok(b.suspensions.active('r@x.co'));
  fs.writeFileSync(file, '{ not json');
  const c = setup({ suspFile: file });
  const origError = console.error; console.error = () => {};
  try {
    assert.strictEqual(c.suspensions.load(), false);
    assert.strictEqual(c.suspensions.suspend({ email: 'z@x.co', reason: 'x' }).error, 'save-failed');
  } finally { console.error = origError; }
  assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ not json', 'corrupt file left untouched');
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('.corrupt-')), 'a copy was kept aside');
});

test('store: file sits beside accounts.json', () => {
  assert.strictEqual(susp.suspensionsFileFromEnv({ CHINCHON_ACCOUNTS_FILE: '/data/accounts.json' }), path.join('/data', 'suspensions.json'));
  assert.strictEqual(susp.suspensionsFileFromEnv({ CHINCHON_STATE_FILE: '/data/rooms.json' }), path.join('/data', 'suspensions.json'));
  assert.strictEqual(susp.suspensionsFileFromEnv({ CHINCHON_SUSPENSIONS_FILE: '/x/s.json', CHINCHON_ACCOUNTS_FILE: '/data/accounts.json' }), '/x/s.json');
  assert.strictEqual(susp.suspensionsFileFromEnv({}), null);
});

test('player message: EN and ES, with the date only when temporary; the reason is never in it', () => {
  const perm = susp.playerMessage({ reason: 'secret reason', until: null });
  assert.strictEqual(perm.en, 'This account has been suspended for breaking the community rules.');
  assert.strictEqual(perm.es, 'Esta cuenta ha sido suspendida por incumplir las normas de la comunidad.');
  assert.strictEqual(perm.until, null);
  const until = Date.UTC(2026, 11, 20, 8, 0, 0);
  const temp = susp.playerMessage({ reason: 'secret reason', until });
  assert.strictEqual(temp.en, 'This account has been suspended for breaking the community rules until 20 December 2026.');
  assert.strictEqual(temp.es, 'Esta cuenta ha sido suspendida por incumplir las normas de la comunidad hasta el 20 de diciembre de 2026.');
  assert.ok(!JSON.stringify(temp).includes('secret'));
  // Spanish text has no accents (ene or n tilde would be fine; none are needed here).
  for (let m = 0; m < 12; m++) assert.ok(!/[\u00e1\u00e9\u00ed\u00f3\u00fa]/.test(susp.playerMessage({ until: Date.UTC(2027, m, 1) }).es));
});

test('accounts: a suspended email cannot ask for a code or verify one', () => {
  const { accounts, suspensions, tick } = setup();
  signUp(accounts, 'a@x.co', 'Alicia');
  tick(31 * 1000);
  const r = accounts.requestCode('a@x.co'); // a code issued before the suspension
  suspensions.suspend({ email: 'A@x.co', reason: 'abuse' });
  const again = accounts.requestCode('a@x.co');
  assert.strictEqual(again.error, 'suspended');
  assert.ok(!again.code, 'no code is made for a suspended email');
  assert.strictEqual(accounts.verifyCode('a@x.co', r.code).error, 'suspended', 'an old code is no use');
});

test('accounts: suspending ends sessions at once, and the account comes back after unsuspend', () => {
  const { accounts, suspensions, tick } = setup();
  const u = signUp(accounts, 'b@x.co', 'Beto');
  assert.ok(accounts.accountForToken(u.token));
  suspensions.suspend({ email: 'b@x.co', reason: 'bot' });
  assert.strictEqual(accounts.accountForToken(u.token), null, 'live session no longer counts, even before endSessionsFor');
  assert.strictEqual(accounts.sessionOf(u.token), null);
  suspensions.unsuspend('b@x.co');
  assert.strictEqual(accounts.accountForToken(u.token), null, 'the old session stays dead; they sign in again');
  tick(31 * 1000);
  const r = accounts.requestCode('b@x.co');
  const v = accounts.verifyCode('b@x.co', r.code);
  assert.ok(v.ok && v.account.name === 'Beto', 'same account, same name');
});

test('accounts: endSessionsFor removes every session of that account only', () => {
  const { accounts, tick } = setup();
  const a = signUp(accounts, 'c@x.co', 'Carla');
  const b = signUp(accounts, 'd@x.co', 'Dario');
  tick(31 * 1000);
  const r = accounts.requestCode('c@x.co'); // a second device for Carla
  accounts.verifyCode('c@x.co', r.code);
  assert.strictEqual(accounts.endSessionsFor(a.id), 2);
  assert.strictEqual(accounts.accountForToken(a.token), null);
  assert.ok(accounts.accountForToken(b.token), 'others are untouched');
});

test('accounts: the name stays locked to the suspended email (nobody can take it)', () => {
  const { accounts, suspensions } = setup();
  signUp(accounts, 'e@x.co', 'Esteban');
  suspensions.suspend({ email: 'e@x.co', reason: 'abuse' });
  assert.deepStrictEqual(accounts.nameAvailable('esteban'), { ok: false, error: 'name-taken' });
  assert.ok(accounts.isRegisteredName('ESTEBAN'));
  assert.ok(accounts.accountByEmail('E@x.co'), 'the account is kept (XP, coins, owned items hang off it)');
  suspensions.sweep();
  assert.deepStrictEqual(accounts.nameAvailable('Esteban'), { ok: false, error: 'name-taken' }, 'still locked');
});

test('accounts: suspension ends on its own and sign-in works again', () => {
  const { accounts, suspensions, tick, now } = setup();
  signUp(accounts, 'f@x.co', 'Fabio');
  suspensions.suspend({ email: 'f@x.co', reason: 'abuse', until: now() + DAY });
  assert.strictEqual(accounts.requestCode('f@x.co').error, 'suspended');
  tick(DAY + 31 * 1000);
  const r = accounts.requestCode('f@x.co');
  assert.ok(r.ok, 'a code is sent again once it has ended');
  assert.ok(accounts.verifyCode('f@x.co', r.code).ok);
});

test('accounts: suspending an email that has no account yet blocks sign-up', () => {
  const { accounts, suspensions } = setup();
  suspensions.suspend({ email: 'new@x.co', reason: 'ban evasion' });
  assert.strictEqual(accounts.requestCode('new@x.co').error, 'suspended');
});

test('backups: the suspensions file is copied with accounts.json', () => {
  const { runBackup } = require('../src/backups');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'susp-bk-'));
  const f = path.join(dir, 'suspensions.json');
  fs.writeFileSync(f, '{"version":1,"suspensions":{}}');
  const r = runBackup({ dir: path.join(dir, 'backups'), coins: null, accountsFile: null, extraFiles: [f], now: Date.UTC(2026, 11, 13) });
  assert.deepStrictEqual(r.files, ['suspensions.json']);
});
