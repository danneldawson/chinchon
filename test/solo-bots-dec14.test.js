'use strict';
// Dec 14, 2026 (Dannel): "change solo to be with one bot, and create a pack that
// plays solo with more bots ... up to seven bots, for two ninety-nine". R9 caps
// a table at 7 players, so the unlock 'more-bots' (300 coins, shop tab Extras)
// lets a player pick 1 to 6 bots. Solo without it is 1 bot. Coins off: no gate.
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
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

let k = 0;
const give = (accountId) => { k += 1; return coins().creditPurchase({ eventId: 'evt_sb_' + k, sessionId: 'cs_sb_' + k, paymentIntent: 'pi_sb_' + k, accountId, packId: 'coins-600', amountCents: 499 }); };
const run = (fn) => H.withServer(createServer, async (base) => { rooms.clear(); try { await fn(base); } finally { rooms.clear(); } });
const solo = (base, body, cookie) => H.api(base, 'POST', '/api/room/new', { mode: 'solo', ...body }, cookie);
const botsIn = (code) => rooms.get(code).players.filter((p) => p.isBot).length;

test('catalog: "Play solo with up to 6 bots" is a 300-coin unlock, EN and ES without accents', () => {
  const it = shop.item('more-bots');
  assert.deepStrictEqual([it.kind, it.price, it.en, it.es], ['unlock', 300, 'The Unpredictable Family', 'La Familia Impredecible']);
  assert.doesNotMatch(it.es, /[áéíóú]/);
});

test('limits: 1 bot free; 1 to 6 with the unlock; bad or missing means 1; never more than 6', () => {
  assert.strictEqual(HL.SOLO_MAX_BOTS, 6, '7 players at most (R9)');
  assert.deepStrictEqual([undefined, '', 0, -3, 'x', 1, 2, 6, 9].map((n) => HL.soloBotsFor(n, false)), [1, 1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepStrictEqual([undefined, 0, 1, 2, 6, 9].map((n) => HL.soloBotsFor(n, true)), [1, 1, 1, 2, 6, 6]);
  assert.strictEqual(HL.canMoreBots({ coinsOn: false }), true, 'coins off: no gate');
  assert.strictEqual(HL.canMoreBots({ coinsOn: true, owned: [] }), false);
  assert.strictEqual(HL.canMoreBots({ coinsOn: true, owned: ['more-bots'] }), true);
  assert.strictEqual(HL.canMoreBots({ coinsOn: true, full: true }), true);
});

test('server: a guest asking for 6 bots gets 1; a buyer of the unlock gets the number picked', () => run(async (base) => {
  const g = await solo(base, { name: 'Guesty', bots: 6 });
  assert.strictEqual(g.status, 200);
  assert.strictEqual(botsIn(g.json.code), 1);
  const a = await H.signUp(base, mailer, 'solo-sb@example.com', 'Soloplay');
  assert.strictEqual(botsIn((await solo(base, { name: 'x', bots: 4 }, a.cookie)).json.code), 1, 'not bought yet');
  give(a.id);
  const buy = await H.api(base, 'POST', '/api/shop/buy', { item: 'more-bots' }, a.cookie);
  assert.strictEqual(buy.status, 200, JSON.stringify(buy.json));
  assert.ok(buy.json.catalog.find((x) => x.id === 'more-bots').open);
  for (const n of [1, 4, 6]) {
    const r = await solo(base, { name: 'x', bots: n }, a.cookie);
    assert.strictEqual(botsIn(r.json.code), n);
    assert.strictEqual(rooms.get(r.json.code).started, true);
  }
  assert.strictEqual(botsIn((await solo(base, { name: 'x', bots: 7 }, a.cookie)).json.code), 6, 'capped at 6');
}));

test('page: the solo screen has a bots picker and points to the lobby shop; the shop note is bilingual', () => {
  assert.match(HTML, /<select id="solo-bots"><\/select>/);
  assert.match(HTML, /<span id="solo-bots-shop"[^>]*data-i18n="soloBotsMore"/);
  assert.doesNotMatch(HTML, /id="solo-bots-shop"[^>]*data-open-shop/);
  assert.match(APP, /soloBotsMore: 'More bots in the lobby shop'/);
  assert.match(APP, /soloBotsMore: 'Mas bots en la tienda del lobby'/);
  assert.match(APP, /shopMoreBotsNote: 'Advanced bots that learn with every game they play\. .*Free: solo with ChinOne\.Bot\.'/);
  assert.match(APP, /shopMoreBotsNote: 'Bots avanzados que aprenden con cada partida\. Nunca sabes que haran\. .*Gratis: solo con ChinOne\.Bot\.'/);
  assert.match(APP, /for \(let n = 1; n <= \(more \? 6 : 1\); n\+\+\)/);
});

// Dec 16, 2026 (Dannel): ChinOne.Bot is the free solo bot; the family comes with the pack.
test('solo without The Unpredictable Family plays ChinOne.Bot; with it, family bots', () => {
  const { _internals: I } = require('../server.js');
  const free = I.createRoom({ mode: 'solo', name: 'Ana', bots: 1, family: false });
  assert.deepStrictEqual(free.players.filter((p) => p.isBot).map((p) => p.name), ['ChinOne.Bot']);
  const fam = I.createRoom({ mode: 'solo', name: 'Ana', bots: 3, family: true });
  const names = fam.players.filter((p) => p.isBot).map((p) => p.name);
  assert.strictEqual(names.length, 3);
  assert.ok(!names.includes('ChinOne.Bot'));
  const { isBotName } = require('../src/family-bots');
  assert.ok(isBotName('ChinOne') && isBotName('AnaLorena.Bot') && isBotName('analorena'));
  assert.ok(!isBotName('Lorena'), 'the real tester keeps her name');
  const { rooms } = require('../server.js');
  rooms.delete(free.code); rooms.delete(fam.code);
});
