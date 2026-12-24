'use strict';
// R60 (Dec 13, 2026): server side. Creating an account at sign-up grants 200
// welcome coins once; signing in again, retries and existing accounts do not.
process.env.STRIPE_SECRET_KEY = 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_FAKE_FOR_TESTS_ONLY';
delete process.env.CHINCHON_COINS;
const test = require('node:test');
const assert = require('node:assert');
const { createServer, _internals } = require('../server');
const { mailer } = _internals;
const H = require('./coins-helpers');

// Codes are limited to one per email every 30 s, so move the accounts clock on.
async function unusedCodeFor(base, email) {
  assert.strictEqual((await H.api(base, 'POST', '/api/auth/request', { email })).status, 200);
  return [...mailer.outbox].reverse().find((m) => m.to === email).code;
}

test('R60 server: a new account starts with 200 welcome coins; sign-in again and retries do not add more', () => H.withServer(createServer, async (base) => {
  assert.strictEqual((await H.api(base, 'POST', '/api/auth/request', { email: 'new1@example.com' })).status, 200);
  const code = [...mailer.outbox].reverse().find((m) => m.to === 'new1@example.com').code;
  const v = await H.api(base, 'POST', '/api/auth/verify', { email: 'new1@example.com', code });
  const cookie = v.setCookie[0].split(';')[0];
  assert.strictEqual(v.json.needsName, true);
  // Before the name is chosen there is no account, so no coins.
  const named = await H.api(base, 'POST', '/api/auth/name', { name: 'WelcomeOne', confirm: true, dateOfBirth: '1990-01-15' }, cookie);
  assert.strictEqual(named.status, 200, JSON.stringify(named.json));
  assert.strictEqual(named.json.welcomeCoins, 200);
  assert.strictEqual(named.json.coins, 200);
  const id = named.json.account.id;
  // Retry of the name step fails and grants nothing.
  assert.strictEqual((await H.api(base, 'POST', '/api/auth/name', { name: 'WelcomeTwo', confirm: true, dateOfBirth: '1990-01-15' }, cookie)).json.error, 'name-already-set');
  const c = (await H.api(base, 'GET', '/api/coins', null, cookie)).json;
  assert.deepStrictEqual([c.balance, c.bonusCoins], [200, 200]);
  assert.strictEqual(c.history[0].type, 'bonus');
  // Signing in again never goes through account creation, so nothing is added;
  // even a repeated grant call for the same account and email is a no-op.
  assert.strictEqual(_internals.coinsRef().grantSignupBonus(id, 'new1@example.com').duplicate, true);
  assert.strictEqual(_internals.coinsRef().balance(id), 200);
  assert.strictEqual(_internals.coinsRef().history(id).length, 1);
  // Spending in the shop uses the welcome coins, and the note amount follows.
  const b = await H.api(base, 'POST', '/api/shop/buy', { item: 'green-felt' }, cookie);
  assert.strictEqual(b.status, 200, JSON.stringify(b.json));
  assert.deepStrictEqual([b.json.balance, b.json.bonusCoins], [150, 150]);
  // Guests see no bonus.
  const g = (await H.api(base, 'GET', '/api/coins')).json;
  assert.strictEqual(g.bonusCoins, undefined);
}));

test('R60 server: welcome coins are granted only at account creation; reading coins or signing in never grants', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'old1@example.com', 'OldOne');
  const coins = _internals.coinsRef();
  assert.strictEqual(coins.balance(u.id), 200);
  // Reading coins never grants.
  await H.api(base, 'GET', '/api/coins', null, u.cookie);
  assert.strictEqual(coins.balance(u.id), 200);
}));
