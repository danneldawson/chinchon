'use strict';
// Dec 24, 2026: PIN sign-in, Account PIN APIs, lost-email recovery, and the
// anti-double-claim check after the email on an account is changed in place.
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || 'whsec_FAKE_FOR_TESTS_ONLY';
delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createServer, _internals } = require('../server');
const { accounts, mailer, SESSION_COOKIE } = _internals;
const H = require('./coins-helpers');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');

function lastMail(email, kind) {
  return [...mailer.outbox].reverse().find((m) => m.to === email && (!kind || m.kind === kind));
}

async function signUp(base, email, name) {
  return H.signUp(base, mailer, email, name);
}

test('Account and sign-in screens offer the optional PIN and lost-email recovery in EN and ES', () => {
  for (const id of ['account-pin-row', 'account-detail-pin', 'btn-account-pin-set', 'btn-account-pin-change', 'btn-account-pin-remove',
    'account-pin-input', 'account-pin-confirm', 'btn-auth-pin', 'btn-auth-lost-email', 'auth-pin', 'auth-recover', 'auth-recover-code']) {
    assert.match(HTML, new RegExp('id="' + id + '"'), id);
  }
  assert.match(HTML, /id="account-pin-input"[^>]*inputmode="numeric"[^>]*maxlength="4"/);
  assert.match(HTML, /id="auth-pin-input"[^>]*inputmode="numeric"[^>]*maxlength="4"/);
  assert.match(HTML, /data-i18n="sendEmailCode">Send email code</);
  assert.match(HTML, /data-i18n="signInWithPin">Sign in with PIN</);
  assert.match(HTML, /data-i18n="lostEmailAccess">Lost access to your email\?</);
  assert.match(HTML, /data-i18n="recoveryPin">Recovery PIN</);
  assert.match(APP, /recoveryPin: 'Recovery PIN'/);
  assert.match(APP, /recoveryPin: 'PIN de recuperación'/);
  assert.match(APP, /pinNotSet: 'Not set'/);
  assert.match(APP, /pinNotSet: 'No configurado'/);
  assert.match(APP, /setPin: 'Set PIN'/);
  assert.match(APP, /setPin: 'Crear PIN'/);
  assert.match(APP, /pinIsSet: 'Set'/);
  assert.match(APP, /pinIsSet: 'Configurado'/);
  assert.match(APP, /changePin: 'Change'/);
  assert.match(APP, /changePin: 'Cambiar'/);
  assert.match(APP, /removePin: 'Remove'/);
  assert.match(APP, /removePin: 'Quitar'/);
  assert.match(APP, /sendEmailCode: 'Send email code'/);
  assert.match(APP, /sendEmailCode: 'Enviar código por correo'/);
  assert.match(APP, /signInWithPin: 'Sign in with PIN'/);
  assert.match(APP, /signInWithPin: 'Entrar con PIN'/);
  assert.match(APP, /lostEmailAccess: 'Lost access to your email\?'/);
  assert.match(APP, /lostEmailAccess: '¿Perdiste acceso a tu correo\?'/);
  assert.match(APP, /\/api\/auth\/pin-signin/);
  assert.match(APP, /\/api\/auth\/recover/);
});

test('HTTP: set PIN, sign in with PIN, reject a wrong PIN, and never persist the plain PIN', () => H.withServer(createServer, async (base) => {
  const u = await signUp(base, 'http-pin@example.com', 'Httppin');
  const me0 = await H.api(base, 'GET', '/api/auth/me', null, u.cookie);
  assert.strictEqual(me0.json.account.pinSet, false);
  assert.strictEqual(me0.json.account.pinHash, undefined);

  assert.strictEqual((await H.api(base, 'POST', '/api/auth/pin', { pin: '1234', confirm: '1234' })).status, 401);
  assert.strictEqual((await H.api(base, 'POST', '/api/auth/pin', { pin: '12', confirm: '12' }, u.cookie)).json.error, 'pin-invalid');
  const set = await H.api(base, 'POST', '/api/auth/pin', { pin: '1234', confirm: '1234' }, u.cookie);
  assert.strictEqual(set.status, 200, JSON.stringify(set.json));
  assert.strictEqual(set.json.pinSet, true);
  const stored = accounts.get(u.id);
  assert.ok(stored.pinHash && stored.pinSalt);
  assert.equal(JSON.stringify(stored).includes('"1234"'), false);
  const me1 = await H.api(base, 'GET', '/api/auth/me', null, u.cookie);
  assert.strictEqual(me1.json.account.pinSet, true);
  assert.equal(JSON.stringify(me1.json).includes(stored.pinHash), false);

  const bad = await H.api(base, 'POST', '/api/auth/pin-signin', { email: 'http-pin@example.com', pin: '0000' });
  assert.strictEqual(bad.status, 400);
  assert.strictEqual(bad.json.error, 'invalid-credentials');
  const missing = await H.api(base, 'POST', '/api/auth/pin-signin', { email: 'missing-pin@example.com', pin: '1234' });
  assert.strictEqual(missing.json.error, 'invalid-credentials');
  assert.deepStrictEqual(Object.keys(missing.json).sort(), Object.keys(bad.json).sort());

  const ok = await H.api(base, 'POST', '/api/auth/pin-signin', { email: 'http-pin@example.com', pin: '1234' });
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.json));
  assert.match(ok.setCookie[0], new RegExp(`^${SESSION_COOKIE}=`));
  const cookie = ok.setCookie[0].split(';')[0];
  const me2 = await H.api(base, 'GET', '/api/auth/me', null, cookie);
  assert.strictEqual(me2.json.account.id, u.id);

  const changed = await H.api(base, 'POST', '/api/auth/pin', { pin: '9876', confirm: '9876', currentPin: '1234' }, cookie);
  assert.strictEqual(changed.status, 200);
  const removed = await H.api(base, 'POST', '/api/auth/pin/remove', { pin: '9876' }, cookie);
  assert.strictEqual(removed.status, 200);
  assert.strictEqual(removed.json.pinSet, false);
}));

test('HTTP lockout: 5 wrong PIN tries cool down, 10 hard-lock, email-code sign-in clears it', () => H.withServer(createServer, async (base) => {
  const u = await signUp(base, 'http-lock@example.com', 'Httplock');
  assert.strictEqual((await H.api(base, 'POST', '/api/auth/pin', { pin: '5555', confirm: '5555' }, u.cookie)).status, 200);
  for (let i = 0; i < 4; i++) {
    const r = await H.api(base, 'POST', '/api/auth/pin-signin', { email: 'http-lock@example.com', pin: '0000' });
    assert.strictEqual(r.json.error, 'invalid-credentials');
  }
  const fifth = await H.api(base, 'POST', '/api/auth/pin-signin', { email: 'http-lock@example.com', pin: '0000' });
  assert.strictEqual(fifth.status, 429);
  assert.strictEqual(fifth.json.error, 'pin-cooldown');

  accounts.get(u.id).pinLockedUntil = Date.now() - 1;
  accounts.get(u.id).pinFailedAttempts = 5;
  for (let i = 0; i < 4; i++) {
    const r = await H.api(base, 'POST', '/api/auth/pin-signin', { email: 'http-lock@example.com', pin: '0000' });
    assert.strictEqual(r.json.error, 'invalid-credentials');
  }
  const tenth = await H.api(base, 'POST', '/api/auth/pin-signin', { email: 'http-lock@example.com', pin: '0000' });
  assert.strictEqual(tenth.status, 423);
  assert.strictEqual(tenth.json.error, 'pin-locked');
  assert.strictEqual((await H.api(base, 'POST', '/api/auth/pin-signin', { email: 'http-lock@example.com', pin: '5555' })).json.error, 'pin-locked');

  // Email-code sign-in remains available and clears the hard lock.
  let reqCode = await H.api(base, 'POST', '/api/auth/request', { email: 'http-lock@example.com' });
  if (reqCode.status === 429) {
    await new Promise((r) => setTimeout(r, (reqCode.json.retryAfterMs || 30000) + 50));
    reqCode = await H.api(base, 'POST', '/api/auth/request', { email: 'http-lock@example.com' });
  }
  assert.strictEqual(reqCode.status, 200, JSON.stringify(reqCode.json));
  const code = lastMail('http-lock@example.com', 'signin').code;
  const verified = await H.api(base, 'POST', '/api/auth/verify', { email: 'http-lock@example.com', code });
  assert.strictEqual(verified.status, 200, JSON.stringify(verified.json));
  assert.strictEqual(accounts.get(u.id).pinHardLocked, false);
  const unlocked = await H.api(base, 'POST', '/api/auth/pin-signin', { email: 'http-lock@example.com', pin: '5555' });
  assert.strictEqual(unlocked.status, 200, JSON.stringify(unlocked.json));
}));

test('HTTP recovery: old email + PIN, code to the new email, same account id, reject a taken new email', () => H.withServer(createServer, async (base) => {
  const u = await signUp(base, 'http-old@example.com', 'Httpold');
  await signUp(base, 'http-taken@example.com', 'Httptaken');
  assert.strictEqual((await H.api(base, 'POST', '/api/auth/pin', { pin: '4321', confirm: '4321' }, u.cookie)).status, 200);

  const taken = await H.api(base, 'POST', '/api/auth/recover', { oldEmail: 'http-old@example.com', pin: '4321', newEmail: 'http-taken@example.com' });
  assert.strictEqual(taken.json.error, 'email-exists');

  const start = await H.api(base, 'POST', '/api/auth/recover', { oldEmail: 'http-old@example.com', pin: '4321', newEmail: 'http-new@example.com', locale: 'en' });
  assert.strictEqual(start.status, 200, JSON.stringify(start.json));
  assert.equal(JSON.stringify(start.json).includes(lastMail('http-new@example.com', 'recovery').code), false);
  const recoverMail = lastMail('http-new@example.com', 'recovery');
  assert.ok(recoverMail && recoverMail.code);

  const done = await H.api(base, 'POST', '/api/auth/recover/verify', { newEmail: 'http-new@example.com', code: recoverMail.code });
  assert.strictEqual(done.status, 200, JSON.stringify(done.json));
  const cookie = done.setCookie[0].split(';')[0];
  const me = await H.api(base, 'GET', '/api/auth/me', null, cookie);
  assert.strictEqual(me.json.account.id, u.id);
  assert.strictEqual(me.json.account.emailFull, 'http-new@example.com');
  assert.strictEqual(accounts.accountByEmail('http-old@example.com'), null);
  assert.strictEqual(accounts.get(u.id).email, 'http-new@example.com');
  const notice = lastMail('http-old@example.com', 'email-changed');
  assert.ok(notice, 'best-effort heads-up goes to the old email');
}));

test('anti-double-claim: recovered account keeps coins, XP, username, decks, pass flags and cannot reclaim welcome coins or UP200', () => H.withServer(createServer, async (base) => {
  const u = await signUp(base, 'keep-old@example.com', 'Keepme');
  const coins = _internals.coinsRef();
  assert.ok(coins, 'coins store is on under Node 24');
  assert.strictEqual(coins.balance(u.id), 200);
  const promo = await H.api(base, 'POST', '/api/promo/redeem', { code: 'UP200' }, u.cookie);
  assert.strictEqual(promo.status, 200, JSON.stringify(promo.json));
  assert.strictEqual(coins.balance(u.id), 400);
  accounts.addXp(u.id, 2500, 'keep-xp');
  accounts.get(u.id).fullAccess = true;
  const before = {
    id: u.id,
    name: accounts.get(u.id).name,
    handle: accounts.get(u.id).handle,
    xp: accounts.get(u.id).xp,
    coins: coins.balance(u.id),
    decks: (await H.api(base, 'GET', '/api/auth/me', null, u.cookie)).json.unlockedDecks.slice(),
    promo: accounts.promoCodesOf(u.id).slice(),
  };
  assert.strictEqual((await H.api(base, 'POST', '/api/auth/pin', { pin: '8642', confirm: '8642' }, u.cookie)).status, 200);

  const start = await H.api(base, 'POST', '/api/auth/recover', { oldEmail: 'keep-old@example.com', pin: '8642', newEmail: 'keep-new@example.com' });
  assert.strictEqual(start.status, 200, JSON.stringify(start.json));
  const code = lastMail('keep-new@example.com', 'recovery').code;
  const done = await H.api(base, 'POST', '/api/auth/recover/verify', { newEmail: 'keep-new@example.com', code });
  assert.strictEqual(done.status, 200, JSON.stringify(done.json));
  const cookie = done.setCookie[0].split(';')[0];
  const me = await H.api(base, 'GET', '/api/auth/me', null, cookie);
  assert.strictEqual(me.json.account.id, before.id);
  assert.strictEqual(me.json.account.name, before.name);
  assert.strictEqual(me.json.account.handle, before.handle);
  assert.strictEqual(accounts.get(before.id).xp, before.xp);
  assert.strictEqual(coins.balance(before.id), before.coins);
  assert.deepStrictEqual(me.json.unlockedDecks, before.decks);
  assert.strictEqual(accounts.hasFullAccess(before.id), true);
  assert.deepStrictEqual(accounts.promoCodesOf(before.id), before.promo);

  const againBonus = coins.grantSignupBonus(before.id, 'keep-new@example.com');
  assert.strictEqual(againBonus.duplicate, true);
  assert.strictEqual(againBonus.granted, 0);
  assert.strictEqual(coins.balance(before.id), 400);
  const againPromo = await H.api(base, 'POST', '/api/promo/redeem', { code: 'UP200' }, cookie);
  assert.strictEqual(againPromo.status, 409);
  assert.strictEqual(againPromo.json.error, 'already-redeemed');
  assert.strictEqual(coins.balance(before.id), 400);
}));
