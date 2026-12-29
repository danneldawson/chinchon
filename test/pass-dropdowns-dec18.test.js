'use strict';
// Dec 18, 2026 (Dannel): end-to-end test of how the yearly All-access pass
// interacts with the deck dropdowns (Solo + Create room) and the Solo bots dropdown.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

process.env.CHINCHON_COINS = 'on';
const { createServer, _internals } = require('../server');

let server;
let port;

function req(method, urlPath, body, cookie) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = {};
    if (data) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(data); }
    if (cookie) headers.Cookie = cookie;
    const r = http.request({ host: '127.0.0.1', port, path: urlPath, method, headers }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch {}
        resolve({ status: res.statusCode, json, headers: res.headers });
      });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

test.before(async () => {
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});

test.after(async () => {
  await new Promise((r) => server.close(r));
});

test('yearly Pass opens all deck dropdowns and 1-6 solo bots, and lapsing locks them back', async () => {
  const email = 'passdrop-' + Date.now() + '@example.com';
  const name = 'PassTester' + String(Date.now()).slice(-4);
  const { accounts, coinsRef } = _internals;
  const coins = coinsRef();
  const created = accounts.createOrVerifyForTest
    ? accounts.createOrVerifyForTest(email, name)
    : (() => {
        const { code } = accounts.requestCode(email, '127.0.0.1');
        const v = accounts.verifyCode(email, code);
        const reg = accounts.claimName(v.token, name, true, { dateOfBirth: '1990-01-15' });
        return { account: reg.account, sessionToken: v.token };
      })();
  const cookie = _internals.SESSION_COOKIE + '=' + created.sessionToken;
  const accountId = created.account.id;

  // 1. Before Pass: only classic unlocked, more-bots locked.
  let c = (await req('GET', '/api/coins', null, cookie)).json;
  assert.strictEqual(c.pass.active, false);
  assert.deepStrictEqual(c.catalog.filter((x) => x.kind === 'deck' && x.open).map((x) => x.id), ['classic', 'stained-glass']);
  assert.strictEqual(c.catalog.find((x) => x.id === 'more-bots').open, false);
  let me = (await req('GET', '/api/auth/me', null, cookie)).json;
  assert.deepStrictEqual(me.unlockedDecks, ['classic', 'stained-glass']);
  let soloBefore = await req('POST', '/api/room/new', { mode: 'solo', bots: 4, name, deck: 'birra' }, cookie);
  assert.strictEqual(soloBefore.status, 200);
  let stBefore = (await req('GET', `/api/state?code=${soloBefore.json.code}&seat=${soloBefore.json.seatId}`, null, cookie)).json;
  assert.strictEqual(stBefore.cardDeck, 'stained-glass');
  assert.strictEqual(stBefore.opponents.filter((o) => o.isBot).length, 1);
  assert.strictEqual(stBefore.opponents.find((o) => o.isBot).name, 'Wanape.Bot');

  // 2. Grant active yearly Pass: all decks + more-bots + live-host open.
  const now = Date.now();
  coins.savePass({
    accountId,
    customerId: 'cus_test_drop',
    subscriptionId: 'sub_test_drop',
    status: 'active',
    currentPeriodEnd: now + 365 * 24 * 60 * 60 * 1000,
    cancelAtPeriodEnd: false,
    stateAt: now,
  });

  c = (await req('GET', '/api/coins', null, cookie)).json;
  assert.strictEqual(c.pass.active, true);
  assert.deepStrictEqual(
    c.catalog.filter((x) => x.kind === 'deck' && x.open).map((x) => x.id).sort(),
    ['americana', 'birra', 'classic', 'hispania', 'stained-glass']
  );
  assert.strictEqual(c.catalog.find((x) => x.id === 'more-bots').open, true);
  assert.strictEqual(c.catalog.find((x) => x.id === "bigger-rooms").open, true);
  me = (await req('GET', '/api/auth/me', null, cookie)).json;
  assert.deepStrictEqual(me.unlockedDecks.slice().sort(), ['americana', 'birra', 'classic', 'hispania', 'stained-glass']);

  // Solo with 6 bots + Birra deck succeeds under the Pass.
  const soloOk = await req('POST', '/api/room/new', { mode: 'solo', bots: 6, name, deck: 'birra' }, cookie);
  assert.strictEqual(soloOk.status, 200);
  const soloState = (await req('GET', `/api/state?code=${soloOk.json.code}&seat=${soloOk.json.seatId}`, null, cookie)).json;
  assert.strictEqual(soloState.cardDeck, 'birra');
  assert.strictEqual(soloState.opponents.filter((o) => o.isBot).length, 6);
  assert.ok(soloState.opponents.filter((o) => o.isBot).every((o) => o.name !== 'Wanape.Bot'), 'all 6 are family bots');

  // Multiplayer room with Stained Glass deck succeeds under the Pass.
  const multiOk = await req('POST', '/api/room/new', { mode: 'multi', name, deck: 'stained-glass' }, cookie);
  assert.strictEqual(multiOk.status, 200);
  const multiState = (await req('GET', `/api/state?code=${multiOk.json.code}&seat=${multiOk.json.seatId}`, null, cookie)).json;
  assert.strictEqual(multiState.cardDeck, 'stained-glass');

  // 3. Lapse Pass: everything unbought locks back down.
  coins.savePass({
    accountId,
    customerId: 'cus_test_drop',
    subscriptionId: 'sub_test_drop',
    status: 'canceled',
    currentPeriodEnd: now - 1000,
    cancelAtPeriodEnd: true,
    stateAt: now + 5000,
  });

  c = (await req('GET', '/api/coins', null, cookie)).json;
  assert.strictEqual(c.pass.active, false);
  assert.deepStrictEqual(c.catalog.filter((x) => x.kind === 'deck' && x.open).map((x) => x.id), ['classic', 'stained-glass']);
  assert.strictEqual(c.catalog.find((x) => x.id === 'more-bots').open, false);
  const soloAfter = await req('POST', '/api/room/new', { mode: 'solo', bots: 4, name, deck: 'birra' }, cookie);
  assert.strictEqual(soloAfter.status, 200);
  const stAfter = (await req('GET', `/api/state?code=${soloAfter.json.code}&seat=${soloAfter.json.seatId}`, null, cookie)).json;
  assert.strictEqual(stAfter.cardDeck, 'stained-glass');
  assert.strictEqual(stAfter.opponents.filter((o) => o.isBot).length, 1);
  assert.strictEqual(stAfter.opponents.find((o) => o.isBot).name, 'Wanape.Bot');
});

test('refreshCoins updates both the solo bots dropdown and both deck dropdowns live', () => {
  const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const fn = app.slice(app.indexOf('async function refreshCoins()'), app.indexOf('return state.coins;'));
  assert.ok(fn.includes('fillSoloBots()'), 'refreshes solo bots dropdown');
  assert.ok(fn.includes('noteUnlockedDecks('), 'updates unlocked decks from catalog');
  assert.ok(fn.includes('updateDeckLines()'), 'refreshes solo and create deck dropdowns live');
});
