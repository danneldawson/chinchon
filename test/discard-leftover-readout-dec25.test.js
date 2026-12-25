'use strict';

// Dec 25, 2026: on an 8-card discard turn the leftover readout used to sum
// deadwood across all 8 cards, so a closeable Room PIER hand showed leftover
// 13. The readout now shows the best leftover after throwing one card.

const test = require('node:test');
const assert = require('node:assert');
const { bestSplit, readoutDeadwood, canClose } = require('../src/scoring');
const { createServer } = require('../server');
require('../src/host-limits').canMoreBots = () => true;

const card = (rank, suit, deckId = 0) => ({ rank, suit, deckId, id: `${rank}-${suit}-${deckId}` });

// Room PIER: two sets (4s and 6s) plus leftover 3 and 10.
const PIER8 = [
  card(4, 'Espadas'), card(4, 'Oros'), card(4, 'Copas'),
  card(6, 'Bastos', 0), card(6, 'Bastos', 1), card(6, 'Copas'),
  card(3, 'Oros'), card(10, 'Copas'),
];
const PIER_IDS = PIER8.map((c) => c.id);

const CLEAN8 = [
  card(5, 'Copas'), card(6, 'Copas'), card(7, 'Copas'), card(10, 'Copas'),
  card(11, 'Oros'), card(11, 'Espadas'), card(11, 'Bastos'),
  card(12, 'Espadas'),
];

test('Room PIER 8-card hand: 8-card split is leftover 13, best post-discard leftover is 3', () => {
  assert.strictEqual(bestSplit(PIER8).deadwood, 13, 'counting the card still to throw inflates leftover');
  assert.strictEqual(readoutDeadwood(PIER8), 3);
  const kept = PIER8.filter((c) => c.id !== '10-Copas-0');
  assert.strictEqual(canClose(kept).ok, true);
  assert.strictEqual(canClose(kept).score, 3);
});

test('8-card readout is 0 when the best seven kept cards all meld', () => {
  assert.strictEqual(readoutDeadwood(CLEAN8), 0);
  const kept = CLEAN8.filter((c) => c.id !== '12-Espadas-0');
  assert.strictEqual(canClose(kept).ok, true);
  assert.strictEqual(canClose(kept).score, -10);
});

test('7-card readout stays the current leftover, not a post-discard value', () => {
  const seven = PIER8.filter((c) => c.id !== '10-Copas-0');
  assert.strictEqual(readoutDeadwood(seven), 3);
  assert.strictEqual(readoutDeadwood(seven), bestSplit(seven).deadwood);
});

let server;
let base;
const api = (method, p, body) => fetch(base + p, {
  method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
}).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
const state = (code, seat) => api('GET', `/api/state?code=${code}&seat=${seat}`).then((r) => r.json);

test.before(async () => {
  process.env.CHINCHON_TEST_HOOKS = '1';
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { delete process.env.CHINCHON_TEST_HOOKS; if (server) server.close(); });

async function discardTurn() {
  const { json: created } = await api('POST', '/api/room/new', { mode: 'multi', name: 'Dan' });
  const joined = await api('POST', '/api/room/join', { code: created.code, name: 'Ana' });
  await api('POST', '/api/room/start', { code: created.code, seat: created.seatId });
  const seats = [created.seatId, joined.json.seatId];
  for (const s of seats) {
    const v = await state(created.code, s);
    if (v.isYourTurn && v.phase === 'draw') {
      await api('POST', '/api/draw', { code: created.code, seat: s, from: 'stock' });
      return { code: created.code, me: s };
    }
  }
  throw new Error('nobody on discard');
}

test('HTTP: Room PIER discard view reports leftover 3 and canClose', async () => {
  const { code, me } = await discardTurn();
  const rig = await api('POST', '/api/test/rig', { code, seat: me, cardIds: PIER_IDS });
  assert.strictEqual(rig.status, 200, JSON.stringify(rig.json));
  const v = await state(code, me);
  assert.strictEqual(v.yourHand.length, 8);
  assert.strictEqual(v.canClose, true);
  assert.strictEqual(v.yourDeadwood, 3, 'readout matches the leftover after throwing the 10');
});
