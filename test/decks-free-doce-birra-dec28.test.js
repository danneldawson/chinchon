'use strict';

// Dec 28, 2026 (Dannel): Stained Glass is free and the default; the Classic
// deck is shown as Doce (id classic); both are free; Birra is removed.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createServer, rooms, _internals } = require('../server');
const shop = require('../public/deck-levels.js');
const H = require('./coins-helpers');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const LEVELS = fs.readFileSync(path.join(__dirname, '..', 'public', 'deck-levels.js'), 'utf8');

test('Stained Glass and Doce are free; Hispania and Americana stay 200; Birra is gone', () => {
  assert.strictEqual(shop.item('stained-glass').price, 0);
  assert.strictEqual(shop.item('classic').price, 0);
  assert.strictEqual(shop.item('classic').en, 'Doce');
  assert.strictEqual(shop.item('classic').es, 'Doce');
  assert.strictEqual(shop.item('hispania').price, 200);
  assert.strictEqual(shop.item('americana').price, 200);
  assert.strictEqual(shop.item('birra'), null);
  assert.deepStrictEqual(shop.freeItems('deck'), ['stained-glass', 'classic']);
  assert.strictEqual(shop.DEFAULTS.deck, 'stained-glass');
  assert.doesNotMatch(LEVELS, /id: 'birra', kind: 'deck'/);
  assert.ok(!fs.existsSync(path.join(__dirname, '..', 'public', 'decks', 'birra')));
});

test('guest and new account default to stained-glass; both free decks unlock at level 0 with 0 coins', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const guest = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'GuestDeck' });
  assert.strictEqual(guest.status, 200);
  assert.strictEqual(rooms.get(guest.json.code).cardDeck, 'stained-glass');
  const guestView = await H.api(base, 'GET', `/api/state?code=${guest.json.code}&seat=${guest.json.seatId}`);
  assert.deepStrictEqual(guestView.json.unlockedDecks, ['stained-glass', 'classic']);

  const pickGuest = (deck) => H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'GuestPick', deck });
  assert.strictEqual(rooms.get((await pickGuest('stained-glass')).json.code).cardDeck, 'stained-glass');
  assert.strictEqual(rooms.get((await pickGuest('classic')).json.code).cardDeck, 'classic');

  const u = await H.signUp(base, _internals.mailer, 'newdeck@x.co', 'Newdeck');
  const me = (await H.api(base, 'GET', '/api/auth/me', null, u.cookie)).json;
  assert.strictEqual(me.account.level, 0);
  assert.deepStrictEqual(me.unlockedDecks, ['stained-glass', 'classic']);
  const coins = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(coins.equipped.deck, 'stained-glass');
  assert.ok(coins.catalog.find((x) => x.id === 'stained-glass').free);
  assert.ok(coins.catalog.find((x) => x.id === 'classic').free);
  assert.ok(!coins.catalog.some((x) => x.id === 'birra'));

  const solo = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'x' }, u.cookie);
  assert.strictEqual(rooms.get(solo.json.code).cardDeck, 'stained-glass');
}));

test('server falls back to stained-glass; birra is not accepted; stained-glass cannot be purchased', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const junk = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'JunkDeck', deck: 'fournier' });
  assert.strictEqual(rooms.get(junk.json.code).cardDeck, 'stained-glass');
  const legacy = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'LegacyBirra', deck: 'birra' });
  assert.strictEqual(legacy.status, 200);
  assert.strictEqual(rooms.get(legacy.json.code).cardDeck, 'stained-glass');

  const made = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'HostDeck' });
  const code = made.json.code;
  const host = rooms.get(code).players[0];
  rooms.get(code).pending.hold = true;
  const bad = await H.api(base, 'POST', '/api/room/deck', { code, seat: host.id, deck: 'birra' });
  assert.strictEqual(bad.status, 400);
  assert.strictEqual(bad.json.error, 'invalid deck');
  assert.strictEqual((await H.api(base, 'POST', '/api/room/deck', { code, seat: host.id, deck: 'classic' })).status, 200);
  assert.strictEqual((await H.api(base, 'POST', '/api/room/deck', { code, seat: host.id, deck: 'stained-glass' })).status, 200);

  const u = await H.signUp(base, _internals.mailer, 'buydeck@x.co', 'Buydeck');
  const buySg = await H.api(base, 'POST', '/api/shop/buy', { item: 'stained-glass' }, u.cookie);
  assert.strictEqual(buySg.status, 400);
  assert.strictEqual(buySg.json.error, 'free-item');
  const buyDoce = await H.api(base, 'POST', '/api/shop/buy', { item: 'classic' }, u.cookie);
  assert.strictEqual(buyDoce.json.error, 'free-item');
  const buyBirra = await H.api(base, 'POST', '/api/shop/buy', { item: 'birra' }, u.cookie);
  assert.strictEqual(buyBirra.status, 400);
  assert.strictEqual(buyBirra.json.error, 'unknown-item');
}));

test('a saved birra room restores as stained-glass; an explicit classic choice is kept', () => {
  rooms.clear();
  const glass = _internals.createRoom({ mode: 'multi', name: 'Glass', countdownMs: 60000, deck: 'stained-glass' });
  const doce = _internals.createRoom({ mode: 'multi', name: 'Doce', countdownMs: 60000, deck: 'classic' });
  const legacy = _internals.createRoom({ mode: 'multi', name: 'Legacy', countdownMs: 60000, deck: 'stained-glass' });
  legacy.cardDeck = 'birra';
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-deck28-')), 'rooms.json');
  assert.ok(_internals.saveRooms(file));
  rooms.clear();
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(_internals.loadRooms(file, raw.savedAt), 3);
  assert.strictEqual(rooms.get(glass.code).cardDeck, 'stained-glass');
  assert.strictEqual(rooms.get(doce.code).cardDeck, 'classic');
  assert.strictEqual(rooms.get(legacy.code).cardDeck, 'stained-glass');
});

test('the classic deck displays as Doce in EN and ES; Classic Mode keeps its mode name', () => {
  assert.match(APP, /deckClassic: 'Doce'/);
  const doceHits = [...APP.matchAll(/deckClassic: 'Doce'/g)];
  assert.strictEqual(doceHits.length, 2, 'EN and ES both say Doce');
  assert.doesNotMatch(APP, /deckClassic: 'Classic'/);
  assert.doesNotMatch(APP, /deckClassic: 'Clasica'/);
  assert.match(APP, /modeClassic: 'Classic'/);
  assert.match(APP, /modeClassic: 'Clasico'/);
  assert.match(APP, /mode: 'Classic Mode'/);
  assert.strictEqual(_internals.cardDeckOf('birra'), 'stained-glass');
  assert.strictEqual(_internals.cardDeckOf(null), 'stained-glass');
  assert.strictEqual(_internals.isCardDeck('birra'), false);
});
