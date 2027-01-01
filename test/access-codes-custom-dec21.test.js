'use strict';

// Dec 21, 2026: optional custom family access codes. Random XXXX-XXXX minting
// stays the default. Custom codes are case/hyphen-insensitive. Admin routes
// accept the Bearer token or the signed-in Dannel owner account.
// Test codes are synthetic only (TESTPLAY, FAMILY-99).

process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || 'whsec_FAKE_FOR_TESTS_ONLY';
process.env.CHINCHON_ADMIN_TOKEN = process.env.CHINCHON_ADMIN_TOKEN || 'admin-token-FAKE-CUSTOM-CODES';
delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createStore } = require('../src/accounts');
const { adoptAdminAccountId } = require('./admin-account-helpers');
const { createCoinStore } = require('../src/coins');
const { createCoinRoutes } = require('../src/coin-routes');
const { createServer, _internals } = require('../server');
const H = require('./coins-helpers');

function makeAccount(store, email, name) {
  const req = store.requestCode(email, '1.1.1.1');
  assert.equal(req.ok, true);
  const ver = store.verifyCode(email, req.code, '1.1.1.1');
  assert.equal(ver.ok, true);
  const cl = store.claimName(ver.token, name, true, { dateOfBirth: '1990-01-15' });
  assert.ok(cl && cl.account);
  return { token: cl.token || ver.token, account: cl.account };
}

function startRoutes({ accounts, coins, env, requestAccount }) {
  const routes = createCoinRoutes({
    accounts,
    getCoins: () => coins,
    env,
    requestAccount: requestAccount || ((req) => {
      const tok = req.headers['x-test-token'];
      return tok ? accounts.accountForToken(tok) : null;
    }),
    readBody: (req) => new Promise((resolve) => {
      let s = '';
      req.on('data', (c) => { s += c; });
      req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch { resolve({}); } });
    }),
    sendJson: (res, status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    },
  });
  const srv = http.createServer((req, res) => {
    const handled = routes.handle(req, res, new URL(req.url, 'http://localhost'));
    if (handled === null) { res.writeHead(404); res.end(); }
  });
  return new Promise((resolve) => {
    srv.listen(0, '127.0.0.1', () => {
      resolve({ srv, base: `http://127.0.0.1:${srv.address().port}` });
    });
  });
}

async function stopRoutes(srv, coins, dir) {
  srv.closeAllConnections();
  await new Promise((r) => srv.close(r));
  coins.close();
  fs.rmSync(dir, { recursive: true, force: true });
}

test('custom family codes: mint, normalize, redeem, reject duplicates and invalid input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-custom-codes-'));
  const store = createStore({ file: path.join(dir, 'accounts.json') });
  const rel1 = makeAccount(store, 'custom-rel1@example.com', 'CustomRel1');
  const rel2 = makeAccount(store, 'custom-rel2@example.com', 'CustomRel2');
  const rel3 = makeAccount(store, 'custom-rel3@example.com', 'CustomRel3');

  const blank = store.createAccessCode('blank custom', '   ');
  assert.match(blank.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const omitted = store.createAccessCode('omitted custom');
  assert.match(omitted.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const random = store.createAccessCode();
  assert.match(random.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.deepEqual(Object.keys(random).sort(), ['code', 'createdAt', 'note', 'revokedAt', 'usedAt', 'usedBy', 'usedByName'].sort());

  const plain = store.createAccessCode('plain', 'testplay');
  assert.equal(plain.code, 'TESTPLAY');
  assert.equal(plain.note, 'plain');
  assert.equal(plain.usedAt, null);
  assert.deepEqual(Object.keys(plain).sort(), Object.keys(random).sort());

  const hyphen = store.createAccessCode('hyphen', '  family-99  ');
  assert.equal(hyphen.code, 'FAMILY-99');

  const spaced = store.createAccessCode('spaced', '  code  play  ');
  assert.equal(spaced.code, 'CODEPLAY');
  assert.equal(store.createAccessCode('', 'test play').error, 'code-exists');

  assert.equal(store.createAccessCode('', 'ab').error, 'invalid-code');
  assert.equal(store.createAccessCode('', 'A'.repeat(25)).error, 'invalid-code');
  assert.equal(store.createAccessCode('', 'TEST_PLAY').error, 'invalid-code');
  assert.equal(store.createAccessCode('', 'TEST.PLAY').error, 'invalid-code');
  assert.equal(store.createAccessCode('', 'TESTPLAY').error, 'code-exists');
  assert.equal(store.createAccessCode('', 'family 99').error, 'code-exists');
  assert.equal(store.listAccessCodes().find((c) => c.code === 'TESTPLAY').usedAt, null);

  const ok = store.redeemAccessCode(rel1.account.id, 'test-play', '3.3.3.3');
  assert.equal(ok.ok, true);
  assert.equal(ok.account.fullAccess, true);
  assert.equal(store.redeemAccessCode(rel2.account.id, 'TEST PLAY', '4.4.4.4').error, 'code-used');
  assert.equal(store.createAccessCode('', 'TestPlay').error, 'code-exists');

  const hyphenOk = store.redeemAccessCode(rel2.account.id, 'family99', '5.5.5.5');
  assert.equal(hyphenOk.ok, true);
  assert.equal(store.hasFullAccess(rel2.account.id), true);

  const extra = store.createAccessCode('revoked custom', 'PLAYTEST');
  assert.equal(extra.code, 'PLAYTEST');
  assert.equal(store.revokeAccessCode('play-test').ok, true);
  assert.equal(store.redeemAccessCode(rel3.account.id, 'PLAYTEST', '6.6.6.6').error, 'invalid-code');
  assert.equal(store.createAccessCode('', 'PLAYTEST').error, 'code-exists');
  assert.ok(store.listAccessCodes().find((c) => c.code === 'PLAYTEST').revokedAt);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('HTTP: custom mint 200, invalid 400, duplicate 409, blank code keeps random batch', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-custom-http-'));
  const accounts = createStore({ file: path.join(dir, 'accounts.json') });
  const coins = createCoinStore({ file: path.join(dir, 'coins.sqlite') });
  const rel = makeAccount(accounts, 'custom-http@example.com', 'CustomHttp');
  const { srv, base } = await startRoutes({
    accounts, coins, env: { CHINCHON_ADMIN_TOKEN: 'secret-admin-tok' },
  });
  const auth = { Authorization: 'Bearer secret-admin-tok', 'Content-Type': 'application/json' };

  try {
    const created = await fetch(`${base}/api/admin/access-codes`, {
      method: 'POST', headers: auth, body: JSON.stringify({ code: 'testplay', note: 'synthetic' }),
    });
    assert.equal(created.status, 200);
    const createdBody = await created.json();
    assert.equal(createdBody.ok, true);
    assert.equal(createdBody.codes.length, 1);
    assert.equal(createdBody.codes[0].code, 'TESTPLAY');

    const hyphen = await fetch(`${base}/api/admin/access-codes`, {
      method: 'POST', headers: auth, body: JSON.stringify({ code: 'FAMILY-99', note: 'synthetic hyphen' }),
    });
    assert.equal(hyphen.status, 200);
    assert.equal((await hyphen.json()).codes[0].code, 'FAMILY-99');

    const dup = await fetch(`${base}/api/admin/access-codes`, {
      method: 'POST', headers: auth, body: JSON.stringify({ code: 'test-play' }),
    });
    assert.equal(dup.status, 409);
    assert.equal((await dup.json()).error, 'code-exists');

    const bad = await fetch(`${base}/api/admin/access-codes`, {
      method: 'POST', headers: auth, body: JSON.stringify({ code: 'nope!' }),
    });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error, 'invalid-code');

    const short = await fetch(`${base}/api/admin/access-codes`, {
      method: 'POST', headers: auth, body: JSON.stringify({ code: 'AB' }),
    });
    assert.equal(short.status, 400);

    const random = await fetch(`${base}/api/admin/access-codes`, {
      method: 'POST', headers: auth, body: JSON.stringify({ note: 'batch', count: 2, code: '' }),
    });
    assert.equal(random.status, 200);
    const randomBody = await random.json();
    assert.equal(randomBody.codes.length, 2);
    for (const c of randomBody.codes) assert.match(c.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const redeem = await fetch(`${base}/api/shop/redeem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-token': rel.token },
      body: JSON.stringify({ code: 'test play' }),
    });
    assert.equal(redeem.status, 200);
    assert.equal((await redeem.json()).fullAccess, true);
  } finally {
    await stopRoutes(srv, coins, dir);
  }
});

test('HTTP: Dannel owner can manage access codes; guests and other accounts cannot', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-custom-auth-'));
  const accounts = createStore({ file: path.join(dir, 'accounts.json') });
  const coins = createCoinStore({ file: path.join(dir, 'coins.sqlite') });
  const owner = makeAccount(accounts, 'custom-owner@example.com', 'Dan');
  adoptAdminAccountId(accounts, owner);
  const player = makeAccount(accounts, 'custom-player@example.com', 'CustomPlay');
  const lorena = makeAccount(accounts, 'custom-lorena@example.com', 'Lorena');
  const family = makeAccount(accounts, 'custom-family@example.com', 'CustomFam');
  const issued = accounts.createAccessCode('family grant');
  assert.equal(accounts.redeemAccessCode(family.account.id, issued.code, '8.8.8.8').ok, true);

  const { srv, base } = await startRoutes({
    accounts, coins, env: {},
  });

  try {
    const guest = await fetch(`${base}/api/admin/access-codes`);
    assert.equal(guest.status, 404);

    const playerList = await fetch(`${base}/api/admin/access-codes`, { headers: { 'x-test-token': player.token } });
    assert.equal(playerList.status, 403);
    const lorenaPost = await fetch(`${base}/api/admin/access-codes`, {
      method: 'POST',
      headers: { 'x-test-token': lorena.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'TESTPLAY' }),
    });
    assert.equal(lorenaPost.status, 403);
    const famRevoke = await fetch(`${base}/api/admin/access-codes/revoke`, {
      method: 'POST',
      headers: { 'x-test-token': family.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: issued.code }),
    });
    assert.equal(famRevoke.status, 403);

    const ownerList = await fetch(`${base}/api/admin/access-codes`, { headers: { 'x-test-token': owner.token } });
    assert.equal(ownerList.status, 200);
    const ownerCreate = await fetch(`${base}/api/admin/access-codes`, {
      method: 'POST',
      headers: { 'x-test-token': owner.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'TESTPLAY', note: 'owner mint' }),
    });
    assert.equal(ownerCreate.status, 200);
    assert.equal((await ownerCreate.json()).codes[0].code, 'TESTPLAY');
    const ownerRevoke = await fetch(`${base}/api/admin/access-codes/revoke`, {
      method: 'POST',
      headers: { 'x-test-token': owner.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'TESTPLAY' }),
    });
    assert.equal(ownerRevoke.status, 200);
  } finally {
    await stopRoutes(srv, coins, dir);
  }
});

async function signedIn(base, email, name) {
  return H.signUp(base, _internals.mailer, email, name);
}

let dannelAccount = null;
async function asDannel(base) {
  if (!dannelAccount) {
    dannelAccount = await signedIn(base, 'dannel-custom-codes@example.com', 'Dan');
    adoptAdminAccountId(_internals.accounts, dannelAccount);
  }
  return dannelAccount;
}

test('server auth: admin token and Dannel allowed; guests 401, others 403', () => H.withServer(createServer, async (base) => {
  const token = process.env.CHINCHON_ADMIN_TOKEN;
  const guest = await H.api(base, 'GET', '/api/admin/access-codes');
  assert.equal(guest.status, 401);

  const player = await signedIn(base, 'custom-srv-player@example.com', 'SrvPlay');
  assert.equal((await H.api(base, 'GET', '/api/admin/access-codes', null, player.cookie)).status, 403);
  assert.equal((await H.api(base, 'POST', '/api/admin/access-codes', { code: 'TESTPLAY' }, player.cookie)).status, 403);

  const lorena = await signedIn(base, 'custom-srv-lorena@example.com', 'Lorena');
  assert.equal((await H.api(base, 'POST', '/api/admin/access-codes', { note: 'nope' }, lorena.cookie)).status, 403);

  const fam = await signedIn(base, 'custom-srv-fam@example.com', 'SrvFam');
  const issued = _internals.accounts.createAccessCode('server family');
  const redeem = await H.api(base, 'POST', '/api/shop/redeem', { code: issued.code }, fam.cookie);
  assert.equal(redeem.status, 200, JSON.stringify(redeem.json));
  assert.equal((await H.api(base, 'POST', '/api/admin/access-codes/revoke', { code: issued.code }, fam.cookie)).status, 403);

  const bearerList = await H.api(base, 'GET', '/api/admin/access-codes', null, null, { Authorization: `Bearer ${token}` });
  assert.equal(bearerList.status, 200, JSON.stringify(bearerList.json));

  const dannel = await asDannel(base);
  const listed = await H.api(base, 'GET', '/api/admin/access-codes', null, dannel.cookie);
  assert.equal(listed.status, 200, JSON.stringify(listed.json));

  const minted = await H.api(base, 'POST', '/api/admin/access-codes', { code: 'FAMILY-99', note: 'server custom' }, dannel.cookie);
  assert.equal(minted.status, 200, JSON.stringify(minted.json));
  assert.equal(minted.json.codes[0].code, 'FAMILY-99');

  const dup = await H.api(base, 'POST', '/api/admin/access-codes', { code: 'family99' }, dannel.cookie);
  assert.equal(dup.status, 409);
  assert.equal(dup.json.error, 'code-exists');

  const invalid = await H.api(base, 'POST', '/api/admin/access-codes', { code: '???' }, dannel.cookie);
  assert.equal(invalid.status, 400);
  assert.equal(invalid.json.error, 'invalid-code');

  const revoked = await H.api(base, 'POST', '/api/admin/access-codes/revoke', { code: 'family-99' }, dannel.cookie);
  assert.equal(revoked.status, 200, JSON.stringify(revoked.json));
}));
