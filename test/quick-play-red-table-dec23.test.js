'use strict';

// Dec 23, 2026 (Dannel): Quick Play fills any host waiting for players,
// including a hosted Red Table (Shuffled Play), for signed-in players.
// Free accounts do not need a Premier Pass to take that waiting seat,
// but only once per Pacific calendar day. Pass holders are unlimited.
// Guests cannot sit at a Red Table: they do not collect or lose XP.
// Hosting a Red Table still requires a Pass.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const { createServer, rooms, _internals } = require('../server');
const QP = require('../src/quick-play');
const visitors = require('../src/visitors');
const H = require('./coins-helpers');

test.afterEach(() => { _internals.setQuickPlayNow(null); });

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

function hostedTable(code, { seats = 1, maxPlayers = 4 } = {}) {
  const now = Date.now();
  return {
    code,
    mode: 'multi',
    started: false,
    visibility: 'private',
    openHosted: true,
    hostId: 'h' + code,
    createdAt: now - 500,
    maxPlayers,
    pending: { until: now + 60000, hold: false, type: 'fresh' },
    players: Array.from({ length: seats }, (_, i) => ({
      id: i === 0 ? 'h' + code : 'p' + code + i,
      isBot: false,
      lastSeen: now,
    })),
    banned: [],
  };
}

test('picker: a signed-in caller can take an open hosted Red Table', () => {
  const open = redTable('RED1', { humans: 1, bots: 2, maxPlayers: 5 });
  assert.strictEqual(QP.isAcceptingPlayers(open), true);
  assert.strictEqual(QP.openSeats(open), 2);
  assert.strictEqual(QP.pickQuickPlayRoom([open], { allowShuffled: true, hasAccount: true }).code, 'RED1');
});

test('picker: guests skip Red Tables and still match a regular hosted table', () => {
  const red = redTable('REDG', { humans: 1, bots: 2, maxPlayers: 5 });
  const regular = hostedTable('REGG', { seats: 1, maxPlayers: 4 });
  assert.strictEqual(QP.isQuickPlayCandidate(red, { allowShuffled: false }), false);
  assert.strictEqual(QP.isQuickPlayCandidate(red, { hasAccount: false }), false);
  assert.strictEqual(QP.pickQuickPlayRoom([red], { allowShuffled: false, hasAccount: false }), null);
  assert.strictEqual(QP.openHostedSeatCount([red], { allowShuffled: false }), 0);
  assert.strictEqual(QP.pickQuickPlayRoom([red, regular], { allowShuffled: false, hasAccount: false }).code, 'REGG');
  assert.ok(QP.openHostedSeatCount([red, regular], { allowShuffled: false }) >= 1);
  assert.strictEqual(QP.pickQuickPlayRoom([red], { allowShuffled: true, hasAccount: true }).code, 'REDG');
});

test('picker: Red Table open seats count humans beside bots, and a full table is skipped', () => {
  const waiting = redTable('RED2', { humans: 1, bots: 3, maxPlayers: 5 });
  assert.strictEqual(waiting.players.length, 4);
  assert.strictEqual(QP.humanSeats(waiting).length, 1);
  assert.strictEqual(QP.openSeats(waiting), 1, 'one physical seat remains beside the bots');

  const full = redTable('RED3', { humans: 2, bots: 3, maxPlayers: 5 });
  assert.strictEqual(full.players.length, 5);
  assert.strictEqual(QP.openSeats(full), 0);
  assert.strictEqual(QP.isQuickPlayCandidate(full, { allowShuffled: true }), false);
  assert.strictEqual(QP.pickQuickPlayRoom([full], { allowShuffled: true }), null);

  const inactive = redTable('RED4', { humans: 1, bots: 1, maxPlayers: 4, lastSeen: Date.now() - 120000 });
  assert.strictEqual(QP.isQuickPlayCandidate(inactive, { allowShuffled: true }), false);

  const started = redTable('RED5', { humans: 2, bots: 1, maxPlayers: 5, extra: { started: true, pending: null } });
  assert.strictEqual(QP.isAcceptingPlayers(started), false);
  assert.strictEqual(QP.pickQuickPlayRoom([full, inactive, started], { allowShuffled: true }), null);

  const pick = QP.pickQuickPlayRoom([full, waiting, inactive, started], { allowShuffled: true });
  assert.strictEqual(pick.code, 'RED2');
});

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

  const lobby = await H.api(base, 'GET', '/api/lobby/state?token=' + entered.json.token, null, free.cookie);
  assert.strictEqual(lobby.status, 200, JSON.stringify(lobby.json));
  assert.ok(lobby.json.openHostedSeats >= 1, 'signed-in lobby counts the Red Table seat');

  const join = await H.api(base, 'POST', '/api/lobby/quick-play', { token: entered.json.token, name: 'Freered' }, free.cookie);
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.strictEqual(join.json.ok, true);
  assert.strictEqual(join.json.code, created.json.code);
  assert.ok(join.json.seatId);
  assert.ok(rooms.get(created.json.code).players.some((p) => p.accountId === free.id));

  const waitView = await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${join.json.seatId}`, null, free.cookie);
  assert.strictEqual(waitView.status, 200, JSON.stringify(waitView.json));
  assert.strictEqual(waitView.json.shuffledPlay, true);
  assert.notStrictEqual(waitView.json.code, 'needs-pass');

  const start = await H.api(base, 'POST', '/api/room/start', { code: created.json.code, seat: created.json.seatId });
  assert.strictEqual(start.status, 200, JSON.stringify(start.json));
  const live = await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${join.json.seatId}`, null, free.cookie);
  assert.strictEqual(live.status, 200, JSON.stringify(live.json));
  assert.strictEqual(live.json.started, true);
  assert.strictEqual(live.json.shuffledPlay, true);
}));

test('guest Quick Play does not match a hosted Red Table', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'qp-rt-host@x.co', 'Redhost');
  const created = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  const room = rooms.get(created.json.code);
  room.players[0].lastSeen = Date.now();
  assert.strictEqual(room.shuffledPlay, true);
  assert.ok(QP.openSeats(room) >= 1);

  const guest = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Guestred' });
  const guestLobby = await H.api(base, 'GET', '/api/lobby/state?token=' + guest.json.token);
  assert.strictEqual(guestLobby.status, 200, JSON.stringify(guestLobby.json));
  assert.strictEqual(guestLobby.json.openHostedSeats, 0, 'guests do not see Red Table seats as Quick Play seats');

  const join = await H.api(base, 'POST', '/api/lobby/quick-play', { token: guest.json.token, name: 'Guestred' });
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.strictEqual(join.json.ok, true);
  assert.strictEqual(join.json.botFallback, true);
  assert.notStrictEqual(join.json.code, created.json.code);
  assert.ok(!rooms.get(created.json.code).players.some((p) => p.name === 'Guestred' && !p.isBot));
}));

test('guest Quick Play still matches a regular hosted table when a Red Table is also waiting', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'qp-rt-mix@x.co', 'Mixhost');
  const red = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(red.status, 200, JSON.stringify(red.json));
  rooms.get(red.json.code).players[0].lastSeen = Date.now();

  const regularHost = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Plainhos' });
  const regular = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Plainhos', lobbyToken: regularHost.json.token });
  assert.strictEqual(regular.status, 200, JSON.stringify(regular.json));
  rooms.get(regular.json.code).players[0].lastSeen = Date.now();

  const guest = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Guestmix' });
  const join = await H.api(base, 'POST', '/api/lobby/quick-play', { token: guest.json.token, name: 'Guestmix' });
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.strictEqual(join.json.ok, true);
  assert.strictEqual(join.json.code, regular.json.code);
  assert.notStrictEqual(join.json.code, red.json.code);
  assert.ok(rooms.get(regular.json.code).players.some((p) => p.name === 'Guestmix' && !p.isBot));
  assert.ok(!rooms.get(red.json.code).players.some((p) => p.name === 'Guestmix' && !p.isBot));
}));

async function leaveAndReenter(base, { code, seatId, name, cookie }) {
  const left = await H.api(base, 'POST', '/api/room/leave', { code, seat: seatId }, cookie);
  assert.strictEqual(left.status, 200, JSON.stringify(left.json));
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name }, cookie);
  assert.strictEqual(entered.status, 200, JSON.stringify(entered.json));
  return entered.json.token;
}

function nextPacificDayMs(from = Date.now()) {
  const today = QP.dayKey(from);
  let t = from + 60 * 60 * 1000;
  while (QP.dayKey(t) === today) t += 60 * 60 * 1000;
  return t;
}

test('day key matches the repo Pacific calendar convention', () => {
  assert.strictEqual(QP.DAY_ZONE, visitors.TIME_ZONE);
  assert.strictEqual(QP.dayKey(Date.parse('2026-10-30T06:59:00Z')), '2026-10-29');
  assert.strictEqual(QP.dayKey(Date.parse('2026-10-30T07:01:00Z')), '2026-10-30');
  assert.strictEqual(QP.dayKey(Date.parse('2026-10-30T06:59:00Z')), visitors.dayOf(Date.parse('2026-10-30T06:59:00Z')));
});

test('a signed-in non-Pass player can Quick Play into a Red Table once today', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'qp-rt-once-host@x.co', 'Oncehost');
  const created = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  rooms.get(created.json.code).players[0].lastSeen = Date.now();

  const free = await H.signUp(base, _internals.mailer, 'qp-rt-once@x.co', 'Onceseat');
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Onceseat' }, free.cookie);
  const join = await H.api(base, 'POST', '/api/lobby/quick-play', { token: entered.json.token, name: 'Onceseat' }, free.cookie);
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.strictEqual(join.json.ok, true);
  assert.strictEqual(join.json.code, created.json.code);
  assert.strictEqual(_internals.accounts.lastRedTableQuickPlayDay(free.id), QP.dayKey());
}));

test('a second same-day Quick Play by a non-Pass player skips Red Tables', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'qp-rt-twice-host@x.co', 'Twicehos');
  const red = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(red.status, 200, JSON.stringify(red.json));
  rooms.get(red.json.code).players[0].lastSeen = Date.now();

  const free = await H.signUp(base, _internals.mailer, 'qp-rt-twice@x.co', 'Twiceseat');
  let entered = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Twiceseat' }, free.cookie);
  const first = await H.api(base, 'POST', '/api/lobby/quick-play', { token: entered.json.token, name: 'Twiceseat' }, free.cookie);
  assert.strictEqual(first.json.ok, true);
  assert.strictEqual(first.json.code, red.json.code);

  const token = await leaveAndReenter(base, { code: red.json.code, seatId: first.json.seatId, name: 'Twiceseat', cookie: free.cookie });
  rooms.get(red.json.code).players[0].lastSeen = Date.now();

  const lobby = await H.api(base, 'GET', '/api/lobby/state?token=' + token, null, free.cookie);
  assert.strictEqual(lobby.json.openHostedSeats, 0, 'used daily Red Table seat is hidden from this free account');

  const second = await H.api(base, 'POST', '/api/lobby/quick-play', { token, name: 'Twiceseat' }, free.cookie);
  assert.strictEqual(second.status, 200, JSON.stringify(second.json));
  assert.strictEqual(second.json.ok, true);
  assert.strictEqual(second.json.botFallback, true);
  assert.notStrictEqual(second.json.code, red.json.code);
  const afterBot = await leaveAndReenter(base, { code: second.json.code, seatId: second.json.seatId, name: 'Twiceseat', cookie: free.cookie });

  const regularHost = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Plainday' });
  const regular = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Plainday', lobbyToken: regularHost.json.token });
  rooms.get(regular.json.code).players[0].lastSeen = Date.now();
  const third = await H.api(base, 'POST', '/api/lobby/quick-play', { token: afterBot, name: 'Twiceseat' }, free.cookie);
  assert.strictEqual(third.json.ok, true);
  assert.strictEqual(third.json.code, regular.json.code);
  assert.notStrictEqual(third.json.code, red.json.code);
}));

test('the next Pacific calendar day restores a free account Red Table Quick Play', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'qp-rt-nextday-host@x.co', 'Nexthost');
  const red = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  rooms.get(red.json.code).players[0].lastSeen = Date.now();

  const free = await H.signUp(base, _internals.mailer, 'qp-rt-nextday@x.co', 'Nextday');
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Nextday' }, free.cookie);
  const first = await H.api(base, 'POST', '/api/lobby/quick-play', { token: entered.json.token, name: 'Nextday' }, free.cookie);
  assert.strictEqual(first.json.ok, true);
  const token = await leaveAndReenter(base, { code: red.json.code, seatId: first.json.seatId, name: 'Nextday', cookie: free.cookie });
  rooms.get(red.json.code).players[0].lastSeen = Date.now();

  const blocked = await H.api(base, 'POST', '/api/lobby/quick-play', { token, name: 'Nextday' }, free.cookie);
  assert.strictEqual(blocked.json.ok, true);
  assert.strictEqual(blocked.json.botFallback, true);
  assert.notStrictEqual(blocked.json.code, red.json.code);
  const afterBot = await leaveAndReenter(base, { code: blocked.json.code, seatId: blocked.json.seatId, name: 'Nextday', cookie: free.cookie });

  const tomorrow = nextPacificDayMs();
  _internals.setQuickPlayNow(() => tomorrow);
  const lobby = await H.api(base, 'GET', '/api/lobby/state?token=' + afterBot, null, free.cookie);
  assert.ok(lobby.json.openHostedSeats >= 1, 'next day counts the Red Table seat again');

  const again = await H.api(base, 'POST', '/api/lobby/quick-play', { token: afterBot, name: 'Nextday' }, free.cookie);
  assert.strictEqual(again.status, 200, JSON.stringify(again.json));
  assert.strictEqual(again.json.ok, true);
  assert.strictEqual(again.json.code, red.json.code);
  assert.strictEqual(_internals.accounts.lastRedTableQuickPlayDay(free.id), QP.dayKey(tomorrow));
}));

test('a Premier Pass holder is not capped at one Red Table Quick Play a day', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'qp-rt-pass-host@x.co', 'Passhost');
  const red = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  rooms.get(red.json.code).players[0].lastSeen = Date.now();

  const guestish = await member(base, 'qp-rt-pass-joiner@x.co', 'Passjoin');
  const first = await H.api(base, 'POST', '/api/lobby/quick-play', { token: guestish.token, name: 'Passjoin' }, guestish.cookie);
  assert.strictEqual(first.json.ok, true);
  assert.strictEqual(first.json.code, red.json.code);
  assert.strictEqual(_internals.accounts.lastRedTableQuickPlayDay(guestish.id), null);

  const token = await leaveAndReenter(base, { code: red.json.code, seatId: first.json.seatId, name: 'Passjoin', cookie: guestish.cookie });
  rooms.get(red.json.code).players[0].lastSeen = Date.now();
  const second = await H.api(base, 'POST', '/api/lobby/quick-play', { token, name: 'Passjoin' }, guestish.cookie);
  assert.strictEqual(second.status, 200, JSON.stringify(second.json));
  assert.strictEqual(second.json.ok, true);
  assert.strictEqual(second.json.code, red.json.code);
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

  const free = await H.signUp(base, _internals.mailer, 'qp-rt-late@x.co', 'Latefill');
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Latefill' }, free.cookie);
  const join = await H.api(base, 'POST', '/api/lobby/quick-play', { token: entered.json.token, name: 'Latefill' }, free.cookie);
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.strictEqual(join.json.ok, true);
  assert.strictEqual(join.json.botFallback, true);
  assert.notStrictEqual(join.json.code, created.json.code);
  assert.notStrictEqual(join.json.code, 'needs-pass');
}));
