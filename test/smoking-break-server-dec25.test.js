'use strict';

// Smoking Break HTTP: Premier Pass host gate, open join / Quick Play,
// 17-second turn clock auto-play, Classic scoring preserved.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');
const { adoptAdminAccountId } = require('./admin-account-helpers');

function grantPass(accountId) {
  _internals.coinsRef().savePass({
    accountId,
    customerId: 'cus_sb_' + accountId,
    subscriptionId: 'sub_sb_' + accountId,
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

test('non-Pass hosts cannot create Smoking Break; Pass and full access can', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const guest = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Guestsb', gameMode: 'smokingBreak' });
  assert.strictEqual(guest.status, 403, JSON.stringify(guest.json));
  assert.strictEqual(guest.json.code, 'needs-pass');

  const free = await signedIn(base, 'sb-free@x.co', 'Freesb');
  const locked = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Freesb', lobbyToken: free.token, gameMode: 'smokingBreak',
  }, free.cookie);
  assert.strictEqual(locked.status, 403, JSON.stringify(locked.json));
  assert.strictEqual(locked.json.code, 'needs-pass');

  const pass = await signedIn(base, 'sb-pass@x.co', 'Passsb');
  grantPass(pass.id);
  const hosted = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Passsb', lobbyToken: pass.token, gameMode: 'smokingBreak',
  }, pass.cookie);
  assert.strictEqual(hosted.status, 200, JSON.stringify(hosted.json));
  assert.strictEqual(rooms.get(hosted.json.code).gameMode, 'smokingBreak');

  const solo = await H.api(base, 'POST', '/api/room/new', {
    mode: 'solo', name: 'Passsb', lobbyToken: pass.token, gameMode: 'smokingBreak',
  }, pass.cookie);
  assert.strictEqual(solo.status, 200, JSON.stringify(solo.json));
  const view = await H.api(base, 'GET', `/api/state?code=${solo.json.code}&seat=${solo.json.seatId}`);
  assert.strictEqual(view.json.gameMode, 'smokingBreak');
  assert.strictEqual(view.json.eliminationScore, 51);
  assert.strictEqual(view.json.turnSeconds, 17);

  const owner = await signedIn(base, 'sb-dannel@x.co', 'Dannel');
  adoptAdminAccountId(_internals.accounts, owner);
  assert.strictEqual(_internals.accounts.hasFullAccess(owner.id), true);
  const fa = await H.api(base, 'POST', '/api/room/new', {
    mode: 'solo', name: 'Dannel', lobbyToken: owner.token, gameMode: 'smokingBreak',
  }, owner.cookie);
  assert.strictEqual(fa.status, 200, JSON.stringify(fa.json));
}));

test('free accounts and guests can join a Smoking Break room by code and Quick Play', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await signedIn(base, 'sb-hostjoin@x.co', 'Hostsb');
  grantPass(host.id);
  const hosted = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Hostsb', lobbyToken: host.token, gameMode: 'smokingBreak',
  }, host.cookie);
  assert.strictEqual(hosted.status, 200, JSON.stringify(hosted.json));
  rooms.get(hosted.json.code).players[0].lastSeen = Date.now();

  const guestJoin = await H.api(base, 'POST', '/api/room/join', { code: hosted.json.code, name: 'Guestjoin' });
  assert.strictEqual(guestJoin.status, 200, JSON.stringify(guestJoin.json));

  const hosted2 = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Hostsb', lobbyToken: host.token, gameMode: 'smokingBreak',
  }, host.cookie);
  rooms.get(hosted2.json.code).players[0].lastSeen = Date.now();

  const free = await signedIn(base, 'sb-freejoin@x.co', 'Freejoin');
  const codeJoin = await H.api(base, 'POST', '/api/room/join', {
    code: hosted2.json.code, name: 'Freejoin', lobbyToken: free.token,
  }, free.cookie);
  assert.strictEqual(codeJoin.status, 200, JSON.stringify(codeJoin.json));
  const left = await H.api(base, 'POST', '/api/room/leave', {
    code: hosted2.json.code, seat: codeJoin.json.seatId,
  }, free.cookie);
  assert.strictEqual(left.status, 200, JSON.stringify(left.json));

  const hosted3 = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Hostsb', lobbyToken: host.token, gameMode: 'smokingBreak',
  }, host.cookie);
  rooms.get(hosted3.json.code).players[0].lastSeen = Date.now();
  const guestEnter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Qpguest' });
  const qpGuest = await H.api(base, 'POST', '/api/lobby/quick-play', { token: guestEnter.json.token, name: 'Qpguest' });
  assert.strictEqual(qpGuest.status, 200, JSON.stringify(qpGuest.json));
  assert.strictEqual(qpGuest.json.ok, true);
  assert.strictEqual(rooms.get(qpGuest.json.code).gameMode, 'smokingBreak');

  const hosted4 = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Hostsb', lobbyToken: host.token, gameMode: 'smokingBreak',
  }, host.cookie);
  rooms.get(hosted4.json.code).players[0].lastSeen = Date.now();
  const qpFree = await H.api(base, 'POST', '/api/lobby/quick-play', { token: free.token, name: 'Freejoin' }, free.cookie);
  assert.strictEqual(qpFree.status, 200, JSON.stringify(qpFree.json));
  assert.strictEqual(qpFree.json.ok, true);
  assert.strictEqual(rooms.get(qpFree.json.code).gameMode, 'smokingBreak');
}));

async function twoHumanSmokingBreak(base) {
  const host = await signedIn(base, 'sb-clock-' + Date.now() + '@x.co', 'Clockh' + String(Date.now()).slice(-4));
  grantPass(host.id);
  const created = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: host.name || 'Clockh', lobbyToken: host.token, gameMode: 'smokingBreak', countdownMs: 1,
  }, host.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  const guest = await H.api(base, 'POST', '/api/room/join', { code: created.json.code, name: 'Clockg' + String(Date.now()).slice(-4) });
  assert.strictEqual(guest.status, 200, JSON.stringify(guest.json));
  const started = await H.api(base, 'POST', '/api/room/start', { code: created.json.code, seat: created.json.seatId });
  assert.strictEqual(started.status, 200, JSON.stringify(started.json));
  return { code: created.json.code, a: created.json.seatId, b: guest.json.seatId };
}

test('17-second clock auto-plays a timed-out draw and a timed-out discard', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const g = await twoHumanSmokingBreak(base);
  const room = rooms.get(g.code);
  const stateOf = async (seat, ready) => (await H.api(base, 'GET', `/api/state?code=${g.code}&seat=${seat}${ready ? '&clockReady=1' : ''}`)).json;

  let view = await stateOf(g.a);
  if (!view.isYourTurn) view = await stateOf(g.b);
  const seat = view.turnSeat === 0 ? g.a : g.b;
  const other = seat === g.a ? g.b : g.a;
  view = await stateOf(seat, true);
  assert.strictEqual(view.phase, 'draw');
  assert.strictEqual(view.turnSeconds, 17);
  assert.ok(view.turnDeadline > Date.now());
  assert.ok(view.turnDeadline - Date.now() <= 17000 + 50);
  assert.strictEqual(view.yourHand.length, 7);

  room.turnDeadline = Date.now() - 1;
  const afterDrawTimeout = await stateOf(seat);
  assert.strictEqual(afterDrawTimeout.phase, 'draw', JSON.stringify({ phase: afterDrawTimeout.phase, turn: afterDrawTimeout.turnSeat }));
  assert.notStrictEqual(afterDrawTimeout.turnSeat, view.turnSeat);
  const actorAfter = await stateOf(seat);
  assert.strictEqual(actorAfter.yourHand.length, 7);
  const otherView = await stateOf(other);
  assert.strictEqual(otherView.isYourTurn, true);
  assert.strictEqual(otherView.phase, 'draw');

  const drawn = await H.api(base, 'POST', '/api/draw', { code: g.code, seat: other, from: 'stock' });
  assert.strictEqual(drawn.status, 200, JSON.stringify(drawn.json));
  assert.strictEqual(drawn.json.phase, 'discard');
  assert.strictEqual(drawn.json.yourHand.length, 8);
  // Rig a hand that cannot close so this clock test still checks a plain discard.
  const otherSeat = room.players.findIndex((p) => p.id === other);
  const hopeless = [
    { rank: 12, suit: 'Espadas', deckId: 0, id: '12-Espadas-0' },
    { rank: 11, suit: 'Copas', deckId: 0, id: '11-Copas-0' },
    { rank: 10, suit: 'Bastos', deckId: 0, id: '10-Bastos-0' },
    { rank: 6, suit: 'Oros', deckId: 0, id: '6-Oros-0' },
    { rank: 5, suit: 'Espadas', deckId: 0, id: '5-Espadas-0' },
    { rank: 4, suit: 'Copas', deckId: 0, id: '4-Copas-0' },
    { rank: 3, suit: 'Bastos', deckId: 0, id: '3-Bastos-0' },
    { rank: 2, suit: 'Espadas', deckId: 1, id: '2-Espadas-1' },
  ];
  room.state.hands[otherSeat] = hopeless;
  room.state.lastDrawn = hopeless[0];
  await stateOf(other, true);
  room.turnDeadline = Date.now() - 1;
  const afterDiscardTimeout = await stateOf(other);
  const nowSeat = afterDiscardTimeout.turnSeat === 0 ? g.a : g.b;
  const nowView = await stateOf(nowSeat);
  assert.strictEqual(nowView.phase, 'draw');
  assert.strictEqual((await stateOf(other)).yourHand.length, 7);
  assert.strictEqual((await stateOf(seat)).yourHand.length, 7);
}));

test('solo pause freezes the Smoking Break clock and resume restores remaining time', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await signedIn(base, 'sb-pause@x.co', 'Pausesb');
  grantPass(host.id);
  const solo = await H.api(base, 'POST', '/api/room/new', {
    mode: 'solo', name: 'Pausesb', lobbyToken: host.token, gameMode: 'smokingBreak',
  }, host.cookie);
  assert.strictEqual(solo.status, 200, JSON.stringify(solo.json));
  const room = rooms.get(solo.json.code);
  let view = (await H.api(base, 'GET', `/api/state?code=${solo.json.code}&seat=${solo.json.seatId}&clockReady=1`)).json;
  if (view.phase === 'draw' && !view.isYourTurn) {
    view = (await H.api(base, 'GET', `/api/state?code=${solo.json.code}&seat=${solo.json.seatId}&clockReady=1`)).json;
  }
  if (!(view.isYourTurn && (view.phase === 'draw' || view.phase === 'discard'))) {
    // Bot may still be leading; force a human turn by expiring is not needed if we wait a poll after bots.
    view = (await H.api(base, 'GET', `/api/state?code=${solo.json.code}&seat=${solo.json.seatId}&clockReady=1`)).json;
  }
  assert.ok(view.turnDeadline, 'clock is running on the human turn');
  const paused = await H.api(base, 'POST', '/api/room/pause', { code: solo.json.code, seat: solo.json.seatId }, host.cookie);
  assert.strictEqual(paused.status, 200, JSON.stringify(paused.json));
  const frozen = room.turnClockRemainingMs;
  assert.ok(Number.isFinite(frozen) && frozen > 0);
  room.pausedAt = Date.now() - 5000;
  _internals.expireTurnClock(room, Date.now());
  assert.strictEqual(room.state.phase === 'draw' || room.state.phase === 'discard', true);
  const resumed = await H.api(base, 'POST', '/api/room/resume', { code: solo.json.code, seat: solo.json.seatId }, host.cookie);
  assert.strictEqual(resumed.status, 200, JSON.stringify(resumed.json));
  assert.ok(room.turnDeadline > Date.now());
  assert.ok(room.turnDeadline - Date.now() <= frozen + 50);
}));
