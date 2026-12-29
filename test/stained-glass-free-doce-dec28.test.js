'use strict';
// Dec 28, 2026 (Dannel): "Make stained glass free and the default" and
// "Make the Classic deck now called Doce". Internal deck id stays classic.
delete process.env.STRIPE_SECRET_KEY;
delete process.env.CHINCHON_COINS;
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createServer, rooms, _internals } = require('../server');
const shop = require('../public/deck-levels.js');
const modes = require('../src/game-modes.js');
const H = require('./coins-helpers');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const coins = () => _internals.coinsRef();

test('guest and new account default to stained-glass; a saved classic choice is kept', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const guestCoins = (await H.api(base, 'GET', '/api/coins')).json;
  assert.strictEqual(guestCoins.equipped.deck, 'stained-glass');
  assert.strictEqual(guestCoins.defaults.deck, 'stained-glass');
  assert.strictEqual(guestCoins.catalog.find((x) => x.id === 'stained-glass').free, true);
  assert.strictEqual(guestCoins.catalog.find((x) => x.id === 'stained-glass').open, true);
  assert.strictEqual(guestCoins.catalog.find((x) => x.id === 'stained-glass').price, 0);

  const guestRoom = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'GuestDeck' });
  assert.strictEqual(guestRoom.status, 200);
  assert.strictEqual(rooms.get(guestRoom.json.code).cardDeck, 'stained-glass');

  const u = await H.signUp(base, _internals.mailer, 'newdeck@x.co', 'Newdeck');
  const meCoins = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(meCoins.equipped.deck, 'stained-glass');
  const solo = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'x' }, u.cookie);
  assert.strictEqual(rooms.get(solo.json.code).cardDeck, 'stained-glass');

  assert.strictEqual((await H.api(base, 'POST', '/api/shop/equip', { kind: 'deck', item: 'classic' }, u.cookie)).status, 200);
  assert.strictEqual((await H.api(base, 'GET', '/api/coins', null, u.cookie)).json.equipped.deck, 'classic');
  const kept = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'x', deck: 'classic' }, u.cookie);
  assert.strictEqual(rooms.get(kept.json.code).cardDeck, 'classic');
}));

test('stained-glass is selectable with 0 coins at level 0, including guests', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const guest = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Hosty', visibility: 'private', deck: 'stained-glass' });
  assert.strictEqual(guest.status, 200);
  assert.strictEqual(rooms.get(guest.json.code).cardDeck, 'stained-glass');
  const host = rooms.get(guest.json.code).players[0];
  rooms.get(guest.json.code).pending.hold = true;
  assert.strictEqual((await H.api(base, 'POST', '/api/room/deck', { code: guest.json.code, seat: host.id, deck: 'classic' })).status, 200);
  assert.strictEqual((await H.api(base, 'POST', '/api/room/deck', { code: guest.json.code, seat: host.id, deck: 'stained-glass' })).status, 200);

  const u = await H.signUp(base, _internals.mailer, 'level0@x.co', 'Level0');
  assert.strictEqual(coins().balance(u.id), 200, 'welcome coins only; none spent');
  const me = (await H.api(base, 'GET', '/api/auth/me', null, u.cookie)).json;
  assert.strictEqual(me.account.level, 0);
  assert.ok(me.unlockedDecks.includes('stained-glass'));
  const made = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'x', visibility: 'private' }, u.cookie);
  const seat = rooms.get(made.json.code).players[0];
  rooms.get(made.json.code).pending.hold = true;
  assert.strictEqual((await H.api(base, 'POST', '/api/room/deck', { code: made.json.code, seat: seat.id, deck: 'stained-glass' })).status, 200);
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/equip', { kind: 'deck', item: 'stained-glass' }, u.cookie)).status, 200);
  assert.strictEqual(coins().balance(u.id), 200, 'selecting Stained Glass spends nothing');
}));

test('server falls back to stained-glass when no deck or an invalid deck is sent', () => {
  assert.strictEqual(_internals.DEFAULT_CARD_DECK, 'stained-glass');
  assert.strictEqual(_internals.cardDeckOf(undefined), 'stained-glass');
  assert.strictEqual(_internals.cardDeckOf('fournier'), 'stained-glass');
  assert.strictEqual(_internals.requestedDeckForNewHost(null, null), 'stained-glass');
  assert.strictEqual(_internals.requestedDeckForNewHost('nope', null), 'stained-glass');
  assert.strictEqual(_internals.requestedDeckForNewHost('birra', null), 'stained-glass');
  assert.strictEqual(_internals.requestedDeckForNewHost('classic', null), 'classic');
});

test('stained-glass cannot be purchased with coins or treated as a paid item', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'nobuy@x.co', 'Nobuy');
  const before = coins().balance(u.id);
  const buy = await H.api(base, 'POST', '/api/shop/buy', { item: 'stained-glass' }, u.cookie);
  assert.strictEqual(buy.status, 400);
  assert.strictEqual(buy.json.error, 'free-item');
  assert.strictEqual(coins().balance(u.id), before);
  assert.ok(!coins().owned(u.id).includes('stained-glass'), 'a free deck is not written as a purchase');
  const cat = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json.catalog.find((x) => x.id === 'stained-glass');
  assert.strictEqual(cat.price, 0);
  assert.strictEqual(cat.free, true);
  assert.strictEqual(cat.open, true);
  assert.strictEqual(shop.item('stained-glass').price, 0);
  assert.strictEqual(shop.item('birra').price, 200);
  assert.strictEqual(shop.item('hispania').price, 200);
  assert.strictEqual(shop.item('americana').price, 200);
}));

test('a player who already bought stained-glass keeps it on the ledger', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'kept@x.co', 'Keptsg');
  coins().spend(u.id, 200, ['stained-glass'], 'shop:stained-glass');
  assert.ok(coins().owned(u.id).includes('stained-glass'));
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  const item = c.catalog.find((x) => x.id === 'stained-glass');
  assert.strictEqual(item.open, true);
  assert.strictEqual(item.owned, true);
  assert.strictEqual(item.free, true);
  assert.ok(c.owned.includes('stained-glass'));
  assert.ok(coins().verify().ok);
}));

test('the classic deck displays as Doce in EN and ES; Classic Mode keeps its mode name', () => {
  assert.strictEqual(shop.item('classic').en, 'Doce');
  assert.strictEqual(shop.item('classic').es, 'Doce');
  assert.strictEqual(shop.item('classic').id, 'classic');
  assert.match(APP, /deckClassic: 'Doce'/);
  const en = APP.slice(APP.indexOf('const I18N') >= 0 ? APP.indexOf('const I18N') : 0);
  assert.ok(APP.includes("deckClassic: 'Doce'"));
  assert.strictEqual((APP.match(/deckClassic: 'Doce'/g) || []).length, 2);
  assert.doesNotMatch(APP, /deckClassic: 'Classic'/);
  assert.doesNotMatch(APP, /deckClassic: 'Clasica'/);
  assert.strictEqual(modes.labels('classic').en, 'Classic');
  assert.strictEqual(modes.labels('classic').es, 'Clasico');
  assert.match(APP, /modeClassic: 'Classic'/);
  assert.match(APP, /modeClassic: 'Clasico'/);
  assert.match(APP, /mode: 'Classic Mode'/);
  void en;
});

test('Stained Glass 1 de Oros stays the wild face', () => {
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'decks', 'stained-glass', '01-oros.webp')));
  assert.match(APP, /01-oros/);
  const src = APP.slice(APP.indexOf('function stainedGlassSrc'), APP.indexOf('function warmStainedGlass'));
  assert.match(src, /01-oros|nn \+ '-' \+ suit/);
});
