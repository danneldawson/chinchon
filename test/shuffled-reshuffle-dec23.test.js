'use strict';

// Dec 23, 2026: Red Table host may re-roll the waiting room once at 0 XP.
// If the host leaves, the table closes and the other humans return to the
// lobby with no XP lost.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createServer, rooms, _internals } = require('../server');
const SP = require('../src/shuffled-play');
const H = require('./coins-helpers');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

function grantPass(accountId) {
  _internals.coinsRef().savePass({
    accountId,
    customerId: 'cus_rr_' + accountId,
    subscriptionId: 'sub_rr_' + accountId,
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

function seq(values) {
  let i = 0;
  return () => {
    const v = values[i % values.length];
    i += 1;
    return v;
  };
}

test('rollShuffledPlayForRoom keeps table red-hot and never drops seated humans', () => {
  assert.strictEqual(SP.MAX_RESHUFFLES, 1);
  for (let i = 0; i < 250; i++) {
    const roll = SP.rollShuffledPlayForRoom({ minHumans: 1 });
    assert.strictEqual(roll.table, 'red-hot');
    assert.ok(roll.size >= 2 && roll.size <= 7);
    assert.ok(roll.bots <= roll.size - 2);
    assert.ok(SP.MODES.includes(roll.gameMode));
    assert.ok(SP.catalogIds('deck').includes(roll.deck));
    assert.ok(SP.catalogIds('back').includes(roll.back));
  }
  for (const humans of [2, 3, 4, 5, 6, 7]) {
    for (let i = 0; i < 80; i++) {
      const roll = SP.rollShuffledPlayForRoom({ minHumans: humans });
      assert.ok(roll.size >= humans, 'size ' + roll.size + ' for ' + humans + ' humans');
      assert.ok(roll.size <= 7);
      assert.ok(roll.bots <= Math.max(0, roll.size - Math.max(SP.MIN_HUMANS, humans)));
      assert.strictEqual(roll.table, SP.FELT);
    }
  }
  const forced = SP.rollShuffledPlayForRoom({ minHumans: 4 }, seq([0, 0, 0, 0, 0, 0, 0, 0]));
  assert.ok(forced.size >= 4);
  assert.ok(forced.bots <= forced.size - 4);
  assert.strictEqual(forced.table, 'red-hot');
});

test('host reshuffles a waiting Red Table once at 0 XP and seated humans stay', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'rr-host@x.co', 'Rollhost');
  _internals.accounts.addXp(host.id, 400, 'seed-rr-host');
  const guest = await member(base, 'rr-guest@x.co', 'Rollguest');
  _internals.accounts.addXp(guest.id, 180, 'seed-rr-guest');

  const created = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  const room = rooms.get(created.json.code);
  room.players[0].lastSeen = Date.now();
  assert.strictEqual(room.reshufflesUsed, 0);

  const joined = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: guest.token }, guest.cookie);
  assert.strictEqual(joined.status, 200, JSON.stringify(joined.json));
  assert.strictEqual(joined.json.code, created.json.code);
  const guestSeat = rooms.get(created.json.code).players.find((p) => p.accountId === guest.id);
  assert.ok(guestSeat);
  guestSeat.ready = true;
  const guestToken = guestSeat.sessionToken;
  const guestId = guestSeat.id;
  const hostSeatId = created.json.seatId;

  const before = await H.api(base, 'GET', `/api/state?code=${room.code}&seat=${hostSeatId}`);
  assert.strictEqual(before.status, 200);
  assert.strictEqual(before.json.reshufflesLeft, 1);
  assert.strictEqual(before.json.canReshuffle, true);
  const guestView = await H.api(base, 'GET', `/api/state?code=${room.code}&seat=${guestId}`);
  assert.strictEqual(guestView.json.canReshuffle, false);
  assert.strictEqual(guestView.json.reshufflesLeft, 1);

  const rolled = {
    gameMode: room.gameMode,
    deck: room.cardDeck,
    back: room.cardBack,
    size: room.maxPlayers,
    bots: room.shuffledBots,
    targetScore: room.eliminationScore,
    difficulty: room.botDifficulty,
    winXp: room.winXp,
  };

  const reshuffle = await H.api(base, 'POST', '/api/room/reshuffle', { code: room.code, seat: hostSeatId });
  assert.strictEqual(reshuffle.status, 200, JSON.stringify(reshuffle.json));
  assert.strictEqual(reshuffle.json.ok, true);
  assert.strictEqual(reshuffle.json.xpCost, 0);
  assert.strictEqual(reshuffle.json.reshufflesLeft, 0);
  assert.strictEqual(_internals.accounts.get(host.id).xp, 400);
  assert.strictEqual(_internals.accounts.get(guest.id).xp, 180);

  const after = rooms.get(created.json.code);
  assert.ok(after);
  assert.strictEqual(after.started, false);
  assert.ok(after.pending);
  assert.strictEqual(after.reshufflesUsed, 1);
  assert.strictEqual(after.maxPlayers >= 2, true);
  const humans = after.players.filter((p) => !p.isBot);
  assert.strictEqual(humans.length, 2);
  assert.ok(humans.some((p) => p.id === hostSeatId && p.accountId === host.id));
  const stillGuest = humans.find((p) => p.id === guestId);
  assert.ok(stillGuest, 'joined human stays seated');
  assert.strictEqual(stillGuest.sessionToken, guestToken);
  assert.strictEqual(stillGuest.ready, true);
  assert.ok(after.players.length <= after.maxPlayers);
  assert.ok(after.players.filter((p) => p.isBot).length <= after.maxPlayers - 2);
  assert.ok(SP.MODES.includes(after.gameMode));
  assert.ok(after.eliminationScore >= 45 && after.eliminationScore <= 126);
  void rolled;

  const view = await H.api(base, 'GET', `/api/state?code=${after.code}&seat=${hostSeatId}`);
  assert.strictEqual(view.json.reshufflesLeft, 0);
  assert.strictEqual(view.json.canReshuffle, false);
  assert.strictEqual(view.json.gameMode, after.gameMode);
  assert.strictEqual(view.json.cardDeck, after.cardDeck);
  assert.strictEqual(view.json.winXp, after.winXp);

  const second = await H.api(base, 'POST', '/api/room/reshuffle', { code: after.code, seat: hostSeatId });
  assert.strictEqual(second.status, 409);
  assert.strictEqual(second.json.code, 'reshuffle-used');
  assert.strictEqual(_internals.accounts.get(host.id).xp, 400);
}));

test('non-host, started match, and non-Red-Table reshuffle attempts are rejected', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'rr-deny-host@x.co', 'Denyhost');
  const other = await member(base, 'rr-deny-guest@x.co', 'Denyguest');
  const created = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  rooms.get(created.json.code).players[0].lastSeen = Date.now();
  const joined = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: other.token }, other.cookie);
  assert.strictEqual(joined.json.code, created.json.code);

  const stolen = await H.api(base, 'POST', '/api/room/reshuffle', { code: created.json.code, seat: joined.json.seatId });
  assert.strictEqual(stolen.status, 403);
  assert.match(stolen.json.error, /host/i);
  assert.strictEqual(rooms.get(created.json.code).reshufflesUsed, 0);

  const started = await H.api(base, 'POST', '/api/room/start', { code: created.json.code, seat: created.json.seatId });
  assert.strictEqual(started.status, 200, JSON.stringify(started.json));
  const late = await H.api(base, 'POST', '/api/room/reshuffle', { code: created.json.code, seat: created.json.seatId });
  assert.strictEqual(late.status, 400);
  assert.strictEqual(late.json.code, 'not-waiting');

  const plain = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Plainhost', lobbyToken: host.token }, host.cookie);
  assert.strictEqual(plain.status, 200, JSON.stringify(plain.json));
  const notRed = await H.api(base, 'POST', '/api/room/reshuffle', { code: plain.json.code, seat: plain.json.seatId });
  assert.strictEqual(notRed.status, 400);
  assert.strictEqual(notRed.json.code, 'not-shuffled');
}));

test('when the Red Table host abandons, other seated players return to the lobby with 0 XP lost', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await member(base, 'rr-leave-host@x.co', 'Leavehost');
  const other = await member(base, 'rr-leave-guest@x.co', 'Leaveguest');
  _internals.accounts.addXp(host.id, 500, 'seed-leave-host');
  _internals.accounts.addXp(other.id, 320, 'seed-leave-guest');

  const wait = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(wait.status, 200, JSON.stringify(wait.json));
  rooms.get(wait.json.code).players[0].lastSeen = Date.now();
  const joinedWait = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: other.token }, other.cookie);
  assert.strictEqual(joinedWait.json.code, wait.json.code);

  const leftWait = await H.api(base, 'POST', '/api/room/leave', { code: wait.json.code, seat: wait.json.seatId });
  assert.strictEqual(leftWait.status, 200, JSON.stringify(leftWait.json));
  assert.strictEqual(leftWait.json.roomDeleted, true);
  assert.strictEqual(leftWait.json.hostLeft, true);
  assert.strictEqual(leftWait.json.abandonXp, 0);
  assert.strictEqual(rooms.has(wait.json.code), false);
  assert.strictEqual(_internals.accounts.get(host.id).xp, 500, 'waiting-room host leave stays free');
  assert.strictEqual(_internals.accounts.get(other.id).xp, 320, 'waiting guest loses no XP');

  const closedWait = await H.api(base, 'GET', `/api/state?code=${wait.json.code}&seat=${joinedWait.json.seatId}`);
  assert.strictEqual(closedWait.status, 410);
  assert.strictEqual(closedWait.json.gone, true);
  assert.strictEqual(closedWait.json.hostLeft, true);
  assert.strictEqual(closedWait.json.abandonXp, 0);
  assert.strictEqual(closedWait.json.message.en, SP.HOST_LEFT_MSG.en);
  assert.strictEqual(closedWait.json.message.es, SP.HOST_LEFT_MSG.es);

  const lobbyWait = await H.api(base, 'GET', `/api/lobby/state?token=${other.token}`);
  assert.strictEqual(lobbyWait.status, 200);
  assert.ok(lobbyWait.json.hostLeftNotice);
  assert.strictEqual(lobbyWait.json.hostLeftNotice.en, SP.HOST_LEFT_MSG.en);

  const hostAgain = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Leavehost', token: host.token }, host.cookie);
  const otherAgain = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Leaveguest', token: other.token }, other.cookie);
  const live = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: hostAgain.json.token || host.token }, host.cookie);
  assert.strictEqual(live.status, 200, JSON.stringify(live.json));
  rooms.get(live.json.code).players[0].lastSeen = Date.now();
  const joinedLive = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: otherAgain.json.token || other.token }, other.cookie);
  assert.strictEqual(joinedLive.json.code, live.json.code);
  const start = await H.api(base, 'POST', '/api/room/start', { code: live.json.code, seat: live.json.seatId });
  assert.strictEqual(start.status, 200, JSON.stringify(start.json));

  const leftLive = await H.api(base, 'POST', '/api/room/leave', { code: live.json.code, seat: live.json.seatId });
  assert.strictEqual(leftLive.status, 200, JSON.stringify(leftLive.json));
  assert.strictEqual(leftLive.json.roomDeleted, true);
  assert.strictEqual(leftLive.json.hostLeft, true);
  assert.strictEqual(leftLive.json.abandonXp, -250);
  assert.strictEqual(rooms.has(live.json.code), false);
  assert.strictEqual(_internals.accounts.get(host.id).xp, 250, 'only the abandoning host loses 250 XP');
  assert.strictEqual(_internals.accounts.get(other.id).xp, 320, 'the other player loses no XP');

  const closedLive = await H.api(base, 'GET', `/api/state?code=${live.json.code}&seat=${joinedLive.json.seatId}`);
  assert.strictEqual(closedLive.status, 410);
  assert.strictEqual(closedLive.json.hostLeft, true);
  assert.strictEqual(closedLive.json.abandonXp, 0);
  const lobbyLive = await H.api(base, 'GET', `/api/lobby/state?token=${otherAgain.json.token || other.token}`);
  assert.strictEqual(lobbyLive.json.hostLeftNotice.en, 'The host left the Red Table. You were returned to the lobby with no XP lost.');
}));

test('waiting-room UI shows the host one free reshuffle and the host-left notice', () => {
  assert.match(HTML, /id="btn-shuffled-reshuffle"/);
  assert.match(HTML, /Shuffle again \(1 free\)/);
  assert.match(APP, /shuffledReshuffle: 'Shuffle again \(1 free\)'/);
  assert.match(APP, /shuffledReshuffle: 'Barajar de nuevo \(1 gratis\)'/);
  assert.match(APP, /\/api\/room\/reshuffle/);
  assert.match(APP, /reshufflesLeft/);
  assert.match(APP, /shuffledHostLeft: 'The host left the Red Table. You were returned to the lobby with no XP lost.'/);
  assert.match(APP, /shuffledHostLeft: 'El anfitrión dejó la mesa al rojo vivo. Volviste al lobby sin perder XP.'/);
  assert.match(APP, /Host gets 1 free re-shuffle in the waiting room/);
  assert.match(APP, /no XP lost/);
});
