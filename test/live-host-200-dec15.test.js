'use strict';
// Dec 15, 2026 (Dannel): rooms of 2 to 4 (and the 2, 3, 4 seat lobby tables)
// are free; 5 to 7 need the one-time Live Host unlock, now 200 coins (was 500).
// Welcome coins (200) only for accounts created before 31 Jan 2027, Pacific;
// anyone who already has them keeps them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createCoinStore, WELCOME_UNTIL, SIGNUP_BONUS } = require('../src/coins');
const HL = require('../src/host-limits');
const T = require('../src/lobby-table');
const shop = require('../public/deck-levels.js');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('free rooms of 2 to 4, Live Host for 5 to 7 at 200 coins, which a new account can afford', () => {
  for (const n of [2, 3, 4]) assert.ok(HL.checkRoomSize(n, false).ok, String(n));
  for (const n of [5, 6, 7]) assert.strictEqual(HL.checkRoomSize(n, false).code, 'needs-live-host', String(n));
  assert.deepStrictEqual(T.TABLE_CAPS.filter((c) => !HL.tableNeedsUnlock(c)), [2, 3, 4]);
  assert.deepStrictEqual(T.TABLE_CAPS.filter(HL.tableNeedsUnlock), [7, 6, 5]);
  assert.strictEqual(shop.item('bigger-rooms').price, 200);
  assert.ok(shop.item('bigger-rooms').price <= SIGNUP_BONUS, 'welcome coins cover the unlock');
});

test('welcome coins stop for accounts created from 31 Jan 2027 (midnight Pacific); earlier grants are kept', () => {
  assert.strictEqual(new Date(WELCOME_UNTIL).toISOString(), '2027-01-31T08:00:00.000Z');
  const clock = { t: WELCOME_UNTIL - 1 };
  const s = createCoinStore({ now: () => clock.t });
  assert.strictEqual(s.grantSignupBonus('early', 'early@x.co').granted, 200);
  clock.t = WELCOME_UNTIL;
  const late = s.grantSignupBonus('late', 'late@x.co');
  assert.strictEqual(late.granted, 0);
  assert.strictEqual(late.closed, true);
  assert.strictEqual(s.balance('late'), 0);
  assert.strictEqual(s.balance('early'), 200, 'the early account keeps its coins');
});

test('the landing sign-in line drops the coins after the cut-off, with the same date as the server', () => {
  assert.match(APP, /var WELCOME_UNTIL = Date\.parse\('2027-01-31T08:00:00Z'\);/);
  assert.match(APP, /Date\.now\(\) >= WELCOME_UNTIL\) signInBtn\.dataset\.i18n = 'signInXpOnly'/);
  assert.match(APP, /signInXpOnly: 'Sign in and earn XP as you play'/);
  assert.match(APP, /signInXpOnly: 'Entra y gana XP al jugar'/);
});
