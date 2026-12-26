'use strict';

// HTTP coverage for One Killer Round: close gate, 1-round win, XP, host gate,
// open join by code and Quick Play.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');
const modes = require('../src/game-modes');
const HL = require('../src/host-limits');
const QP = require('../src/quick-play');

const CHIN8 = ['1-Bastos-0', '2-Bastos-0', '3-Bastos-0', '4-Bastos-0', '5-Bastos-0', '6-Bastos-0', '7-Bastos-0', '12-Copas-0'];
const CHIN_MELDS = [['1-Bastos-0', '2-Bastos-0', '3-Bastos-0', '4-Bastos-0', '5-Bastos-0', '6-Bastos-0', '7-Bastos-0']];
const CLEAN8 = ['4-Copas-0', '5-Copas-0', '6-Copas-0', '7-Copas-0', '11-Oros-0', '11-Espadas-0', '11-Bastos-0', '12-Copas-0'];
const CLEAN_MELDS = [['4-Copas-0', '5-Copas-0', '6-Copas-0', '7-Copas-0'], ['11-Oros-0', '11-Espadas-0', '11-Bastos-0']];

function grantPass(accountId) {
  _internals.coinsRef().savePass({
    accountId,
    customerId: 'cus_okr_' + accountId,
    subscriptionId: 'sub_okr_' + accountId,
    status: 'active',
    currentPeriodEnd: Date.now() + 365 * 24 * 60 * 60 * 1000,
    cancelAtPeriodEnd: false,
    stateAt: Date.now(),
  });
}

async function passHost(base, email, name) {
  const u = await H.signUp(base, _internals.mailer, email, name);
  grantPass(u.id);
  return u;
}

async function twoHumansKiller(base, host) {
  process.env.CHINCHON_TEST_HOOKS = '1';
  const made = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: host.name, gameMode: 'oneKillerRound' }, host.cookie);
  assert.strictEqual(made.status, 200, JSON.stringify(made.json));
  const joined = await H.api(base, 'POST', '/api/room/join', { code: made.json.code, name: 'KillerB' });
  assert.strictEqual(joined.status, 200, JSON.stringify(joined.json));
  await H.api(base, 'POST', '/api/room/start', { code: made.json.code, seat: made.json.seatId });
  const seats = [made.json.seatId, joined.json.seatId];
  for (const s of seats) {
    const v = await H.api(base, 'GET', `/api/state?code=${made.json.code}&seat=${s}`);
    if (v.json.isYourTurn && v.json.phase === 'draw') {
      await H.api(base, 'POST', '/api/draw', { code: made.json.code, seat: s, from: 'stock' });
      return { code: made.json.code, me: s, other: seats.find((x) => x !== s) };
    }
  }
  throw new Error('nobody on turn');
}

test('limits: Extra Game Modes pack does not host One Killer Round; Pass and full access do', () => {
  assert.strictEqual(HL.modeNeedsPremier('oneKillerRound'), true);
  assert.strictEqual(HL.modeNeedsUnlock('oneKillerRound'), false);
  assert.strictEqual(HL.canHostKillerRound({ coinsOn: false }), true);
  assert.strictEqual(HL.canHostKillerRound({ coinsOn: true, full: false, pass: false }), false);
  assert.strictEqual(HL.canHostKillerRound({ coinsOn: true, full: true, pass: false }), true);
  assert.strictEqual(HL.canHostKillerRound({ coinsOn: true, full: false, pass: true }), true);
  assert.strictEqual(modes.normalize('oneKillerRound'), 'oneKillerRound');
});

test('quick-play candidate check does not filter One Killer Round rooms', () => {
  const room = {
    code: 'KILL',
    mode: 'multi',
    gameMode: 'oneKillerRound',
    started: false,
    pending: { until: Date.now() + 60000 },
    hostId: 'h1',
    players: [{ id: 'h1', isBot: false, lastSeen: Date.now() }],
    maxPlayers: 4,
    visibility: 'private',
    openHosted: true,
  };
  assert.strictEqual(QP.isQuickPlayCandidate(room, { hasAccount: false }), true);
  assert.strictEqual(QP.isQuickPlayCandidate(room, { hasAccount: true, allowShuffled: false }), true);
});

test('One Killer Round HTTP: Close stays available; a -10 hand is a false close', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  process.env.CHINCHON_TEST_HOOKS = '1';
  try {
    const host = await passHost(base, 'okr-false@example.com', 'Okrfalse');
    host.name = 'Okrfalse';
    const { code, me, other } = await twoHumansKiller(base, host);
    const view0 = await H.api(base, 'GET', `/api/state?code=${code}&seat=${me}`);
    assert.strictEqual(view0.json.gameMode, 'oneKillerRound');
    assert.strictEqual(view0.json.xpToWin, 250);
    assert.strictEqual(view0.json.canClose, true);

    await H.api(base, 'POST', '/api/test/rig', { code, seat: me, cardIds: CLEAN8 });
    const bad = await H.api(base, 'POST', '/api/discard', {
      code, seat: me, cardId: '12-Copas-0', close: true, melds: CLEAN_MELDS,
    });
    assert.strictEqual(bad.status, 200, JSON.stringify(bad.json));
    const exposed = await H.api(base, 'GET', `/api/state?code=${code}&seat=${other}`);
    assert.ok(exposed.json.falseClose, 'non-Chinchon close is a false close');
    assert.strictEqual(exposed.json.gameOver, false);
    assert.strictEqual(exposed.json.falseClose.untilRoundEnd, true);
  } finally {
    delete process.env.CHINCHON_TEST_HOOKS;
    rooms.clear();
  }
}));

test('One Killer Round HTTP: a valid Chinchon ends the match in 1 round', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  process.env.CHINCHON_TEST_HOOKS = '1';
  try {
    const host = await passHost(base, 'okr-winhttp@example.com', 'Okrwinhttp');
    host.name = 'Okrwinhttp';
    const { code, me } = await twoHumansKiller(base, host);
    await H.api(base, 'POST', '/api/test/rig', { code, seat: me, cardIds: CHIN8 });
    const closed = await H.api(base, 'POST', '/api/discard', {
      code, seat: me, cardId: '12-Copas-0', close: true, melds: CHIN_MELDS,
    });
    assert.strictEqual(closed.status, 200, JSON.stringify(closed.json));
    const done = await H.api(base, 'GET', `/api/state?code=${code}&seat=${me}`);
    assert.strictEqual(done.json.gameOver, true);
    assert.strictEqual(done.json.chinchonWin, true);
    const room = rooms.get(code);
    assert.strictEqual(room.match.gameOver, true);
    assert.strictEqual(room.match.round, 1);
    const winnerSeat = room.players.findIndex((p) => p.id === me);
    assert.strictEqual(room.match.winner, winnerSeat);
    assert.strictEqual(room.match.chinchonWinner, true);
  } finally {
    delete process.env.CHINCHON_TEST_HOOKS;
    rooms.clear();
  }
}));

test('XP HTTP: signed-in winner +250, signed-in non-winner 0', () => H.withServer(createServer, async () => {
  rooms.clear();
  const room = _internals.createRoom({ mode: 'solo', name: 'XpKill', bots: 1, gameMode: 'oneKillerRound' });
  const claim = (email, name, ip) => {
    const req = _internals.accounts.requestCode(email, ip);
    const v = _internals.accounts.verifyCode(email, req.code, ip);
    return _internals.accounts.claimName(v.token, name, true, { dateOfBirth: '1990-01-15' }).account.id;
  };
  const w = claim('okr-win@x.co', 'OkrWin', 'ip-okr-win');
  const l = claim('okr-lose@x.co', 'OkrLose', 'ip-okr-lose');
  room.players[0].accountId = w;
  room.players[1].isBot = false;
  room.players[1].accountId = l;
  room.match.gameOver = true;
  room.match.winner = 0;
  room.match.chinchonWinner = true;
  _internals.awardMatchXp(room);
  assert.strictEqual(_internals.accounts.get(w).xp, 250);
  assert.strictEqual(_internals.accounts.get(l).xp || 0, 0);
  rooms.delete(room.code);
}));

test('host gate: free account 403, Pass and full access 200; join stays open', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  assert.ok(_internals.coinsRef(), 'coins run on Node 24');

  const guest = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Guestkill', gameMode: 'oneKillerRound' });
  assert.strictEqual(guest.status, 403);
  assert.strictEqual(guest.json.code, 'needs-premier-pass');

  const free = await H.signUp(base, _internals.mailer, 'okr-free@example.com', 'Okrfree');
  const locked = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Okrfree', gameMode: 'oneKillerRound' }, free.cookie);
  assert.strictEqual(locked.status, 403);
  assert.strictEqual(locked.json.code, 'needs-premier-pass');

  const packOwner = await H.signUp(base, _internals.mailer, 'okr-pack@example.com', 'Okrpack');
  _internals.coinsRef().creditPurchase({
    eventId: 'evt_okr_pack', sessionId: 'cs_okr_pack', paymentIntent: 'pi_okr_pack',
    accountId: packOwner.id, packId: 'coins-600', amountCents: 499,
  });
  const bought = await H.api(base, 'POST', '/api/shop/buy', { item: 'game-modes' }, packOwner.cookie);
  assert.strictEqual(bought.status, 200, JSON.stringify(bought.json));
  const packHost = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Okrpack', gameMode: 'oneKillerRound' }, packOwner.cookie);
  assert.strictEqual(packHost.status, 403, 'Extra Game Modes pack does not host One Killer Round');

  const host = await passHost(base, 'okr-pass@example.com', 'Okrpass');
  const hosted = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Okrpass', gameMode: 'oneKillerRound' }, host.cookie);
  assert.strictEqual(hosted.status, 200, JSON.stringify(hosted.json));
  assert.strictEqual(rooms.get(hosted.json.code).gameMode, 'oneKillerRound');

  const guestJoin = await H.api(base, 'POST', '/api/room/join', { code: hosted.json.code, name: 'Joinguest' });
  assert.strictEqual(guestJoin.status, 200, JSON.stringify(guestJoin.json));
  const guestView = await H.api(base, 'GET', `/api/state?code=${hosted.json.code}&seat=${guestJoin.json.seatId}`);
  assert.strictEqual(guestView.json.gameMode, 'oneKillerRound');

  const freeJoin = await H.api(base, 'POST', '/api/room/join', { code: hosted.json.code, name: 'Okrfree' }, free.cookie);
  assert.strictEqual(freeJoin.status, 200, JSON.stringify(freeJoin.json));

  const full = await H.signUp(base, _internals.mailer, 'okr-full@example.com', 'Okrfull');
  _internals.accounts.get(full.id).fullAccess = true;
  const fullHost = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Okrfull', gameMode: 'oneKillerRound' }, full.cookie);
  assert.strictEqual(fullHost.status, 200, JSON.stringify(fullHost.json));
  rooms.clear();
}));

test('Quick Play: a guest and a free account can fill a Premier host One Killer Round seat', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await passHost(base, 'okr-qphost@example.com', 'Okrqphost');
  const hostEnter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Okrqphost' }, host.cookie);
  const hosted = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Okrqphost', lobbyToken: hostEnter.json.token, gameMode: 'oneKillerRound',
  }, host.cookie);
  assert.strictEqual(hosted.status, 200, JSON.stringify(hosted.json));
  rooms.get(hosted.json.code).players[0].lastSeen = Date.now();

  const guestEnter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Guestokr' });
  const guestJoin = await H.api(base, 'POST', '/api/lobby/quick-play', { token: guestEnter.json.token, name: 'Guestokr' });
  assert.strictEqual(guestJoin.status, 200, JSON.stringify(guestJoin.json));
  assert.strictEqual(guestJoin.json.code, hosted.json.code);

  rooms.clear();
  const host2 = await passHost(base, 'okr-qphost2@example.com', 'Okrqptwo');
  const host2Enter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Okrqptwo' }, host2.cookie);
  const hosted2 = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Okrqptwo', lobbyToken: host2Enter.json.token, gameMode: 'oneKillerRound',
  }, host2.cookie);
  assert.strictEqual(hosted2.status, 200, JSON.stringify(hosted2.json));
  rooms.get(hosted2.json.code).players[0].lastSeen = Date.now();

  const free = await H.signUp(base, _internals.mailer, 'okr-qpfree@example.com', 'Okrqpfree');
  const freeEnter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Okrqpfree' }, free.cookie);
  const freeJoin = await H.api(base, 'POST', '/api/lobby/quick-play', { token: freeEnter.json.token, name: 'Okrqpfree' }, free.cookie);
  assert.strictEqual(freeJoin.status, 200, JSON.stringify(freeJoin.json));
  assert.strictEqual(freeJoin.json.code, hosted2.json.code);
  rooms.clear();
}));
