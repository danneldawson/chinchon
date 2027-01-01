'use strict';

// R67 (29 Dec 2026): Smoking Break timeout must not throw a wild, and a
// discard-phase timeout auto-closes when the 8-card hand can legally close.
// Room PUMP: seat 0 drew 1-Oros-0 and was arranging a close when the clock
// discarded the wild.

delete process.env.CHINCHON_COINS;

const { test } = require('node:test');
const assert = require('node:assert');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');
const modes = require('../src/game-modes');
const { isWild } = require('../src/cards');
const { canClose } = require('../src/scoring');
const {
  startRound, timeoutDiscardChoice, timeoutCloseChoice, timeoutDiscardPlay, closeOptions,
} = require('../src/turn');

const c = (rank, suit, deckId = 0) => ({ rank, suit, deckId, id: `${rank}-${suit}-${deckId}` });

// Exact PUMP seat-0 hand after drawing the wild from stock.
const PUMP8 = () => [
  c(7, 'Espadas', 1), c(2, 'Oros', 0), c(3, 'Oros', 1), c(7, 'Oros', 0),
  c(2, 'Espadas', 1), c(7, 'Copas', 1), c(7, 'Espadas', 0), c(1, 'Oros', 0),
];

const NO_CLOSE_WILD8 = () => [
  c(12, 'Espadas', 0), c(11, 'Copas', 0), c(10, 'Bastos', 0), c(6, 'Oros', 0),
  c(5, 'Espadas', 0), c(4, 'Copas', 0), c(3, 'Bastos', 0), c(1, 'Oros', 0),
];

function discardState(hand, mode, lastDrawn) {
  const state = startRound(2);
  state.gameMode = mode;
  state.turn = 0;
  state.phase = 'discard';
  state.hands[0] = hand.map((card) => ({ ...card }));
  state.lastDrawn = lastDrawn ? state.hands[0].find((card) => card.id === lastDrawn.id) : null;
  return state;
}

function grantPass(accountId) {
  _internals.coinsRef().savePass({
    accountId,
    customerId: 'cus_sb_to_' + accountId,
    subscriptionId: 'sub_sb_to_' + accountId,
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

async function twoHumanRoom(base, gameMode) {
  const stamp = String(Date.now()).slice(-5);
  const host = await signedIn(base, `sb-r67-${String(gameMode).toLowerCase()}-${stamp}@x.co`, 'R67h' + stamp);
  if (gameMode === 'smokingBreak') grantPass(host.id);
  const created = await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: host.name || 'R67h', lobbyToken: host.token, gameMode, countdownMs: 1,
  }, host.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  const guest = await H.api(base, 'POST', '/api/room/join', { code: created.json.code, name: 'R67g' + stamp });
  assert.strictEqual(guest.status, 200, JSON.stringify(guest.json));
  const started = await H.api(base, 'POST', '/api/room/start', { code: created.json.code, seat: created.json.seatId });
  assert.strictEqual(started.status, 200, JSON.stringify(started.json));
  return { code: created.json.code, a: created.json.seatId, b: guest.json.seatId };
}

test('PUMP hand + drawn wild: timeout keeps the wild and closes legally', () => {
  const wild = c(1, 'Oros', 0);
  const state = discardState(PUMP8(), 'smokingBreak', wild);
  assert.ok(closeOptions(state).length > 0, 'PUMP hand can close');
  const choice = timeoutCloseChoice(state);
  assert.ok(choice, 'timeout finds a close');
  assert.notStrictEqual(choice.discard.id, wild.id, 'best close does not throw the wild');
  const kept = PUMP8().filter((card) => card.id !== choice.discard.id);
  assert.ok(canClose(kept, 100, 'smokingBreak').ok, 'R47: score does not block the close');
  assert.ok(!timeoutDiscardChoice(state) || !isWild(timeoutDiscardChoice(state)));

  const play = timeoutDiscardPlay(state);
  assert.strictEqual(play.ok, true);
  assert.strictEqual(play.closed, true);
  assert.notStrictEqual(play.card.id, wild.id);
  assert.strictEqual(state.phase, 'closed');
  assert.ok(state.hands[0].some((card) => card.id === wild.id), 'wild stays in the kept hand');
  assert.ok(!state.discard.some((card) => card.id === wild.id), 'wild is not on the discard pile');
  assert.ok(!play.falseClose);
});

test('cannot-close hand + drawn wild: timeout discards a non-wild card', () => {
  const wild = c(1, 'Oros', 0);
  const state = discardState(NO_CLOSE_WILD8(), 'smokingBreak', wild);
  assert.strictEqual(closeOptions(state).length, 0);
  assert.strictEqual(timeoutCloseChoice(state), null);
  const pick = timeoutDiscardChoice(state);
  assert.ok(pick);
  assert.strictEqual(isWild(pick), false);
  assert.notStrictEqual(pick.id, wild.id);

  const play = timeoutDiscardPlay(state);
  assert.strictEqual(play.ok, true);
  assert.ok(!play.closed);
  assert.strictEqual(isWild(play.card), false);
  assert.strictEqual(state.phase, 'draw');
  assert.ok(state.hands[0].some((card) => card.id === wild.id));
  assert.ok(!state.discard.some((card) => card.id === wild.id));
});

test('timeout discard prefers lastDrawn only when leftover points tie', () => {
  const last = c(5, 'Copas', 0);
  const other = c(5, 'Espadas', 0);
  const high = c(12, 'Bastos', 0);
  const state = {
    turn: 0,
    phase: 'discard',
    lastDrawn: last,
    hands: [[c(2, 'Oros', 1), last, other, high]],
    gameMode: 'smokingBreak',
  };
  // 2+5+5 leftover if 12 is thrown; throwing a 5 leaves 2+5+12. Throw 12.
  assert.strictEqual(timeoutDiscardChoice(state).id, high.id);

  const tie = {
    turn: 0,
    phase: 'discard',
    lastDrawn: last,
    hands: [[c(4, 'Bastos', 0), last, other]],
    gameMode: 'smokingBreak',
  };
  // Throwing either 5 leaves leftover 9; lastDrawn wins the tie.
  assert.strictEqual(timeoutDiscardChoice(tie).id, last.id);
});

test('Minus 10 leftover-only hand does not auto-close on timeout', () => {
  const leftover8 = [
    c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
    c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
    c(2, 'Bastos'), c(12, 'Espadas'),
  ];
  const state = discardState(leftover8, 'minus10', leftover8[7]);
  assert.strictEqual(timeoutCloseChoice(state), null, 'Minus 10 needs a clean close');
  const play = timeoutDiscardPlay(state);
  assert.strictEqual(play.ok, true);
  assert.ok(!play.closed);
  assert.ok(!play.falseClose);
});

test('Chinchon mode timeout closes only a 7-card Chinchon', () => {
  const chin8 = [
    c(1, 'Bastos'), c(2, 'Bastos'), c(3, 'Bastos'), c(4, 'Bastos'),
    c(5, 'Bastos'), c(6, 'Bastos'), c(7, 'Bastos'), c(12, 'Copas'),
  ];
  const state = discardState(chin8, 'chinchon', chin8[7]);
  const choice = timeoutCloseChoice(state);
  assert.ok(choice);
  assert.strictEqual(choice.reason, 'chinchon');
  const play = timeoutDiscardPlay(state);
  assert.strictEqual(play.closed, true);
  assert.strictEqual(play.card.id, '12-Copas-0');
});

test('HTTP: PUMP discard timeout auto-closes and does not put the wild on discard', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const g = await twoHumanRoom(base, 'smokingBreak');
  const room = rooms.get(g.code);
  const viewOf = async (seat, ready) => (await H.api(base, 'GET', `/api/state?code=${g.code}&seat=${seat}${ready ? '&clockReady=1' : ''}`)).json;

  let view = await viewOf(g.a, true);
  if (!view.isYourTurn) view = await viewOf(g.b, true);
  const actor = view.turnSeat === 0 ? g.a : g.b;
  if (view.phase === 'draw') {
    const drawn = await H.api(base, 'POST', '/api/draw', { code: g.code, seat: actor, from: 'stock' });
    assert.strictEqual(drawn.status, 200, JSON.stringify(drawn.json));
  }
  const seat = room.players.findIndex((p) => p.id === actor);
  const pump = PUMP8();
  room.state.turn = seat;
  room.state.phase = 'discard';
  room.state.hands[seat] = pump;
  room.state.lastDrawn = pump.find((card) => card.id === '1-Oros-0');
  await viewOf(actor, true);
  room.turnDeadline = Date.now() - 1;
  const after = await viewOf(actor);
  assert.ok(after.phase === 'layoff' || after.phase === 'closed' || after.phase === 'roundEnd', JSON.stringify({ phase: after.phase }));
  assert.ok(!room.state.discard.some((card) => card.id === '1-Oros-0'), 'wild was not discarded');
  assert.ok(room.state.hands[seat].some((card) => card.id === '1-Oros-0'), 'wild stays in the closer hand');
  const top = room.state.discard[room.state.discard.length - 1];
  assert.ok(top && top.id !== '1-Oros-0');
}));

test('HTTP: discard timeout with a drawn wild and no close throws a non-wild', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const g = await twoHumanRoom(base, 'smokingBreak');
  const room = rooms.get(g.code);
  const viewOf = async (seat, ready) => (await H.api(base, 'GET', `/api/state?code=${g.code}&seat=${seat}${ready ? '&clockReady=1' : ''}`)).json;

  let view = await viewOf(g.a, true);
  if (!view.isYourTurn) view = await viewOf(g.b, true);
  const actor = view.turnSeat === 0 ? g.a : g.b;
  if (view.phase === 'draw') {
    await H.api(base, 'POST', '/api/draw', { code: g.code, seat: actor, from: 'stock' });
  }
  const seat = room.players.findIndex((p) => p.id === actor);
  const hand = NO_CLOSE_WILD8();
  room.state.turn = seat;
  room.state.phase = 'discard';
  room.state.hands[seat] = hand;
  room.state.lastDrawn = hand.find((card) => card.id === '1-Oros-0');
  await viewOf(actor, true);
  room.turnDeadline = Date.now() - 1;
  const after = await viewOf(actor);
  assert.strictEqual(after.phase, 'draw');
  const top = room.state.discard[room.state.discard.length - 1];
  assert.ok(top);
  assert.strictEqual(isWild(top), false);
  assert.ok(room.state.hands[seat].some((card) => card.id === '1-Oros-0'));
}));

test('HTTP: draw-phase timeout still draws from stock and throws that drawn card', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const g = await twoHumanRoom(base, 'smokingBreak');
  const room = rooms.get(g.code);
  const viewOf = async (seat, ready) => (await H.api(base, 'GET', `/api/state?code=${g.code}&seat=${seat}${ready ? '&clockReady=1' : ''}`)).json;

  let view = await viewOf(g.a, true);
  if (!view.isYourTurn) view = await viewOf(g.b, true);
  const actor = view.turnSeat === 0 ? g.a : g.b;
  view = await viewOf(actor, true);
  assert.strictEqual(view.phase, 'draw');
  const stockTop = room.state.stock[room.state.stock.length - 1];
  room.turnDeadline = Date.now() - 1;
  const after = await viewOf(actor);
  assert.strictEqual(after.phase, 'draw');
  assert.notStrictEqual(after.turnSeat, view.turnSeat);
  const top = room.state.discard[room.state.discard.length - 1];
  assert.strictEqual(top.id, stockTop.id, 'draw timeout still discards the card just drawn');
  assert.strictEqual((await viewOf(actor)).yourHand.length, 7);
}));

test('HTTP: close-intent grants one extra clock window before timeout plays', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const g = await twoHumanRoom(base, 'smokingBreak');
  const room = rooms.get(g.code);
  const viewOf = async (seat, ready) => (await H.api(base, 'GET', `/api/state?code=${g.code}&seat=${seat}${ready ? '&clockReady=1' : ''}`)).json;

  let view = await viewOf(g.a, true);
  if (!view.isYourTurn) view = await viewOf(g.b, true);
  const actor = view.turnSeat === 0 ? g.a : g.b;
  if (view.phase === 'draw') {
    await H.api(base, 'POST', '/api/draw', { code: g.code, seat: actor, from: 'stock' });
  }
  const seat = room.players.findIndex((p) => p.id === actor);
  const pump = PUMP8();
  room.state.turn = seat;
  room.state.phase = 'discard';
  room.state.hands[seat] = pump;
  room.state.lastDrawn = pump.find((card) => card.id === '1-Oros-0');
  const intent = await H.api(base, 'POST', '/api/close-intent', { code: g.code, seat: actor, closing: true });
  assert.strictEqual(intent.status, 200, JSON.stringify(intent.json));
  await viewOf(actor, true);
  const firstDeadline = room.turnDeadline;
  room.turnDeadline = Date.now() - 1;
  const stillClosing = await viewOf(actor);
  assert.strictEqual(stillClosing.phase, 'discard', 'first expiry extends the clock while Closing…');
  assert.ok(room.turnDeadline > Date.now());
  assert.ok(room.turnClockCloseGraceUsed);
  assert.ok(room.state.hands[seat].some((card) => card.id === '1-Oros-0'));
  room.turnDeadline = Date.now() - 1;
  const afterGrace = await viewOf(actor);
  assert.ok(afterGrace.phase === 'layoff' || afterGrace.phase === 'closed', JSON.stringify({ phase: afterGrace.phase, firstDeadline }));
  assert.ok(!room.state.discard.some((card) => card.id === '1-Oros-0'));
}));

test('Classic rooms have no turn clock, so timeout auto-play does not run', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const g = await twoHumanRoom(base, 'classic');
  const room = rooms.get(g.code);
  const viewOf = async (seat) => (await H.api(base, 'GET', `/api/state?code=${g.code}&seat=${seat}&clockReady=1`)).json;
  let view = await viewOf(g.a);
  if (!view.isYourTurn) view = await viewOf(g.b);
  assert.strictEqual(view.turnDeadline, null);
  assert.strictEqual(view.turnSeconds, null);
  assert.strictEqual(modes.hasTurnClock('classic'), false);
  const phase = room.state.phase;
  const turn = room.state.turn;
  room.turnDeadline = Date.now() - 1;
  _internals.expireTurnClock(room, Date.now());
  assert.strictEqual(room.state.phase, phase);
  assert.strictEqual(room.state.turn, turn);
}));
