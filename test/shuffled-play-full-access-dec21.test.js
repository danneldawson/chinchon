'use strict';

// Dec 21, 2026: Red Hot Shuffled Play is open to Yearly All-access Pass
// members and to full-access accounts (Dannel, Lorena, family access codes).
// Regular free accounts stay blocked with 403 needs-pass.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');
const { adoptAdminAccountId, rekeyLobbyMembers } = require('./admin-account-helpers');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

function grantPass(accountId) {
  _internals.coinsRef().savePass({
    accountId,
    customerId: 'cus_spfa_' + accountId,
    subscriptionId: 'sub_spfa_' + accountId,
    status: 'active',
    currentPeriodEnd: Date.now() + 365 * 24 * 60 * 60 * 1000,
    cancelAtPeriodEnd: false,
    stateAt: Date.now(),
  });
}

async function signedIn(base, email, name) {
  const u = await H.signUp(base, _internals.mailer, email, name);
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name }, u.cookie);
  assert.strictEqual(entered.status, 200, JSON.stringify(entered.json));
  return { ...u, token: entered.json.token };
}

async function lobbyShuffled(base, token, cookie) {
  const st = await H.api(base, 'GET', '/api/lobby/state?token=' + token, null, cookie);
  assert.strictEqual(st.status, 200, JSON.stringify(st.json));
  return st.json.shuffledPlay;
}

test('client lets full-access accounts click Red Hot the same way as pass members', () => {
  assert.match(APP, /function canShuffledPlay\(\) \{ return fullAccess\(\) \|\| passActive\(\); \}/);
  assert.match(APP, /const open = !!\(tv && tv\.shuffledPlay\) \|\| canShuffledPlay\(\);/);
  const tap = APP.slice(APP.indexOf('async function tapShuffledPlay('), APP.indexOf('if ($(\'btn-shuffled-play\'))'));
  assert.match(tap, /if \(!canShuffledPlay\(\)\) \{\s*setShopOpen\(true, 'pass'\);/);
});

test('the admin account (full-access by account id, no paid pass) can see, start, and join Shuffled Play', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const dannel = await signedIn(base, 'dannel-sp-fa@x.co', 'Dan');
  const fromId = dannel.id;
  adoptAdminAccountId(_internals.accounts, dannel);
  rekeyLobbyMembers(_internals.lobbyRef, fromId);
  assert.strictEqual(_internals.accounts.hasFullAccess(dannel.id), true);
  assert.strictEqual(_internals.accounts.publicAccount(_internals.accounts.get(dannel.id)).fullAccess, true);
  assert.ok(!_internals.coinsRef().passFor(dannel.id) || !_internals.coinsRef().passFor(dannel.id).status, 'Dannel has no paid pass');

  assert.strictEqual(await lobbyShuffled(base, dannel.token, dannel.cookie), true);

  const created = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: dannel.token }, dannel.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  assert.strictEqual(created.json.ok, true);
  assert.ok(created.json.code && created.json.seatId);
  assert.strictEqual(rooms.get(created.json.code).shuffledPlay, true);

  const left = await H.api(base, 'POST', '/api/room/leave', { code: created.json.code, seat: created.json.seatId });
  assert.strictEqual(left.status, 200, JSON.stringify(left.json));
  const reenter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Dannel' }, dannel.cookie);
  assert.strictEqual(reenter.status, 200, JSON.stringify(reenter.json));
  dannel.token = reenter.json.token;
  rooms.clear();

  const host = await signedIn(base, 'sp-fa-host@x.co', 'Passhost');
  grantPass(host.id);
  const hostRoom = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(hostRoom.status, 200, JSON.stringify(hostRoom.json));
  rooms.get(hostRoom.json.code).players[0].lastSeen = Date.now();

  const join = await H.api(base, 'POST', '/api/room/join', {
    code: hostRoom.json.code, name: 'Dannel', lobbyToken: dannel.token,
  }, dannel.cookie);
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.ok(join.json.seatId);
  assert.ok(rooms.get(hostRoom.json.code).players.some((p) => p.accountId === dannel.id));
}));

test('a redeemed family access code (fullAccess, no paid pass) can enter Shuffled Play', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const fam = await signedIn(base, 'fam-sp-fa@x.co', 'TiaRoja');
  assert.strictEqual(_internals.accounts.hasFullAccess(fam.id), false);
  assert.strictEqual(await lobbyShuffled(base, fam.token, fam.cookie), false);

  const issued = _internals.accounts.createAccessCode('Tia Roja');
  const redeem = await H.api(base, 'POST', '/api/shop/redeem', { code: issued.code }, fam.cookie);
  assert.strictEqual(redeem.status, 200, JSON.stringify(redeem.json));
  assert.strictEqual(redeem.json.fullAccess, true);
  assert.strictEqual(_internals.accounts.hasFullAccess(fam.id), true);
  assert.ok(!_internals.coinsRef().passFor(fam.id) || !_internals.coinsRef().passFor(fam.id).status, 'family account has no paid pass');

  assert.strictEqual(await lobbyShuffled(base, fam.token, fam.cookie), true);

  const created = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: fam.token }, fam.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  assert.strictEqual(created.json.ok, true);
  assert.strictEqual(rooms.get(created.json.code).shuffledPlay, true);

  const left = await H.api(base, 'POST', '/api/room/leave', { code: created.json.code, seat: created.json.seatId });
  assert.strictEqual(left.status, 200, JSON.stringify(left.json));
  const reenter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'TiaRoja' }, fam.cookie);
  assert.strictEqual(reenter.status, 200, JSON.stringify(reenter.json));
  fam.token = reenter.json.token;
  rooms.clear();

  const host = await signedIn(base, 'sp-fa-famhost@x.co', 'Famhost');
  grantPass(host.id);
  const hostRoom = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(hostRoom.status, 200, JSON.stringify(hostRoom.json));
  rooms.get(hostRoom.json.code).players[0].lastSeen = Date.now();

  const join = await H.api(base, 'POST', '/api/room/join', {
    code: hostRoom.json.code, name: 'TiaRoja', lobbyToken: fam.token,
  }, fam.cookie);
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.ok(rooms.get(hostRoom.json.code).players.some((p) => p.accountId === fam.id));
}));

test('a regular signed-in free account without pass or fullAccess is still rejected with 403 needs-pass', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const free = await signedIn(base, 'free-sp-fa@x.co', 'Freeseat');
  assert.strictEqual(_internals.accounts.hasFullAccess(free.id), false);
  assert.strictEqual(await lobbyShuffled(base, free.token, free.cookie), false);

  const denied = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: free.token }, free.cookie);
  assert.strictEqual(denied.status, 403);
  assert.strictEqual(denied.json.code, 'needs-pass');

  const host = await signedIn(base, 'sp-fa-freehost@x.co', 'Freehost');
  grantPass(host.id);
  const hostRoom = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(hostRoom.status, 200, JSON.stringify(hostRoom.json));
  rooms.get(hostRoom.json.code).players[0].lastSeen = Date.now();

  const join = await H.api(base, 'POST', '/api/room/join', {
    code: hostRoom.json.code, name: 'Freeseat', lobbyToken: free.token,
  }, free.cookie);
  assert.strictEqual(join.status, 403);
  assert.strictEqual(join.json.code, 'needs-pass');
}));
