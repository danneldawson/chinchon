'use strict';
// Dec 16, 2026 (Dannel): the host picks the deck on the Create room screen,
// from decks they already own; the waiting room only shows the chosen deck.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');

test('the Create room screen has an owned-deck picker, and no shop', () => {
  const pane = HTML.slice(HTML.indexOf('id="create-pane"'), HTML.indexOf('id="create-status"'));
  assert.match(pane, /<p id="create-deck-row" class="[^"]*hidden"[^>]*>.*<select id="create-deck-select"/);
  assert.ok(pane.indexOf('create-deck-select') < pane.indexOf('btn-create-room'));
  assert.doesNotMatch(pane.replace(/<!--[\s\S]*?-->/g, ''), /data-open-shop|coin|price/i);
});

test('the waiting room shows the deck but has no picker', () => {
  const room = HTML.slice(HTML.indexOf('id="room-deck-row"'), HTML.indexOf('id="voice-link-row"'));
  assert.match(room, /id="room-deck-name"/);
  assert.doesNotMatch(room, /<select/);
  assert.doesNotMatch(APP, /room-deck-select|pickRoomDeck/);
});

test('the picker lists only owned decks (2 or more) and the room is created with the choice', () => {
  const fn = APP.slice(APP.indexOf('function updateDeckLines'), APP.indexOf("getElementById('create-deck-select')?.addEventListener"));
  assert.match(fn, /const owned = viewerUnlockedDecks\(\)/);
  assert.match(fn, /const canPick = owned\.length > 1/);
  assert.match(fn, /return deckIsUnlocked\(deck\) \? deck : DEFAULT_CARD_DECK/);
  assert.doesNotMatch(fn.replace(/\/\/.*$/gm, ''), /price|coins|buy/i);
  assert.match(APP, /createRoom\('private', bots, mode, mode === 'multi' \? createDeckChoice\(\) : undefined\)/);
  assert.match(APP, /if \(deck && deckIsUnlocked\(deck\)\) \{\n\s*payload\.deck = deck;/);
});

test('the shop Classic tile shows its brand-mark wild, not a blank card', () => {
  assert.match(APP, /if \(it\.id === 'classic'\) th\.innerHTML = MARCA_SMALL \+ '<span class="dt-horizon"><\/span>';/);
});

test('the Solo screen also lets players pick from owned decks (Dec 18, 2026)', () => {
  const pane = HTML.slice(HTML.indexOf('id="solo-pane"'), HTML.indexOf('id="join-pane"'));
  assert.match(pane, /<p id="solo-deck-row" class="[^"]*hidden"[^>]*>.*<select id="solo-deck-select"/);
  assert.ok(pane.indexOf('solo-deck-select') < pane.indexOf('btn-solo-start'));
  assert.ok(APP.includes("function soloDeckChoice()"), 'soloDeckChoice helper exists');
  assert.ok(APP.includes("const deck = applyDeckChoice(soloDeckChoice(), true);"), 'btn-solo-start uses soloDeckChoice()');
});
