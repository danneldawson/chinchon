'use strict';
// R60 (Dec 13, 2026): with coins off (CHINCHON_COINS=off) nothing is granted
// or recorded at sign-up, and nothing is backfilled later.
process.env.CHINCHON_COINS = 'off';
const test = require('node:test');
const assert = require('node:assert');
const { createServer, _internals } = require('../server');
const { mailer } = _internals;
const H = require('./coins-helpers');

test('R60: coins off, sign-up grants nothing and records nothing', () => H.withServer(createServer, async (base) => {
  assert.strictEqual(_internals.coinsRef(), null);
  const u = await H.signUp(base, mailer, 'off1@example.com', 'OffOne');
  assert.ok(u.id);
  const me = (await H.api(base, 'GET', '/api/auth/me', null, u.cookie)).json;
  assert.strictEqual(me.coins, null);
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(c.enabled, false);
  assert.strictEqual(c.bonusCoins, undefined);
}));
