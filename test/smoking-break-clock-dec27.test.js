'use strict';

// Smoking Break (Dec 27, 2026; 17s clock Dec 29): turn clock starts only when
// it is actually the player's turn, self-only time-up chime.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');
const modes = require('../src/game-modes');
const S = require('../public/sound');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');

function grantPass(accountId) {
  _internals.coinsRef().savePass({
    accountId,
    customerId: 'cus_sb30_' + accountId,
    subscriptionId: 'sub_sb30_' + accountId,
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

function clientFn(name) {
  const start = APP.indexOf(`window.${name} =`);
  assert.ok(start >= 0, `expected window.${name}`);
  const from = APP.indexOf('=', start) + 1;
  let i = from;
  while (APP[i] === ' ' || APP[i] === '\n') i++;
  assert.strictEqual(APP[i], '(', `window.${name} should be a function`);
  let depth = 0;
  let end = i;
  for (; end < APP.length; end++) {
    if (APP[end] === '{') depth++;
    else if (APP[end] === '}') {
      depth--;
      if (depth === 0) { end++; break; }
    }
  }
  return new Function(`return (${APP.slice(i, end)});`)();
}

test('Smoking Break mode config uses a 17-second turn clock', () => {
  assert.strictEqual(modes.TURN_CLOCK_MS, 17000);
  assert.strictEqual(modes.TURN_SECONDS, 17);
  assert.strictEqual(modes.hasTurnClock('smokingBreak'), true);
  const row = modes.catalog().find((m) => m.id === 'smokingBreak');
  assert.strictEqual(row.turnSeconds, 17);
});

test('clock stays held during deal/bot lead-in and starts only when the acting player is ready', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await signedIn(base, 'sb30-hold@x.co', 'Holdsb');
  grantPass(host.id);
  const solo = await H.api(base, 'POST', '/api/room/new', {
    mode: 'solo', name: 'Holdsb', lobbyToken: host.token, gameMode: 'smokingBreak',
  }, host.cookie);
  assert.strictEqual(solo.status, 200, JSON.stringify(solo.json));
  const room = rooms.get(solo.json.code);
  const held = (await H.api(base, 'GET', `/api/state?code=${solo.json.code}&seat=${solo.json.seatId}`)).json;
  assert.strictEqual(held.turnSeconds, 17);
  if (held.isYourTurn && (held.phase === 'draw' || held.phase === 'discard')) {
    assert.strictEqual(held.turnDeadline, null, 'clock does not start until the player is ready');
    const otherReady = (await H.api(base, 'GET', `/api/state?code=${solo.json.code}&seat=${solo.json.seatId}&clockReady=1`)).json;
    assert.ok(otherReady.turnDeadline > Date.now());
    const left = otherReady.turnDeadline - Date.now();
    assert.ok(left > 16000 && left <= 17000 + 50, `full 17s after ready, got ${left}`);
  } else {
    assert.strictEqual(held.turnDeadline, null, 'no clock while a bot is on turn');
  }

  // Force a bot seat onto the clock path: human clock must stay off.
  const botSeat = room.players.findIndex((p) => p.isBot);
  assert.ok(botSeat >= 0);
  room.state.turn = botSeat;
  room.state.phase = 'draw';
  _internals.syncTurnClock(room, Date.now(), { clockReady: true, seatId: solo.json.seatId });
  assert.strictEqual(room.turnDeadline, null);
  const botView = _internals.turnClockView(room, Date.now());
  assert.strictEqual(botView.turnDeadline, null);
}));

test('unstarted Smoking Break room has no turn deadline during the pre-start countdown', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await signedIn(base, 'sb30-cd@x.co', 'Countsb');
  grantPass(host.id);
  const created = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Countsb', lobbyToken: host.token, gameMode: 'smokingBreak',
  }, host.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  const view = (await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${created.json.seatId}&clockReady=1`)).json;
  assert.strictEqual(view.started, false);
  assert.ok(view.pending);
  assert.strictEqual(view.turnDeadline, null);
}));

test('hold fallback starts the 17s clock if the client never signals ready', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await signedIn(base, 'sb30-fb@x.co', 'Fallsb');
  grantPass(host.id);
  const created = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Fallsb', lobbyToken: host.token, gameMode: 'smokingBreak', countdownMs: 1,
  }, host.cookie);
  const guest = await H.api(base, 'POST', '/api/room/join', { code: created.json.code, name: 'Fallg' });
  await H.api(base, 'POST', '/api/room/start', { code: created.json.code, seat: created.json.seatId });
  const room = rooms.get(created.json.code);
  const view = (await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${created.json.seatId}`)).json;
  const seat = view.isYourTurn ? created.json.seatId : guest.json.seatId;
  const held = (await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${seat}`)).json;
  assert.strictEqual(held.turnDeadline, null);
  const later = Date.now() + modes.TURN_CLOCK_HOLD_MS + 5;
  _internals.expireTurnClock(room, later);
  assert.ok(room.turnDeadline > later);
  assert.ok(room.turnDeadline - later <= 17000 + 5);
}));

test('client clock helpers hide the timer while bots replay or it is not your turn', () => {
  const ready = clientFn('__turnClockClientReady');
  const show = clientFn('__turnClockShouldShow');
  const mine = { gameMode: 'smokingBreak', started: true, isYourTurn: true, phase: 'draw', turnDeadline: Date.now() + 17000 };
  assert.strictEqual(ready(mine, false), true);
  assert.strictEqual(ready(mine, true), false, 'bot replay / deal still running');
  assert.strictEqual(ready({ ...mine, isYourTurn: false }, false), false);
  assert.strictEqual(show(mine, true), false, 'do not tick while bots are playing on screen');
  assert.strictEqual(show(mine, false), true);
  assert.strictEqual(show({ ...mine, isYourTurn: false, turnDeadline: Date.now() + 12000 }, false), true, 'other human turn after replay');
  assert.strictEqual(show({ ...mine, turnDeadline: null }, false), false);
  assert.match(APP, /clockReady=1/);
  assert.match(APP, /maybeArmTurnClock/);
});

test('time-up chime fires for the local player only, not on reconnect, and mute stays silent', () => {
  const timeout = { seat: 0, at: 10, key: '0:10:k' };
  const prev = { code: 'MESA', gameMode: 'smokingBreak', lastTurnTimeout: null };
  const mine = { code: 'MESA', gameMode: 'smokingBreak', lastTurnTimeout: timeout };
  assert.strictEqual(S.shouldTimeUpChime(prev, mine, { mySeat: 0 }), true);
  assert.strictEqual(S.shouldTimeUpChime(prev, mine, { mySeat: 1 }), false, 'another player timed out');
  assert.strictEqual(S.shouldTimeUpChime(prev, { ...mine, lastTurnTimeout: { seat: 2, at: 10, key: '2:10:k' } }, { mySeat: 0 }), false, 'bot timeout');
  assert.strictEqual(S.shouldTimeUpChime(null, mine, { mySeat: 0 }), false, 'fresh tab');
  assert.strictEqual(S.shouldTimeUpChime(prev, mine, { mySeat: 0, snap: true }), false, 'reconnect snap');
  assert.strictEqual(S.shouldTimeUpChime(mine, mine, { mySeat: 0 }), false, 'same timeout re-poll');
  assert.strictEqual(S.shouldTimeUpChime(prev, mine, { mySeat: 0, seenKey: timeout.key }), false, 'already chimed this key');
  assert.ok(S.NAMES.includes('timeup'));
  assert.match(APP, /playSound\('timeup'\)/);
  assert.match(APP, /shouldTimeUpChime/);

  const store = {};
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  try {
    S.setMuted(true);
    assert.strictEqual(S.play('timeup'), false, 'mute blocks the time-up chime');
    S.setMuted(false);
  } finally {
    delete globalThis.localStorage;
  }
});

test('server records lastTurnTimeout for the seat whose clock expired', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const host = await signedIn(base, 'sb30-to@x.co', 'Timesb');
  grantPass(host.id);
  const created = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Timesb', lobbyToken: host.token, gameMode: 'smokingBreak', countdownMs: 1,
  }, host.cookie);
  const guest = await H.api(base, 'POST', '/api/room/join', { code: created.json.code, name: 'Timeg' });
  await H.api(base, 'POST', '/api/room/start', { code: created.json.code, seat: created.json.seatId });
  const room = rooms.get(created.json.code);
  let view = (await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${created.json.seatId}`)).json;
  const seat = view.isYourTurn ? created.json.seatId : guest.json.seatId;
  const other = seat === created.json.seatId ? guest.json.seatId : created.json.seatId;
  view = (await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${seat}&clockReady=1`)).json;
  const timedSeat = view.turnSeat;
  room.turnDeadline = Date.now() - 1;
  const after = (await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${seat}`)).json;
  assert.ok(after.lastTurnTimeout, JSON.stringify(after.lastTurnTimeout));
  assert.strictEqual(after.lastTurnTimeout.seat, timedSeat);
  const otherView = (await H.api(base, 'GET', `/api/state?code=${created.json.code}&seat=${other}`)).json;
  assert.strictEqual(otherView.lastTurnTimeout.seat, timedSeat);
  assert.strictEqual(S.shouldTimeUpChime(view, after, { mySeat: timedSeat }), true);
  const otherSeat = otherView.opponents.find((o) => o.isYou).seat;
  assert.strictEqual(S.shouldTimeUpChime(view, otherView, { mySeat: otherSeat }), false);
}));
