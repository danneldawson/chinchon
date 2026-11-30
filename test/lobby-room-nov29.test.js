'use strict';
// Waiting room engine (Nov 29, 2026, Dannel): seat cards, ready-up, join
// notices and quick reactions. Pure helpers in src/lobby-room.js.

const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/lobby-room');

function room(extra = {}) {
  return {
    hostId: 'h', started: false,
    players: [
      { id: 'h', name: 'Dannel', seat: 0, isBot: false },
      { id: 'g', name: 'Grisel', seat: 1, isBot: false },
    ],
    ...extra,
  };
}

test('all ready needs every seated human, and at least two of them', () => {
  const r = room();
  assert.strictEqual(L.allHumansReady(r), false);
  L.setReady(r, r.players[0], true);
  assert.strictEqual(L.allHumansReady(r), false, 'one of two is not all');
  const res = L.setReady(r, r.players[1], true);
  assert.strictEqual(res.allReady, true);
  L.setReady(r, r.players[1], false);
  assert.strictEqual(L.allHumansReady(r), false, 'un-ready takes it back');
  const alone = { hostId: 'h', players: [{ id: 'h', name: 'Solo', seat: 0, ready: true }] };
  assert.strictEqual(L.allHumansReady(alone), false, 'a lone host never starts by readying');
});

test('bots count as ready; spectators are not waited on', () => {
  const r = room();
  r.players.push({ id: 'b', name: 'Abuela.Bot', seat: 2, isBot: true });
  r.players.push({ id: 's', name: 'Watcher', seat: 3, isBot: false, spectator: true });
  L.setReady(r, r.players[0], true);
  L.setReady(r, r.players[1], true);
  assert.strictEqual(L.allHumansReady(r), true);
  const cards = L.seatCards(r, 'g');
  assert.strictEqual(cards.find((c) => c.isBot).ready, true);
  assert.deepStrictEqual(L.setReady(r, r.players[2], true).status, 403, 'a bot cannot post ready');
  assert.deepStrictEqual(L.setReady(r, r.players[3], true).status, 403, 'a spectator cannot ready');
});

test('ready is refused once the game has started', () => {
  const r = room({ started: true });
  assert.strictEqual(L.setReady(r, r.players[0], true).status, 400);
});

test('seat cards show level and XP only when the seat has them', () => {
  const r = room();
  r.players[0].level = 2; r.players[0].xp = 2250;
  const [host, guest] = L.seatCards(r, 'g');
  assert.strictEqual(host.level, 2);
  assert.strictEqual(host.xp, 2250);
  assert.strictEqual(host.xpPct, 25, 'level every 1,000 XP');
  assert.strictEqual(host.isHost, true);
  assert.ok(!('level' in guest) && !('xp' in guest) && !('xpPct' in guest), 'guests show neither');
  assert.strictEqual(guest.isYou, true);
  r.players[1].xp = 40; r.players[1].xpIntoLevel = 40; r.players[1].xpForLevel = 160;
  assert.strictEqual(L.seatCards(r, 'g')[1].xpPct, 25, 'accounts can send their own level span');
});

test('seat cards never carry ids or tokens', () => {
  const r = room();
  r.players[0].sessionToken = 'secret'; r.players[0].lobbyToken = 'lt';
  const json = JSON.stringify(L.waitingRoomView(r, 'g'));
  assert.ok(!json.includes('secret') && !json.includes('"lt"') && !json.includes('"id"'));
});

test('join notices are kept a few seconds, then dropped', () => {
  const r = room();
  L.noteJoin(r, r.players[1], 1000);
  let v = L.waitingRoomView(r, 'h', 2000);
  assert.deepStrictEqual(v.joinNotices.map((n) => n.name), ['Grisel']);
  assert.ok(v.joinNotices[0].seq > 0);
  v = L.waitingRoomView(r, 'h', 1000 + L.JOIN_NOTICE_MS + 1);
  assert.deepStrictEqual(v.joinNotices, []);
  L.noteJoin({ ...r, started: true }, r.players[1], 1000);
});

test('reactions: preset ids only, one per 2s per player', () => {
  const r = room();
  assert.strictEqual(L.addReaction(r, r.players[0], 'free text here', 0).status, 400);
  assert.strictEqual(L.addReaction(r, r.players[0], '<b>', 0).status, 400);
  const ok = L.addReaction(r, r.players[0], 'vamos', 10000);
  assert.strictEqual(ok.ok, true);
  const fast = L.addReaction(r, r.players[0], 'ole', 11000);
  assert.strictEqual(fast.status, 429);
  assert.ok(fast.retryInMs > 0 && fast.retryInMs <= 2000);
  assert.strictEqual(L.addReaction(r, r.players[1], 'heart', 11000).ok, true, 'the limit is per player');
  assert.strictEqual(L.addReaction(r, r.players[0], 'ole', 12000).ok, true, 'after 2s it is allowed again');
  const v = L.waitingRoomView(r, 'g', 12500);
  assert.deepStrictEqual(v.reactions.map((x) => [x.seat, x.id]), [[0, 'vamos'], [1, 'heart'], [0, 'ole']]);
  assert.deepStrictEqual(L.waitingRoomView(r, 'g', 12000 + L.REACTION_SHOW_MS + 1).reactions, []);
  assert.strictEqual(L.addReaction(r, { id: 'b', isBot: true, seat: 2 }, 'ole', 20000).status, 403);
});

test('the reaction list is the agreed presets', () => {
  for (const id of ['vamos', 'suerte', 'ole', 'laugh', 'heart']) assert.ok(L.REACTIONS.includes(id), id);
});
