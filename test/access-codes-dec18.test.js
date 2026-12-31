'use strict';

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

function makeAccount(store, email, name) {
  const req = store.requestCode(email, '1.1.1.1');
  assert.equal(req.ok, true);
  const ver = store.verifyCode(email, req.code, '1.1.1.1');
  assert.equal(ver.ok, true);
  const cl = store.claimName(ver.token, name, true, { dateOfBirth: '1990-01-15' });
  assert.ok(cl && cl.account);
  return { token: cl.token || ver.token, account: cl.account };
}

test('one-time family access codes: create, redeem, persist, single-use, revoke, rate-limit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-codes-'));
  const file = path.join(dir, 'accounts.json');
  let clock = 1766000000000;
  const store = createStore({ file, now: () => clock });

  const rel1 = makeAccount(store, 'tia@example.com', 'TiaMaria');
  const rel2 = makeAccount(store, 'primo@example.com', 'PrimoLuis');
  const owner = makeAccount(store, 'owner@example.com', 'Dan');
  adoptAdminAccountId(store, owner);

  assert.equal(store.hasFullAccess(rel1.account.id), false);
  assert.equal(store.hasFullAccess(owner.account.id), true);

  const c1 = store.createAccessCode('Tia Maria');
  assert.match(c1.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(c1.note, 'Tia Maria');
  assert.equal(c1.usedAt, null);

  // Account that already has fullAccess does not burn the code.
  const already = store.redeemAccessCode(owner.account.id, c1.code, '2.2.2.2');
  assert.equal(already.error, 'already-full-access');
  assert.equal(store.listAccessCodes()[0].usedAt, null);

  // Case-insensitive & space/hyphen tolerant redeem works once.
  const messy = c1.code.toLowerCase().replace('-', ' ');
  const ok = store.redeemAccessCode(rel1.account.id, messy, '3.3.3.3');
  assert.equal(ok.ok, true);
  assert.equal(ok.account.fullAccess, true);
  assert.equal(store.hasFullAccess(rel1.account.id), true);

  // Second relative cannot reuse the same code.
  const reused = store.redeemAccessCode(rel2.account.id, c1.code, '4.4.4.4');
  assert.equal(reused.error, 'code-used');
  assert.equal(store.hasFullAccess(rel2.account.id), false);

  // Cannot revoke a code that was already redeemed.
  assert.equal(store.revokeAccessCode(c1.code).error, 'already-used');

  // Unused code can be revoked and then fails to redeem.
  const c2 = store.createAccessCode('Unused');
  const rev = store.revokeAccessCode(c2.code);
  assert.equal(rev.ok, true);
  assert.equal(store.redeemAccessCode(rel2.account.id, c2.code, '5.5.5.5').error, 'invalid-code');

  // Persistence across reload.
  const reloaded = createStore({ file, now: () => clock });
  assert.equal(reloaded.load(), true);
  assert.equal(reloaded.hasFullAccess(rel1.account.id), true);
  assert.equal(reloaded.publicAccount(reloaded.get(rel1.account.id)).fullAccess, true);
  assert.equal(reloaded.listAccessCodes().length, 2);

  // Rate limit after 10 bad tries from same IP.
  for (let i = 0; i < 10; i++) {
    assert.equal(reloaded.redeemAccessCode(rel2.account.id, 'ZZZZ-ZZZZ', '9.9.9.9').error, 'invalid-code');
  }
  assert.equal(reloaded.redeemAccessCode(rel2.account.id, 'ZZZZ-ZZZZ', '9.9.9.9').error, 'too-many-tries');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('HTTP routes: admin create/list/revoke and player POST /api/shop/redeem', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-codes-http-'));
  const accounts = createStore({ file: path.join(dir, 'accounts.json') });
  const coins = createCoinStore({ file: path.join(dir, 'coins.sqlite') });
  const rel = makeAccount(accounts, 'abuela@example.com', 'Abuela');

  const routes = createCoinRoutes({
    accounts,
    getCoins: () => coins,
    env: { CHINCHON_ADMIN_TOKEN: 'secret-admin-tok' },
    requestAccount: (req) => {
      const tok = req.headers['x-test-token'];
      return tok ? accounts.accountForToken(tok) : null;
    },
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
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;

  try {
    // Unauthorised admin call rejected.
    const rUnauth = await fetch(`${base}/api/admin/access-codes`);
    assert.equal(rUnauth.status, 401);

    // Admin creates 2 codes.
    const rCreate = await fetch(`${base}/api/admin/access-codes`, {
      method: 'POST',
      headers: { Authorization: 'Bearer secret-admin-tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: 'Familia', count: 2 }),
    });
    assert.equal(rCreate.status, 200);
    const created = await rCreate.json();
    assert.equal(created.codes.length, 2);

    // Admin lists codes.
    const rList = await fetch(`${base}/api/admin/access-codes`, {
      headers: { Authorization: 'Bearer secret-admin-tok' },
    });
    assert.equal(rList.status, 200);
    assert.equal((await rList.json()).codes.length, 2);

    // Signed-out player cannot redeem.
    const rNoAuth = await fetch(`${base}/api/shop/redeem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: created.codes[0].code }),
    });
    assert.equal(rNoAuth.status, 401);

    // Signed-in relative redeems code -> fullAccess: true and every catalog item open.
    const rRedeem = await fetch(`${base}/api/shop/redeem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-token': rel.token },
      body: JSON.stringify({ code: created.codes[0].code }),
    });
    assert.equal(rRedeem.status, 200);
    const body = await rRedeem.json();
    assert.equal(body.ok, true);
    assert.equal(body.fullAccess, true);
    assert.ok(body.catalog.filter((x) => x.kind !== 'pack').every((x) => x.open === true));

    // Admin revokes second unused code.
    const rRev = await fetch(`${base}/api/admin/access-codes/revoke`, {
      method: 'POST',
      headers: { Authorization: 'Bearer secret-admin-tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: created.codes[1].code }),
    });
    assert.equal(rRev.status, 200);
  } finally {
    srv.closeAllConnections(); await new Promise((r) => srv.close(r));
    coins.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('shop UI strings for family codes have no accents in Spanish', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(app, /shopHaveCode:\s*'Have a code\?'/);
  assert.match(app, /shopHaveCode:\s*'Tienes un codigo\?'/);
  assert.match(app, /\/api\/shop\/redeem/);
  const esKeys = ['shopHaveCode', 'shopCodePlaceholder', 'shopCodeApply', 'shopCodeOk', 'shopCodeInvalid', 'shopCodeUsed', 'shopCodeAlready', 'shopCodeTooMany'];
  for (const k of esKeys) {
    const matches = [...app.matchAll(new RegExp(`${k}:\\s*'([^']+)'`, 'g'))].map((m) => m[1]);
    assert.equal(matches.length, 2, `expected EN and ES for ${k}`);
    assert.doesNotMatch(matches[1], /[áéíóúÁÉÍÓÚüÜ¿¡]/, `Spanish ${k} must have no accents or inverted punctuation`);
  }
});
