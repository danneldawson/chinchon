'use strict';
// Dannel (Dec 13, 2026): "coins are not transferable and after 14 days non
// refundable". No route moves coins, packs or owned items between accounts,
// and a wholly unused pack older than 14 days cannot be refunded (R57).
process.env.STRIPE_SECRET_KEY = 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_FAKE_FOR_TESTS_ONLY';
process.env.CHINCHON_ADMIN_TOKEN = 'admin-test-token-r61';
delete process.env.CHINCHON_COINS;
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createServer, _internals } = require('../server');
const { mailer } = _internals;
const H = require('./coins-helpers');

test('no transfer route: gift, transfer, send, merge and admin grant paths do not exist', () => H.withServer(createServer, async (base) => {
  const a = await H.signUp(base, mailer, 'giver@example.com', 'Giver');
  const b = await H.signUp(base, mailer, 'taker@example.com', 'Taker');
  const before = [_internals.coinsRef().balance(a.id), _internals.coinsRef().balance(b.id)];
  const paths = ['/api/coins/transfer', '/api/coins/gift', '/api/coins/send', '/api/coins/merge',
    '/api/shop/gift', '/api/shop/transfer', '/api/admin/coins/grant', '/api/admin/coins/adjust', '/api/admin/transfer', '/api/admin/grant'];
  for (const p of paths) {
    for (const headers of [{}, { Authorization: 'Bearer admin-test-token-r61' }]) {
      const r = await H.api(base, 'POST', p, { to: b.id, from: a.id, account: b.id, coins: 50, item: 'hispania' }, a.cookie, headers);
      assert.ok([401, 404].includes(r.status), `${p} should not exist (got ${r.status})`);
    }
  }
  assert.deepStrictEqual([_internals.coinsRef().balance(a.id), _internals.coinsRef().balance(b.id)], before);
  assert.deepStrictEqual(_internals.coinsRef().owned(b.id), []);
}));

test('source check: no code path moves coins, lots or owned items between accounts', () => {
  for (const f of ['src/coins.js', 'src/coin-routes.js', 'server.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.doesNotMatch(src, /transfer|\bgift|mergeAccounts/i, `${f} has no transfer code`);
    assert.doesNotMatch(src, /UPDATE\s+(lots|owned|balances|ledger|bonus)\s+SET\s+account_id/i, `${f} never reassigns an account`);
  }
  const routes = fs.readFileSync(path.join(__dirname, '..', 'src/coin-routes.js'), 'utf8');
  assert.doesNotMatch(routes, /\.adjust\(/, 'no admin route grants coins');
});

test('shop refund rules text says coins cannot be transferred (EN/ES)', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'public/app.js'), 'utf8');
  assert.ok(app.includes("No partial refunds. Coins can't be transferred to another account.") || app.includes('No partial refunds. Coins can' + String.fromCharCode(92) + "'t be transferred to another account.'"));
  assert.ok(app.includes('No hay reembolsos parciales. Las monedas no se pueden transferir a otra cuenta.'));
  assert.ok(app.includes('Coins are only available to buy here.'));
  assert.ok(app.includes('Las monedas solo se pueden comprar aquí.'));
});
