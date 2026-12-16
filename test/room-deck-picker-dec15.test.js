'use strict';
// Dec 15, 2026 (Dannel): in the waiting room the host may switch between decks
// they already own. Owned decks only: no prices, coins, or buy buttons there.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');

test('the waiting room has an owned-deck switch for the host, and no shop', () => {
  const room = HTML.slice(HTML.indexOf('id="room-deck-row"'), HTML.indexOf('id="voice-link-row"'));
  assert.match(room, /<select id="room-deck-select"[^>]*class="room-deck-select hidden"/);
  assert.doesNotMatch(room, /data-open-shop|coin|price/i);
});

test('the switch lists only owned decks, shows for the host only, and posts to the room', () => {
  const fn = APP.slice(APP.indexOf('function updateDeckLines'), APP.indexOf("addEventListener('change', (e) => pickRoomDeck"));
  assert.match(fn, /const owned = viewerUnlockedDecks\(\)/);
  assert.match(fn, /state\.hostPicksDeck && owned\.length > 1/);
  assert.match(fn, /deckIsUnlocked\(deck\)/);
  assert.match(fn, /postJson\('\/api\/room\/deck'/);
  assert.doesNotMatch(fn.replace(/\/\/.*$/gm, ''), /price|coins|buy/i);
});
