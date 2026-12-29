'use strict';

// Combined release of #130 #131 #133 #134: bot fill, default Stained Glass,
// legacy birra mapping, Smoking Break 17s clock, and 15s rematch.

process.env.CHINCHON_COINS = 'off';

const test = require('node:test');
const assert = require('node:assert');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');
const modes = require('../src/game-modes');

function fillLoneHost(opts) {
  const room = _internals.createRoom({
    mode: 'multi', name: 'Hosty', countdownMs: 60000, ...opts,
  });
  room.pending.until = Date.now() - 1;
  const view = _internals.serialize(room, room.players[0].id);
  return { room, view };
}

test('bot fill with no deck uses the default Stained Glass deck', () => {
  rooms.clear();
  const { room, view } = fillLoneHost({ gameMode: 'classic' });
  assert.ok(!view.gone);
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.cardDeck, 'stained-glass');
  assert.strictEqual(view.cardDeck, 'stained-glass');
  assert.strictEqual(room.players.find((p) => p.isBot).name, 'Wanape.Bot');
  rooms.delete(room.code);
});

test('legacy birra still maps to stained-glass on a bot-filled room', () => {
  rooms.clear();
  assert.strictEqual(_internals.cardDeckOf('birra'), 'stained-glass');
  const { room, view } = fillLoneHost({ gameMode: 'classic', deck: 'birra' });
  assert.ok(!view.gone);
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.cardDeck, 'stained-glass');
  assert.strictEqual(view.cardDeck, 'stained-glass');
  rooms.delete(room.code);
});

test('Smoking Break bot-filled rooms use the 17s clock', () => {
  rooms.clear();
  assert.strictEqual(modes.TURN_CLOCK_MS, 17000);
  assert.strictEqual(modes.TURN_SECONDS, 17);
  const { room, view } = fillLoneHost({ gameMode: 'smokingBreak' });
  assert.ok(!view.gone);
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.gameMode, 'smokingBreak');
  assert.strictEqual(view.turnSeconds, 17);
  const host = room.players[0];
  if (!view.isYourTurn) _internals.runBotTurns(room);
  const ready = _internals.serialize(room, host.id, null, { clockReady: true, seatId: host.id });
  assert.strictEqual(ready.turnSeconds, 17);
  if (ready.isYourTurn) {
    assert.ok(ready.turnDeadline > Date.now());
    assert.ok(ready.turnDeadline - Date.now() <= 17000 + 50);
  }
  rooms.delete(room.code);
});

test('rematch after a bot-filled game uses the 15s wait', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const created = (await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Rematchy', countdownMs: 60000,
  })).json;
  const room = rooms.get(created.code);
  room.pending.until = Date.now() - 1;
  const started = (await H.api(base, 'GET', `/api/state?code=${created.code}&seat=${created.seatId}`)).json;
  assert.strictEqual(started.started, true);
  assert.strictEqual(room.players.filter((p) => p.isBot).length, 1);
  assert.strictEqual(room.cardDeck, 'stained-glass');

  room.match.gameOver = true;
  const before = Date.now();
  const rematch = await H.api(base, 'POST', '/api/room/rematch', {
    code: created.code, seat: created.seatId,
  });
  assert.strictEqual(rematch.status, 200, JSON.stringify(rematch.json));
  assert.ok(rematch.json.pending, 'rematch opened a pending window');
  const ms = room.pending.until - before;
  assert.ok(ms > 14000 && ms <= 15000 + 1000, `rematch wait is ~15000ms, got ${ms}`);
  const state = (await H.api(base, 'GET', `/api/state?code=${created.code}&seat=${created.seatId}`)).json;
  assert.ok(state.pending);
  assert.strictEqual(state.pending.secondsLeft, 15);
  rooms.clear();
}));
