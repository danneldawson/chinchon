'use strict';

// Dec 23, 2026 (Dannel): Quick Play fills any host waiting for players,
// including a hosted Red Table (Shuffled Play). Guests and free accounts
// do not need a Yearly Pass to take that waiting seat. Hosting a Red Table
// still requires a Pass.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const { createServer, rooms, _internals } = require('../server');
const QP = require('../src/quick-play');
const H = require('./coins-helpers');

function grantPass(accountId) {
  _internals.coinsRef().savePass({
    accountId,
    customerId: 'cus_qp_rt_' + accountId,
    subscriptionId: 'sub_qp_rt_' + accountId,
    status: 'active',
    currentPeriodEnd: Date.now() + 365 * 24 * 60 * 60 * 1000,
    cancelAtPeriodEnd: false,
    stateAt: Date.now(),
  });
}

async function member(base, email, name) {
  const u = await H.signUp(base, _internals.mailer, email, name);
  grantPass(u.id);
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name }, u.cookie);
  assert.strictEqual(entered.status, 200, JSON.stringify(entered.json));
  return { ...u, token: entered.json.token };
}

function redTable(code, { humans = 1, bots = 2, maxPlayers = 5, lastSeen, extra = {} } = {}) {
  const now = Date.now();
  const seen = lastSeen == null ? now : lastSeen;
  const players = [];
  for (let i = 0; i < humans; i++) {
    players.push({
      id: i === 0 ? 'h' + code : 'p' + code + i,
      isBot: false,
      lastSeen: seen,
      lobbyToken: 'tok-' + code + '-' + i,
    });
  }
  for (let i = 0; i < bots; i++) {
    players.push({ id: 'b' + code + i, isBot: true, lastSeen: now });
  }
  return {
    code,
    mode: 'multi',
    shuffledPlay: true,
    started: false,
    visibility: 'public',
    openHosted: true,
    hostId: 'h' + code,
    createdAt: now - 1000,
    maxPlayers,
    pending: { until: now + 60000, hold: false, type: 'fresh' },
    players,
    banned: [],
    ...extra,
  };
}

test('picker: an open hosted Red Table is a Quick Play candidate', () => {
  const open = redTable('RED1', { humans: 1, bots: 2, maxPlayers: 5 });
  assert.strictEqual(QP.isAcceptingPlayers(open), true);
  assert.strictEqual(QP.openSeats(open), 2);
  assert.strictEqual(QP.pickQuickPlayRoom([open]).code, 'RED1');
});

test('picker: Red Table open seats count humans beside bots, and a full table is skipped', () => {
  const waiting = redTable('RED2', { humans: 1, bots: 3, maxPlayers: 5 });
  assert.strictEqual(waiting.players.length, 4);
  assert.strictEqual(QP.humanSeats(waiting).length, 1);
  assert.strictEqual(QP.openSeats(waiting), 1, 'one physical seat remains beside the bots');

  const full = redTable('RED3', { humans: 2, bots: 3, maxPlayers: 5 });
  assert.strictEqual(full.players.length, 5);
  assert.strictEqual(QP.openSeats(full), 0);
  assert.strictEqual(QP.isQuickPlayCandidate(full), false);
  assert.strictEqual(QP.pickQuickPlayRoom([full]), null);

  const inactive = redTable('RED4', { humans: 1, bots: 1, maxPlayers: 4, lastSeen: Date.now() - 120000 });
  assert.strictEqual(QP.isQuickPlayCandidate(inactive), false);

  const started = redTable('RED5', { humans: 2, bots: 1, maxPlayers: 5, extra: { started: true, pending: null } });
  assert.strictEqual(QP.isAcceptingPlayers(started), false);
  assert.strictEqual(QP.pickQuickPlayRoom([full, inactive, started]), null);

  const pick = QP.pickQuickPlayRoom([full, waiting, inactive, started]);
  assert.strictEqual(pick.code, 'RED2');
});

test('guest Quick Play joins a hosted Red Table waiting room without needs-pass', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'qp-rt-host@x.co', 'Redhost');
  const created = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  const room = rooms.get(created.json.code);
  room.players[0].lastSeen = Date.now();
  assert.strictEqual(room.shuffledPlay, true);
  assert.ok(QP.openSeats(room) >= 1);

  const guest = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Guestred' });
  const join = await H.api(base, 'POST', '/api/lobby/quick-play', { token: guest.json.token, name: 'Guestred' });
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.notStrictEqual(join.status, 403);
  assert.notStrictEqual(join.json.code, 'needs-pass');
  assert.strictEqual(join.json.ok, true);
  assert.strictEqual(join.json.code, created.json.code);
  assert.ok(join.json.seatId);

  const seated = rooms.get(created.json.code);
  assert.ok(seated.players.some((p) => p.name === 'Guestred' && !p.isBot));
  assert.strictEqual(seated.started, false);

  const waitView = await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${join.json.seatId}`);
  assert.strictEqual(waitView.status, 200, JSON.stringify(waitView.json));
  assert.strictEqual(waitView.json.shuffledPlay, true);
  assert.notStrictEqual(waitView.json.code, 'needs-pass');

  const reclaim = await H.api(base, 'POST', '/api/room/join', {
    code: created.json.code, name: 'Guestred', lobbyToken: guest.json.token,
  });
  assert.strictEqual(reclaim.status, 200, JSON.stringify(reclaim.json));
  assert.notStrictEqual(reclaim.json.code, 'needs-pass');

  const start = await H.api(base, 'POST', '/api/room/start', { code: created.json.code, seat: created.json.seatId });
  assert.strictEqual(start.status, 200, JSON.stringify(start.json));
  const live = await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${join.json.seatId}`);
  assert.strictEqual(live.status, 200, JSON.stringify(live.json));
  assert.strictEqual(live.json.started, true);
  assert.strictEqual(live.json.shuffledPlay, true);
}));

test('a signed-in free account can Quick Play into a hosted Red Table', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'qp-rt-host2@x.co', 'Redhostb');
  const created = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  rooms.get(created.json.code).players[0].lastSeen = Date.now();

  const free = await H.signUp(base, _internals.mailer, 'qp-rt-free@x.co', 'Freered');
  assert.ok(!_internals.coinsRef().passFor(free.id) || !_internals.coinsRef().passFor(free.id).status);
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Freered' }, free.cookie);
  assert.strictEqual(entered.status, 200, JSON.stringify(entered.json));

  const join = await H.api(base, 'POST', '/api/lobby/quick-play', { token: entered.json.token, name: 'Freered' }, free.cookie);
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.strictEqual(join.json.ok, true);
  assert.strictEqual(join.json.code, created.json.code);
  assert.ok(rooms.get(created.json.code).players.some((p) => p.accountId === free.id));

  const view = await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${join.json.seatId}`, null, free.cookie);
  assert.strictEqual(view.status, 200, JSON.stringify(view.json));
  assert.strictEqual(view.json.shuffledPlay, true);
}));

test('creating or hosting a Red Table still requires a Pass', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const guest = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Noredtab' });
  const guestHost = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: guest.json.token });
  assert.strictEqual(guestHost.status, 403);
  assert.strictEqual(guestHost.json.code, 'needs-pass');

  const free = await H.signUp(base, _internals.mailer, 'qp-rt-nohost@x.co', 'NoHosty');
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name: 'NoHosty' }, free.cookie);
  const freeHost = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: entered.json.token }, free.cookie);
  assert.strictEqual(freeHost.status, 403);
  assert.strictEqual(freeHost.json.code, 'needs-pass');
}));

test('Quick Play skips a full hosted Red Table and does not 403', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'qp-rt-full@x.co', 'Fullred');
  const created = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  const room = rooms.get(created.json.code);
  room.players[0].lastSeen = Date.now();
  room.maxPlayers = room.players.length;
  assert.strictEqual(QP.openSeats(room), 0);

  const guest = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Latefill' });
  const join = await H.api(base, 'POST', '/api/lobby/quick-play', { token: guest.json.token, name: 'Latefill' });
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.strictEqual(join.json.ok, false);
  assert.strictEqual(join.json.empty, true);
  assert.strictEqual(join.json.code, 'no-open-table');
  assert.notStrictEqual(join.json.code, 'needs-pass');
}));
