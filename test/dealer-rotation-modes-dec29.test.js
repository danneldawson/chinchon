'use strict';

// 29 Dec 2026 (Dannel, Smoking Break, room PUMP): "I was always the first.
// It never switched to alternate the person who was the hand."
// R12: the deal moves one seat left after every round, and the player after
// the dealer (the mano) starts. Within a match that already happened; a
// rematch called startRound() with no dealer, so seat 0 led every new game.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const turn = require('../src/turn');
const modes = require('../src/game-modes');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');
require('../src/host-limits').canMoreBots = () => true;

const ALL_MODES = [
  modes.CLASSIC,
  modes.MINUS10,
  modes.CHINCHON,
  modes.ONE_KILLER_ROUND,
  modes.SMOKING_BREAK,
];

function manoOf(state) {
  const n = state.hands.length;
  const active = state.active || Array.from({ length: n }, (_, i) => i);
  for (let step = 1; step <= n; step++) {
    const seat = (state.dealer + step) % n;
    if (active.includes(seat)) return seat;
  }
  return state.dealer;
}

function firstDrawSeat(room, sinceSeq) {
  const step = (room.steps || []).find((s) => s.seq > sinceSeq && s.type === 'draw');
  return step ? step.seat : manoOf(room.state);
}

test('startNextRound rotates the mano each round in every mode', () => {
  for (const mode of ALL_MODES) {
    let r = turn.startRound(4, Math.random);
    r.gameMode = mode;
    const manos = [manoOf(r)];
    const dealers = [r.dealer];
    for (let i = 0; i < 4; i++) {
      r = turn.startNextRound(r, 4, Math.random, [0, 1, 2, 3]);
      assert.strictEqual(r.gameMode, mode);
      manos.push(manoOf(r));
      dealers.push(r.dealer);
    }
    assert.deepStrictEqual(dealers, [3, 0, 1, 2, 3], mode + ' dealer');
    assert.deepStrictEqual(manos, [0, 1, 2, 3, 0], mode + ' mano');
  }
});

test('startNextRound skips eliminated seats for dealer and mano', () => {
  const r0 = turn.startRound(4, Math.random, 0); // dealer 0, seat 1 starts
  r0.gameMode = modes.SMOKING_BREAK;
  const r1 = turn.startNextRound(r0, 4, Math.random, [0, 2, 3]); // seat 1 out
  assert.strictEqual(r1.dealer, 2);
  assert.strictEqual(manoOf(r1), 3);
  assert.deepStrictEqual(r1.hands[1], []);
  const r2 = turn.startNextRound(r1, 4, Math.random, [0, 2, 3]);
  assert.strictEqual(r2.dealer, 3);
  assert.strictEqual(manoOf(r2), 0);
});

test('startMatchRound keeps the default first deal, then rotates a rematch', () => {
  const first = turn.startMatchRound(4, Math.random, null);
  assert.strictEqual(first.dealer, 3);
  assert.strictEqual(manoOf(first), 0);
  const rematch = turn.startMatchRound(4, Math.random, first);
  assert.strictEqual(rematch.dealer, 0);
  assert.strictEqual(manoOf(rematch), 1, 'rematch does not always start seat 0');
  const again = turn.startMatchRound(4, Math.random, rematch);
  assert.strictEqual(manoOf(again), 2);
});

test('server maybeRedeal rotates the opening seat in Smoking Break and the other modes', () => {
  for (const mode of ALL_MODES) {
    rooms.clear();
    const room = _internals.createRoom({ mode: 'solo', bots: 3, name: 'Dannel', gameMode: mode });
    const manos = [manoOf(room.state)];
    assert.strictEqual(room.state.dealer, 3);
    assert.strictEqual(manos[0], 0);
    for (let i = 0; i < 4; i++) {
      const since = room.stepSeq || 0;
      room.state.phase = 'over';
      _internals.maybeRedeal(room);
      const mano = manoOf(room.state);
      manos.push(mano);
      if (mano !== 0) {
        assert.strictEqual(firstDrawSeat(room, since), mano, mode + ' opening draw is the mano');
      }
    }
    assert.deepStrictEqual(manos, [0, 1, 2, 3, 0], mode + ' mano across rounds');
    rooms.clear();
  }
});

test('server maybeRedeal skips an eliminated seat in Smoking Break', () => {
  rooms.clear();
  const room = _internals.createRoom({ mode: 'solo', bots: 3, name: 'Dannel', gameMode: 'smokingBreak' });
  room.match.players[1].out = true;
  room.match.players[1].total = 51;
  room.state.dealer = 0;
  room.state.phase = 'over';
  _internals.maybeRedeal(room);
  assert.strictEqual(room.state.dealer, 2);
  assert.strictEqual(manoOf(room.state), 3);
  assert.strictEqual(room.state.hands[1].length, 0);
  assert.ok(!room.state.active.includes(1));
  rooms.clear();
});

test('Smoking Break turn clock expiry does not reset dealer or mano', () => {
  rooms.clear();
  const room = _internals.createRoom({ mode: 'solo', bots: 3, name: 'Dannel', gameMode: 'smokingBreak' });
  room.state.phase = 'over';
  _internals.maybeRedeal(room);
  assert.strictEqual(room.state.dealer, 0);
  assert.strictEqual(manoOf(room.state), 1);
  // After bots open, the human is to act; expiring a clock must not re-deal.
  const dealer = room.state.dealer;
  const mano = manoOf(room.state);
  room.state.turn = 0;
  room.state.phase = 'draw';
  room.turnDeadline = Date.now() - 1;
  _internals.expireTurnClock(room, Date.now());
  assert.strictEqual(room.state.dealer, dealer);
  assert.strictEqual(manoOf(room.state), mano);
  rooms.clear();
});

test('15s rematch rotates who starts versus the previous game', async () => {
  await H.withServer(createServer, async (base) => {
    rooms.clear();
    const room = _internals.createRoom({
      mode: 'solo', name: 'Dannel', bots: 3, gameMode: 'smokingBreak',
    });
    const seatId = room.players[0].id;
    assert.strictEqual(manoOf(room.state), 0, 'first game: seat 0 leads');
    const starts = [manoOf(room.state)];
    for (let g = 0; g < 3; g++) {
      room.match.gameOver = true;
      room.state.phase = 'over';
      const rematch = await H.api(base, 'POST', '/api/room/rematch', {
        code: room.code, seat: seatId,
      });
      assert.strictEqual(rematch.status, 200, JSON.stringify(rematch.json));
      room.pending.until = Date.now() - 1;
      const view = await H.api(base, 'GET', `/api/state?code=${room.code}&seat=${seatId}`);
      assert.strictEqual(view.status, 200);
      assert.ok(!view.json.pending, 'rematch started');
      starts.push(manoOf(room.state));
    }
    assert.deepStrictEqual(starts, [0, 1, 2, 3], 'each rematch moves the mano on');
    assert.ok(starts.some((s) => s !== 0), 'host is not always first');
    rooms.clear();
  });
});

test('Classic rematch also rotates the mano; One Killer Round rematch does too', async () => {
  await H.withServer(createServer, async (base) => {
    for (const gameMode of ['classic', 'oneKillerRound', 'minus10', 'chinchon']) {
      rooms.clear();
      const room = _internals.createRoom({
        mode: 'solo', name: 'Dannel', bots: 3, gameMode,
      });
      const seatId = room.players[0].id;
      const first = manoOf(room.state);
      room.match.gameOver = true;
      room.state.phase = 'over';
      await H.api(base, 'POST', '/api/room/rematch', { code: room.code, seat: seatId });
      room.pending.until = Date.now() - 1;
      await H.api(base, 'GET', `/api/state?code=${room.code}&seat=${seatId}`);
      assert.notStrictEqual(manoOf(room.state), first, gameMode + ' rematch moves the mano');
      rooms.clear();
    }
  });
});

test('two-human Smoking Break: next round starts the other seat, not always the host', () => {
  rooms.clear();
  const room = _internals.createRoom({ mode: 'multi', name: 'Host', countdownMs: 60000, gameMode: 'smokingBreak' });
  room.players.push({
    id: 'guest-seat', name: 'Guest', seat: 1, isBot: false, connected: true, lastSeen: Date.now(),
  });
  const matchMod = require('../src/match');
  room.match = matchMod.createMatch(['Host', 'Guest'], 'smokingBreak');
  room.state = turn.startRound(2);
  room.state.gameMode = 'smokingBreak';
  room.started = true;
  room.pending = null;
  const manos = [manoOf(room.state)];
  assert.strictEqual(room.state.turn, 0);
  for (let i = 0; i < 3; i++) {
    room.state.phase = 'over';
    _internals.maybeRedeal(room);
    manos.push(manoOf(room.state));
    assert.strictEqual(room.state.turn, manoOf(room.state), 'human mano still to act');
  }
  assert.deepStrictEqual(manos, [0, 1, 0, 1]);
  rooms.clear();
});
