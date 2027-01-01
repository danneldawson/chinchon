'use strict';

// Dec 20, 2026 (Dannel): "For a year member it will be the same."
// A guest and a yearly All-access member both Quick Play into an open hosted
// table. The lobby UI has no member-only table list.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('a guest and a yearly All-access member both join an open hosted table via Quick Play', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const coins = _internals.coinsRef();
  assert.ok(coins, 'coins run on Node 24');

  const hostEnter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Hoster' });
  const hosted = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Hoster', lobbyToken: hostEnter.json.token });
  assert.strictEqual(hosted.status, 200, JSON.stringify(hosted.json));
  rooms.get(hosted.json.code).players[0].lastSeen = Date.now();

  const guestEnter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Guestqp' });
  const guestJoin = await H.api(base, 'POST', '/api/lobby/quick-play', { token: guestEnter.json.token, name: 'Guestqp' });
  assert.strictEqual(guestJoin.status, 200, JSON.stringify(guestJoin.json));
  assert.strictEqual(guestJoin.json.ok, true);
  assert.strictEqual(guestJoin.json.code, hosted.json.code);

  const hosted2Enter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Hosttwo' });
  const hosted2 = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Hosttwo', lobbyToken: hosted2Enter.json.token });
  rooms.get(hosted2.json.code).players[0].lastSeen = Date.now();

  const member = await H.signUp(base, _internals.mailer, 'year-pass-qp@x.co', 'Yearly');
  coins.savePass({
    accountId: member.id,
    customerId: 'cus_qp_year',
    subscriptionId: 'sub_qp_year',
    status: 'active',
    currentPeriodEnd: Date.now() + 365 * 24 * 60 * 60 * 1000,
    cancelAtPeriodEnd: false,
    stateAt: Date.now(),
  });
  const bal = await H.api(base, 'GET', '/api/coins', null, member.cookie);
  assert.strictEqual(bal.json.pass.active, true);

  const memberEnter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Yearly', token: undefined }, member.cookie);
  assert.strictEqual(memberEnter.status, 200, JSON.stringify(memberEnter.json));
  const memberJoin = await H.api(base, 'POST', '/api/lobby/quick-play', { token: memberEnter.json.token, name: 'Yearly' }, member.cookie);
  assert.strictEqual(memberJoin.status, 200, JSON.stringify(memberJoin.json));
  assert.strictEqual(memberJoin.json.ok, true);
  assert.ok(memberJoin.json.code);
  assert.ok(rooms.get(memberJoin.json.code).players.some((p) => p.accountId === member.id));
}));

test('lobby markup has one Quick Play button and no member-only table list', () => {
  const main = HTML.slice(HTML.indexOf('id="lobby-main"'), HTML.indexOf('<!-- GAMEPLAY RULES'));
  assert.strictEqual((main.match(/id="btn-quick-play"/g) || []).length, 1);
  assert.doesNotMatch(main, /lt-grid|The tables|Las mesas/);
  assert.doesNotMatch(APP, /passActive\(\)\s*\?\s*renderTable|if \(passActive\(\)\)[^\n]*lobby-table/);
  assert.match(main, /id="btn-go-create"[^>]*><span class="mode-name" data-i18n="createRoomBtn">Multiplayer</);
});
