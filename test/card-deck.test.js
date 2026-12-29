'use strict';

// The host picks the visual deck in the waiting room. Stained Glass is the
// default; Doce (id classic) and Stained Glass are free at open.
// Unlock checks apply only to the host's pick; every player at the table
// renders the room's cardDeck, including a guest who has not unlocked it.
// "stained-glass" / "birra" stay on the room once set, including after a
// restart and for someone who joins later. Card faces are requested only
// once a room is using that deck.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { SUITS, RANKS } = require('../src/cards');
const { createServer, rooms, _internals } = require('../server');

const PUB = path.join(__dirname, '..', 'public');
const DECK = path.join(PUB, 'decks', 'stained-glass');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');

function clientStainedGlassSrc() {
  const start = APP.indexOf('const SG_SUIT_FILE');
  const end = APP.indexOf('function applyDeckChoice');
  assert.ok(start >= 0 && end > start, 'stained-glass helpers missing');
  return new Function(APP.slice(start, end) + '\nreturn stainedGlassSrc;')();
}

function api(base, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const url = new URL(base + p);
    const req = http.request({
      method, hostname: url.hostname, port: url.port, path: url.pathname + url.search,
      headers: data ? { 'Content-Type': 'application/json' } : {},
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        let json = null;
        const type = String(res.headers['content-type'] || '');
        if (type.includes('json')) {
          try { json = JSON.parse(buf.toString()); } catch { json = null; }
        }
        resolve({ status: res.statusCode, type, json, buf });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('stained-glass files cover every rank and suit, and nothing else is fetched up front', () => {
  const src = clientStainedGlassSrc();
  const names = new Set();
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      const file = `${String(rank).padStart(2, '0')}-${suit.toLowerCase()}.webp`;
      names.add(file);
      assert.strictEqual(src({ suit, rank }), '/decks/stained-glass/' + file, `${rank} de ${suit}`);
      assert.ok(fs.existsSync(path.join(DECK, file)), file);
    }
  }
  assert.strictEqual(names.size, 40);
  // No joker file: the wild is the 1 de Oros, which the set includes.
  assert.strictEqual(src({ suit: 'Oros', rank: 1 }), '/decks/stained-glass/01-oros.webp');
  assert.strictEqual(src({ suit: 'Oros', rank: 8 }), '');
  assert.strictEqual(src({ suit: 'Joker', rank: 1 }), '');
  assert.strictEqual(src(null), '');

  let bytes = 0;
  for (const name of fs.readdirSync(DECK)) {
    assert.ok(name.endsWith('.webp'), name);
    bytes += fs.statSync(path.join(DECK, name)).size;
  }
  assert.ok(fs.existsSync(path.join(DECK, 'preview.webp')));
  // The source PNGs were ~4.5MB. Keep the shipped set small.
  assert.ok(bytes < 400 * 1024, `deck assets grew to ${bytes} bytes`);

  assert.doesNotMatch(HTML, /src="\/decks\//, 'the page must not request deck art on load');
  assert.doesNotMatch(CSS, /url\([^)]*decks/, 'CSS must not url() the deck');
  // Dec 11, 2026: deck art previews live in the shop and load only when it is open.
  const shopStart = APP.indexOf('function renderShop');
  assert.ok(shopStart >= 0, 'renderShop missing');
  const shopCode = APP.slice(shopStart, APP.indexOf('async function buyPack'));
  assert.match(shopCode, /\/decks\/\$\{it\.id\}\/preview\.webp/);
  const note = APP.slice(APP.indexOf('function noteCardDeck'), APP.indexOf('function usingStainedGlass'));
  assert.match(note, /knownCardDeck\(deck\)/);
  assert.match(note, /warmStainedGlass\(\)/);
  assert.doesNotMatch(note, /deckIsUnlocked|unlockedDecks|viewerUnlockedDecks/, 'rendering ignores the viewer\'s unlocks');
});

test('the shop is the one place to choose a deck: solo and the waiting room only show its name', () => {
  const create = HTML.slice(HTML.indexOf('id="create-choices"'), HTML.indexOf('id="create-status"'));
  assert.doesNotMatch(create, /deck-picker/, 'the create pane has no deck picker');
  assert.doesNotMatch(HTML, /name="card-deck-(room|solo)"|data-deck-choice|data-room-deck-choice|<fieldset id="deck-picker/, 'no radio deck pickers any more');
  const room = HTML.slice(HTML.indexOf('id="room-info"'), HTML.indexOf('id="btn-host-start"'));
  assert.match(room, /id="room-deck-chosen"/);
  assert.match(room, /id="room-deck-name"/);
  // Dec 15, 2026 (Dannel): the shop opens only from the lobby and landing page.
  assert.doesNotMatch(room, /data-open-shop|btn-room-shop/);
  assert.doesNotMatch(HTML, />Locked</, 'a locked deck says its price in the shop, not "Locked"');
  for (const line of [
    "deckLabel: 'Card deck'", "deckClassic: 'Doce'", "deckStained: 'Stained Glass'", "openShop: 'Open shop'",
    "deckLabel: 'Baraja'", "deckClassic: 'Doce'", "deckStained: 'Vitral'", "openShop: 'Abrir tienda'",
  ]) {
    assert.ok(APP.includes(line), line);
  }
  // Dec 16, 2026 (Dannel): the host's owned-deck choice goes with the new room.
  assert.match(APP, /createRoom\('private', bots, mode, mode === 'multi' \? createDeckChoice\(\) : undefined\)\.finally/);
  assert.match(APP, /function renderRoomDeck\(/);
  assert.match(APP, /postJson\('\/api\/room\/deck'/);
  // The table still uses the host's deck.
  assert.match(APP, /state\.hostPicksDeck/);
  assert.match(APP, /\$\('btn-create-room'\)\.onclick = \(\) => createRoomLocked\(0\)/);
  const solo = HTML.slice(HTML.indexOf('id="solo-pane"'), HTML.indexOf('id="join-pane"'));
  assert.match(solo, /id="deck-picker-solo"/);
  assert.match(solo, /id="solo-deck-name"/);
  assert.doesNotMatch(solo, /data-open-shop/);
  assert.match(APP, /\$\('btn-gameplay'\)\.onclick = \(\) => \{[^}]*showSoloPane\(\)/);
  assert.match(APP, /createRoom\('private', parseInt\(\(\$\('solo-bots'\) \|\| \{\}\)\.value, 10\) \|\| 1, 'solo', deck\)/);
});

test('the last deck choice is remembered locally and Stained Glass is the first-time default', () => {
  const src = APP.slice(APP.indexOf('const DEFAULT_CARD_DECK'), APP.indexOf('function applyDeckChoice'));
  const remembered = new Function(`${src}\nreturn rememberedCardDeck;`)();
  const prev = global.localStorage;
  try {
    global.localStorage = { getItem() { return null; } };
    assert.strictEqual(remembered(), 'stained-glass');
    global.localStorage = { getItem(k) { return k === 'chinchonDeck' ? 'stained-glass' : null; } };
    assert.strictEqual(remembered(), 'stained-glass');
    global.localStorage = { getItem(k) { return k === 'chinchonDeck' ? 'classic' : null; } };
    assert.strictEqual(remembered(), 'classic');
    global.localStorage = { getItem() { return 'fournier'; } };
    assert.strictEqual(remembered(), 'stained-glass');
    global.localStorage = { getItem() { throw new Error('blocked'); } };
    assert.strictEqual(remembered(), 'stained-glass');
  } finally {
    global.localStorage = prev;
  }
  assert.match(APP, /localStorage\.setItem\(DECK_PREF_KEY, value\)/);
  assert.match(APP, /applyDeckChoice\(rememberedCardDeck\(\), false\)/);
  // A remembered locked deck is not applied until it is unlocked.
  const apply = APP.slice(APP.indexOf('function applyDeckChoice'), APP.indexOf('function currentDeckPref'));
  assert.match(apply, /if \(!deckIsUnlocked\(value\)\) value = DEFAULT_CARD_DECK/);
  // Multiplayer rendering uses the room deck, not the personal preference.
  assert.match(APP, /noteCardDeck\(res\.cardDeck\)/);
  assert.match(APP, /noteCardDeck\(live\.cardDeck\)/);
});

test('every new room defaults to stained-glass, including a locked or unknown deck on create', async () => {
  rooms.clear();
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const omitted = await api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Host', visibility: 'private' });
    assert.strictEqual(omitted.json && omitted.status, 200);
    const classicView = await api(base, 'GET', `/api/state?code=${omitted.json.code}&seat=${omitted.json.seatId}`);
    assert.strictEqual(classicView.json.cardDeck, 'stained-glass');
    assert.deepStrictEqual(classicView.json.unlockedDecks, ['classic', 'stained-glass']);
    assert.strictEqual(rooms.get(omitted.json.code).cardDeck, 'stained-glass');

    // Stained Glass is free, so a create-time ask is kept. A locked deck
    // still falls back to the default.
    const asked = await api(base, 'POST', '/api/room/new', {
      mode: 'multi', name: 'Host', visibility: 'private', deck: 'stained-glass',
    });
    assert.strictEqual(asked.status, 200);
    assert.strictEqual(rooms.get(asked.json.code).cardDeck, 'stained-glass');

    const lockedAsk = await api(base, 'POST', '/api/room/new', {
      mode: 'multi', name: 'Host', visibility: 'private', deck: 'birra',
    });
    assert.strictEqual(lockedAsk.status, 200);
    assert.strictEqual(rooms.get(lockedAsk.json.code).cardDeck, 'stained-glass');

    const junk = await api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'You', deck: 'fournier' });
    const junkView = await api(base, 'GET', `/api/state?code=${junk.json.code}&seat=${junk.json.seatId}`);
    assert.strictEqual(junkView.json.cardDeck, 'stained-glass');

    const file = await api(base, 'GET', '/decks/stained-glass/01-oros.webp');
    assert.strictEqual(file.status, 200);
    assert.match(file.type, /image\/webp/);
    assert.ok(file.buf.length > 500);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('only the host can set the deck in the waiting room, and only an unlocked allowed value', async () => {
  rooms.clear();
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const made = await api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Host', visibility: 'private' });
    assert.strictEqual(made.status, 200);
    const code = made.json.code;
    const hostSeat = made.json.seatId;
    const joined = await api(base, 'POST', '/api/room/join', { code, name: 'Later' });
    assert.strictEqual(joined.status, 200);
    const guestSeat = joined.json.seatId;
    rooms.get(code).pending.hold = true;

    const locked = await api(base, 'POST', '/api/room/deck', { code, seat: hostSeat, deck: 'birra' });
    assert.strictEqual(locked.status, 400);
    assert.strictEqual(locked.json.error, 'deck not unlocked');
    assert.strictEqual(rooms.get(code).cardDeck, 'stained-glass');

    const freeGlass = await api(base, 'POST', '/api/room/deck', { code, seat: hostSeat, deck: 'stained-glass' });
    assert.strictEqual(freeGlass.status, 200, freeGlass.json && freeGlass.json.error);

    const invalid = await api(base, 'POST', '/api/room/deck', { code, seat: hostSeat, deck: 'fournier' });
    assert.strictEqual(invalid.status, 400);
    assert.strictEqual(invalid.json.error, 'invalid deck');

    rooms.get(code).players.find((p) => p.id === hostSeat).unlockedDecks = ['classic', 'stained-glass', 'birra'];
    // The guest still only has classic unlocked. That must not stop them
    // seeing or using a deck the host chose.
    const guestSet = await api(base, 'POST', '/api/room/deck', { code, seat: guestSeat, deck: 'classic' });
    assert.strictEqual(guestSet.status, 403);
    assert.strictEqual(guestSet.json.error, 'only the host can choose the deck');

    const ok = await api(base, 'POST', '/api/room/deck', { code, seat: hostSeat, deck: 'stained-glass' });
    assert.strictEqual(ok.status, 200, ok.json && ok.json.error);
    assert.strictEqual(ok.json.cardDeck, 'stained-glass');

    const hostWaiting = await api(base, 'GET', `/api/state?code=${code}&seat=${hostSeat}`);
    const guestWaiting = await api(base, 'GET', `/api/state?code=${code}&seat=${guestSeat}`);
    assert.strictEqual(hostWaiting.json.started, false);
    assert.strictEqual(hostWaiting.json.cardDeck, 'stained-glass');
    assert.strictEqual(guestWaiting.json.cardDeck, 'stained-glass');
    assert.deepStrictEqual(hostWaiting.json.unlockedDecks, ['classic', 'stained-glass', 'birra']);
    assert.deepStrictEqual(guestWaiting.json.unlockedDecks, ['classic', 'stained-glass'], 'guest unlocks are their own and are not used for the table');

    assert.strictEqual((await api(base, 'POST', '/api/room/start', { code, seat: hostSeat })).status, 200);
    const afterStart = await api(base, 'POST', '/api/room/deck', { code, seat: hostSeat, deck: 'birra' });
    assert.strictEqual(afterStart.status, 403);
    assert.strictEqual(afterStart.json.error, 'the deck is locked once the game starts');

    const hostPlaying = await api(base, 'GET', `/api/state?code=${code}&seat=${hostSeat}`);
    const guestPlaying = await api(base, 'GET', `/api/state?code=${code}&seat=${guestSeat}`);
    assert.strictEqual(hostPlaying.json.cardDeck, 'stained-glass');
    assert.strictEqual(guestPlaying.json.cardDeck, 'stained-glass');
    assert.deepStrictEqual(guestPlaying.json.unlockedDecks, ['classic', 'stained-glass']);
    assert.ok(hostPlaying.json.yourHand.length >= 7);
    const card = hostPlaying.json.yourHand[0];
    assert.ok(card.suit && card.rank && card.id);
    assert.strictEqual(card.src, undefined, 'art stays a client concern; the engine card is unchanged');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('a saved room with no cardDeck restores as classic, and stained-glass survives a restart', () => {
  rooms.clear();
  const old = _internals.createRoom({ mode: 'multi', name: 'Old', countdownMs: 60000 });
  delete old.cardDeck;
  const kept = _internals.createRoom({ mode: 'multi', name: 'Glass', countdownMs: 60000, deck: 'stained-glass' });
  assert.strictEqual(kept.cardDeck, 'stained-glass');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-deck-')), 'rooms.json');
  assert.ok(_internals.saveRooms(file));
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(raw.rooms.find((r) => r.code === old.code).cardDeck, undefined);
  assert.strictEqual(raw.rooms.find((r) => r.code === kept.code).cardDeck, 'stained-glass');
  rooms.clear();
  const savedAt = raw.savedAt;
  assert.strictEqual(_internals.loadRooms(file, savedAt), 2);
  assert.strictEqual(rooms.get(old.code).cardDeck, 'classic');
  assert.strictEqual(rooms.get(kept.code).cardDeck, 'stained-glass');
  assert.strictEqual(_internals.serialize(rooms.get(old.code), rooms.get(old.code).players[0].id).cardDeck, 'classic');
  assert.strictEqual(_internals.serialize(rooms.get(kept.code), rooms.get(kept.code).players[0].id).cardDeck, 'stained-glass');
});

test('unlock helpers default to stained-glass and never invent a deck name', () => {
  const { cardDeckOf, isCardDeck, unlockedDecksFor, requestedDeckForNewHost, DEFAULT_UNLOCKED_DECKS } = _internals;
  assert.deepStrictEqual(DEFAULT_UNLOCKED_DECKS, ['classic', 'stained-glass']);
  assert.strictEqual(isCardDeck('classic'), true);
  assert.strictEqual(isCardDeck('stained-glass'), true);
  assert.strictEqual(isCardDeck('birra'), true);
  assert.strictEqual(isCardDeck('fournier'), false);
  assert.strictEqual(cardDeckOf('fournier'), 'stained-glass');
  assert.deepStrictEqual(unlockedDecksFor(null), ['classic', 'stained-glass']);
  assert.deepStrictEqual(unlockedDecksFor({}), ['classic', 'stained-glass']);
  assert.deepStrictEqual(unlockedDecksFor({ unlockedDecks: ['stained-glass', 'nope'] }), ['classic', 'stained-glass']);
  assert.strictEqual(requestedDeckForNewHost('stained-glass', null), 'stained-glass');
  assert.strictEqual(requestedDeckForNewHost('birra', null), 'stained-glass');
  assert.strictEqual(requestedDeckForNewHost('stained-glass', { unlockedDecks: ['stained-glass'] }), 'stained-glass');
});

test('a reclaimed or rejoined seat still gets the room deck, even if they have not unlocked it', async () => {
  rooms.clear();
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const made = await api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Host', visibility: 'private' });
    const code = made.json.code;
    const hostSeat = made.json.seatId;
    const joined = await api(base, 'POST', '/api/room/join', { code, name: 'Later' });
    const guestSeat = joined.json.seatId;
    rooms.get(code).pending.hold = true;
    rooms.get(code).players.find((p) => p.id === hostSeat).unlockedDecks = ['classic', 'stained-glass'];
    assert.strictEqual((await api(base, 'POST', '/api/room/deck', { code, seat: hostSeat, deck: 'stained-glass' })).status, 200);
    assert.strictEqual((await api(base, 'POST', '/api/room/start', { code, seat: hostSeat })).status, 200);

    const guestBefore = await api(base, 'GET', `/api/state?code=${code}&seat=${guestSeat}`);
    assert.strictEqual(guestBefore.json.cardDeck, 'stained-glass');
    const token = guestBefore.json.sessionToken;
    assert.ok(token, 'state carries a session token to reclaim with');

    const reclaim = await api(base, 'POST', '/api/room/reclaim', { code, seatId: guestSeat, token });
    assert.strictEqual(reclaim.status, 200, reclaim.json && reclaim.json.error);
    const afterReclaim = await api(base, 'GET', `/api/state?code=${code}&seat=${guestSeat}`);
    assert.strictEqual(afterReclaim.json.cardDeck, 'stained-glass');
    assert.deepStrictEqual(afterReclaim.json.unlockedDecks, ['classic', 'stained-glass']);

    const rejoin = await api(base, 'POST', '/api/room/rejoin', { code, seatId: guestSeat });
    assert.strictEqual(rejoin.status, 200);
    assert.strictEqual(rejoin.json.success, true);
    const afterRejoin = await api(base, 'GET', `/api/state?code=${code}&seat=${guestSeat}`);
    assert.strictEqual(afterRejoin.json.cardDeck, 'stained-glass');
    assert.strictEqual(_internals.serialize(rooms.get(code), guestSeat).cardDeck, 'stained-glass');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

