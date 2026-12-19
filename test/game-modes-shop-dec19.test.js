'use strict';
// Dec 19, 2026 (Dannel): Minus 10 and Chinchon are a 300-coin Extras pack.
// Classic stays free. Only the host needs the pack; joiners play free.
delete process.env.STRIPE_SECRET_KEY;
delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createServer, rooms, _internals } = require('../server');
const { mailer } = _internals;
const shop = require('../public/deck-levels.js');
const HL = require('../src/host-limits');
const H = require('./coins-helpers');
const coins = () => _internals.coinsRef();
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

let k = 0;
const give = (accountId) => {
  k += 1;
  return coins().creditPurchase({
    eventId: 'evt_gm_' + k, sessionId: 'cs_gm_' + k, paymentIntent: 'pi_gm_' + k,
    accountId, packId: 'coins-600', amountCents: 499,
  });
};
const run = (fn) => H.withServer(createServer, async (base) => { rooms.clear(); try { await fn(base); } finally { rooms.clear(); } });

test('catalog: Extra Game Modes is a 300-coin unlock, EN and ES without accents', () => {
  const it = shop.item('game-modes');
  assert.deepStrictEqual([it.kind, it.price, it.en, it.es], ['unlock', 300, 'Extra Game Modes', 'Modos de Juego']);
  assert.doesNotMatch(it.es, /[áéíóúÁÉÍÓÚüÜ]/);
  assert.match(APP, /shopGameModesNote: 'One-time unlock: Minus 10 and Chinchon. Classic stays free.'/);
  assert.match(APP, /shopGameModesNote: 'Se desbloquea una vez: Menos 10 y Chinchon. Clasico sigue gratis.'/);
  assert.doesNotMatch('Se desbloquea una vez: Menos 10 y Chinchon. Clasico sigue gratis.', /[áéíóúÁÉÍÓÚüÜ]/);
});

test('limits: Classic never needs the pack; coins off opens every mode', () => {
  assert.strictEqual(HL.modeNeedsUnlock('classic'), false);
  assert.strictEqual(HL.modeNeedsUnlock('minus10'), true);
  assert.strictEqual(HL.modeNeedsUnlock('chinchon'), true);
  assert.strictEqual(HL.canExtraModes({ coinsOn: false }), true);
  assert.strictEqual(HL.canExtraModes({ coinsOn: true, owned: [] }), false);
  assert.strictEqual(HL.canExtraModes({ coinsOn: true, owned: ['game-modes'] }), true);
  assert.strictEqual(HL.canExtraModes({ coinsOn: true, full: true }), true);
});

test('buying the pack grants the entitlement and deducts 300 coins', () => run(async (base) => {
  const a = await H.signUp(base, mailer, 'modes-buy@example.com', 'Modebuy');
  const poor = await H.api(base, 'POST', '/api/shop/buy', { item: 'game-modes' }, a.cookie);
  assert.deepStrictEqual([poor.status, poor.json.error, poor.json.need], [402, 'not-enough-coins', 300]);
  give(a.id);
  const before = coins().balance(a.id);
  const buy = await H.api(base, 'POST', '/api/shop/buy', { item: 'game-modes' }, a.cookie);
  assert.strictEqual(buy.status, 200, JSON.stringify(buy.json));
  assert.strictEqual(buy.json.balance, before - 300);
  assert.ok(buy.json.owned.includes('game-modes'));
  assert.ok(buy.json.catalog.find((x) => x.id === 'game-modes').open);
}));

test('non-owners cannot create Minus 10 or Chinchon; Classic stays free', () => run(async (base) => {
  const guestClassic = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Guestfree', gameMode: 'classic' });
  assert.strictEqual(guestClassic.status, 200);
  assert.strictEqual(rooms.get(guestClassic.json.code).gameMode, 'classic');

  for (const gameMode of ['minus10', 'chinchon']) {
    const guest = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Guest' + gameMode, gameMode });
    assert.strictEqual(guest.status, 403, gameMode);
    assert.strictEqual(guest.json.code, 'needs-game-modes');
    const priv = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Host' + gameMode, gameMode });
    assert.strictEqual(priv.status, 403, gameMode + ' private');
  }

  const u = await H.signUp(base, mailer, 'modes-lock@example.com', 'Modelock');
  const locked = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'x', gameMode: 'minus10' }, u.cookie);
  assert.strictEqual(locked.status, 403);
  const classic = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'x', gameMode: 'classic' }, u.cookie);
  assert.strictEqual(classic.status, 200);
}));

test('owners can create Minus 10 and Chinchon; a guest can join without the pack', () => run(async (base) => {
  const host = await H.signUp(base, mailer, 'modes-host@example.com', 'Modehost');
  give(host.id);
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/buy', { item: 'game-modes' }, host.cookie)).status, 200);

  const solo = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'x', gameMode: 'chinchon' }, host.cookie);
  assert.strictEqual(solo.status, 200, JSON.stringify(solo.json));
  assert.strictEqual(rooms.get(solo.json.code).gameMode, 'chinchon');

  const made = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'x', gameMode: 'minus10' }, host.cookie);
  assert.strictEqual(made.status, 200, JSON.stringify(made.json));
  assert.strictEqual(rooms.get(made.json.code).gameMode, 'minus10');
  const join = await H.api(base, 'POST', '/api/room/join', { code: made.json.code, name: 'Joiny' });
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  const view = await H.api(base, 'GET', `/api/state?code=${made.json.code}&seat=${join.json.seatId}`);
  assert.strictEqual(view.json.gameMode, 'minus10');
}));
