'use strict';

// Dec 25, 2026: every code box accepts both coin promo codes (UP200) and
// family full-access codes (ESTEBAN, ROHLPLAY). /api/promo/redeem falls
// through to access codes; /api/shop/redeem falls back to coin promos.

process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || 'whsec_FAKE_FOR_TESTS_ONLY';
delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createServer, _internals } = require('../server');
const H = require('./coins-helpers');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

function fnSource(name) {
  const start = APP.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'function ' + name + ' missing');
  let i = APP.indexOf('{', start);
  let depth = 0;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) break;
  }
  return APP.slice(start, i + 1);
}

async function signedIn(base, email, name) {
  return H.signUp(base, _internals.mailer, email, name);
}

function issueAccess(note, code) {
  const created = _internals.accounts.createAccessCode(note, code);
  assert.ok(created && created.code, JSON.stringify(created));
  return created;
}

function accessEntry(code) {
  const key = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return _internals.accounts.listAccessCodes().find((c) => String(c.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === key);
}

test('POST /api/promo/redeem accepts ESTEBAN, unlocks full access, and rejects a second use with 409', () => H.withServer(createServer, async (base) => {
  issueAccess('Esteban family', 'ESTEBAN');
  const first = await signedIn(base, 'unify-esteban@example.com', 'UnifyEst');
  const second = await signedIn(base, 'unify-esteban2@example.com', 'UnifyEst2');

  assert.strictEqual(_internals.accounts.hasFullAccess(first.id), false);
  const ok = await H.api(base, 'POST', '/api/promo/redeem', { code: '  esteban  ' }, first.cookie, { 'X-Forwarded-For': '10.25.1.1' });
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.json));
  assert.strictEqual(ok.json.ok, true);
  assert.strictEqual(ok.json.kind, 'access-code');
  assert.strictEqual(ok.json.fullAccess, true);
  assert.strictEqual(ok.json.message.en, 'Full access unlocked. Every deck, back, table and extra is yours.');
  assert.strictEqual(ok.json.message.es, 'Acceso total desbloqueado. Todas las barajas, dorsos, mesas y extras son tuyos.');
  assert.strictEqual(_internals.accounts.hasFullAccess(first.id), true);

  const me = await H.api(base, 'GET', '/api/auth/me', null, first.cookie);
  assert.strictEqual(me.json.account.fullAccess, true);
  const coins = await H.api(base, 'GET', '/api/coins', null, first.cookie);
  assert.strictEqual(coins.json.fullAccess, true);
  assert.ok(coins.json.catalog.filter((x) => x.kind !== 'pack').every((x) => x.open === true));

  const used = accessEntry('ESTEBAN');
  assert.ok(used && used.usedAt, 'ESTEBAN is marked used');
  assert.strictEqual(used.usedBy, first.id);

  const reuse = await H.api(base, 'POST', '/api/promo/redeem', { code: 'ESTEBAN' }, second.cookie, { 'X-Forwarded-For': '10.25.1.2' });
  assert.strictEqual(reuse.status, 409, JSON.stringify(reuse.json));
  assert.strictEqual(reuse.json.error, 'code-used');
  assert.strictEqual(reuse.json.message.en, 'That code has already been used.');
  assert.strictEqual(reuse.json.message.es, 'Ese codigo ya se uso.');
  assert.strictEqual(_internals.accounts.hasFullAccess(second.id), false);
}));

test('POST /api/promo/redeem still credits UP200, and POST /api/shop/redeem also accepts UP200', () => H.withServer(createServer, async (base) => {
  const promoUser = await signedIn(base, 'unify-up200-promo@example.com', 'UnifyPromo');
  const shopUser = await signedIn(base, 'unify-up200-shop@example.com', 'UnifyShop');

  const beforePromo = (await H.api(base, 'GET', '/api/coins', null, promoUser.cookie)).json.balance;
  assert.strictEqual(beforePromo, 200);
  const promo = await H.api(base, 'POST', '/api/promo/redeem', { code: '  up200  ' }, promoUser.cookie);
  assert.strictEqual(promo.status, 200, JSON.stringify(promo.json));
  assert.strictEqual(promo.json.ok, true);
  assert.strictEqual(promo.json.code, 'UP200');
  assert.strictEqual(promo.json.granted, 200);
  assert.strictEqual(promo.json.balance, 400);
  assert.strictEqual(promo.json.message.es, '¡+200 monedas añadidas!');
  assert.strictEqual((await H.api(base, 'GET', '/api/coins', null, promoUser.cookie)).json.balance, 400);
  assert.deepStrictEqual(_internals.accounts.promoCodesOf(promoUser.id), ['UP200']);
  assert.strictEqual(_internals.accounts.hasFullAccess(promoUser.id), false);

  const shop = await H.api(base, 'POST', '/api/shop/redeem', { code: 'UP200' }, shopUser.cookie, { 'X-Forwarded-For': '10.25.2.1' });
  assert.strictEqual(shop.status, 200, JSON.stringify(shop.json));
  assert.strictEqual(shop.json.ok, true);
  assert.strictEqual(shop.json.kind, 'promo');
  assert.strictEqual(shop.json.granted, 200);
  assert.strictEqual(shop.json.balance, 400);
  assert.strictEqual((await H.api(base, 'GET', '/api/coins', null, shopUser.cookie)).json.balance, 400);
  assert.deepStrictEqual(_internals.accounts.promoCodesOf(shopUser.id), ['UP200']);
  assert.strictEqual(_internals.accounts.hasFullAccess(shopUser.id), false);

  const dup = await H.api(base, 'POST', '/api/shop/redeem', { code: 'up200' }, shopUser.cookie, { 'X-Forwarded-For': '10.25.2.2' });
  assert.strictEqual(dup.status, 409, JSON.stringify(dup.json));
  assert.strictEqual(dup.json.error, 'already-redeemed');
}));

test('POST /api/shop/redeem still unlocks full access with ROHLPLAY', () => H.withServer(createServer, async (base) => {
  issueAccess('Rohl family', 'ROHLPLAY');
  const u = await signedIn(base, 'unify-rohl@example.com', 'UnifyRohl');
  const redeem = await H.api(base, 'POST', '/api/shop/redeem', { code: 'rohlplay' }, u.cookie, { 'X-Forwarded-For': '10.25.3.1' });
  assert.strictEqual(redeem.status, 200, JSON.stringify(redeem.json));
  assert.strictEqual(redeem.json.ok, true);
  assert.strictEqual(redeem.json.fullAccess, true);
  assert.strictEqual(_internals.accounts.hasFullAccess(u.id), true);
}));

test('invalid codes stay 400 on both redeem routes and promo redeem respects access-code rate limiting', () => H.withServer(createServer, async (base) => {
  const u = await signedIn(base, 'unify-invalid@example.com', 'UnifyBad');
  const ip = { 'X-Forwarded-For': '10.25.4.1' };

  const badPromo = await H.api(base, 'POST', '/api/promo/redeem', { code: 'NOPE' }, u.cookie, ip);
  assert.strictEqual(badPromo.status, 400);
  assert.strictEqual(badPromo.json.error, 'invalid');
  assert.strictEqual(badPromo.json.message.en, 'Invalid promo code.');
  assert.strictEqual(badPromo.json.message.es, 'Código no válido.');

  const badShop = await H.api(base, 'POST', '/api/shop/redeem', { code: 'NOPE' }, u.cookie, { 'X-Forwarded-For': '10.25.4.2' });
  assert.strictEqual(badShop.status, 400);
  assert.strictEqual(badShop.json.error, 'invalid-code');

  for (let i = 0; i < 9; i++) {
    const again = await H.api(base, 'POST', '/api/promo/redeem', { code: 'NOPE' + i }, u.cookie, ip);
    assert.strictEqual(again.status, 400, JSON.stringify(again.json));
  }
  const limited = await H.api(base, 'POST', '/api/promo/redeem', { code: 'NOPELAST' }, u.cookie, ip);
  assert.strictEqual(limited.status, 429, JSON.stringify(limited.json));
  assert.strictEqual(limited.json.error, 'too-many-tries');
  assert.strictEqual(limited.json.message.en, 'Too many tries. Please wait a few minutes.');
  assert.strictEqual(limited.json.message.es, 'Demasiados intentos. Espera unos minutos.');
}));

test('already-full-access via promo redeem is 409, and a full-access account can still redeem UP200 in Have a code', () => H.withServer(createServer, async (base) => {
  issueAccess('Second family', 'FAMCODE2');
  const u = await signedIn(base, 'unify-already@example.com', 'UnifyHave');
  const first = await H.api(base, 'POST', '/api/promo/redeem', { code: 'FAMCODE2' }, u.cookie, { 'X-Forwarded-For': '10.25.5.1' });
  assert.strictEqual(first.status, 200, JSON.stringify(first.json));

  issueAccess('Unused family', 'FAMCODE3');
  const again = await H.api(base, 'POST', '/api/promo/redeem', { code: 'FAMCODE3' }, u.cookie, { 'X-Forwarded-For': '10.25.5.2' });
  assert.strictEqual(again.status, 409, JSON.stringify(again.json));
  assert.strictEqual(again.json.error, 'already-full-access');
  assert.strictEqual(again.json.message.es, 'Tu cuenta ya tiene acceso completo.');
  const unused = accessEntry('FAMCODE3');
  assert.ok(unused && !unused.usedAt, 'already-full-access does not burn the unused code');

  const coins = await H.api(base, 'POST', '/api/shop/redeem', { code: 'UP200' }, u.cookie, { 'X-Forwarded-For': '10.25.5.3' });
  assert.strictEqual(coins.status, 200, JSON.stringify(coins.json));
  assert.strictEqual(coins.json.kind, 'promo');
  assert.strictEqual(coins.json.granted, 200);
}));

test('client applyPromoCode and Have a code handle both coin promos and access-code unlocks', () => {
  const apply = fnSource('applyPromoCode');
  assert.match(apply, /kind === 'access-code'|promoSuccessText\(res\)/);
  assert.match(apply, /await refreshAccount\(\);/);
  assert.match(apply, /await refreshCoins\(\);[\s\S]*renderCoins\(\);/);
  assert.match(apply, /rememberPromo\(''\)/);
  assert.match(APP, /applyPendingPromoAfterSignIn/);
  assert.match(fnSource('applyPendingPromoAfterSignIn'), /finishSignedInAuth\(\)/);
  assert.match(fnSource('applyPendingPromoAfterSignIn'), /finishSignedInAuth\(\)/);
  assert.match(fnSource('goStraightToLobbyAfterAuth'), /lobby-msg/);
  assert.match(fnSource('promoSuccessText'), /access-code/);
  assert.match(fnSource('promoSuccessText'), /shopCodeOk/);
  assert.match(fnSource('promoErrorKey'), /code-used/);
  assert.match(fnSource('promoErrorKey'), /already-full-access/);
  assert.match(fnSource('promoErrorKey'), /too-many-tries/);

  const shop = fnSource('redeemAccessCode');
  assert.match(shop, /kind === 'promo'/);
  assert.match(shop, /promoSuccessText\(res\)/);
  assert.match(shop, /already-redeemed/);
  assert.match(shop, /await refreshAccount\(\);/);
  assert.match(shop, /await refreshCoins\(\);/);
});
