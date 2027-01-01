'use strict';

// Chin-Poquer UI: dropdown, Chin-Poquer labels, tickets, action bar, gold palette.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');
const PAGES = fs.readFileSync(path.join(ROOT, 'src/public-pages.js'), 'utf8');

test('Play solo and Create list Chin-Poquer as a regular Game mode option', () => {
  const create = HTML.slice(HTML.indexOf('id="create-mode-row"'), HTML.indexOf('id="btn-create-room"'));
  const solo = HTML.slice(HTML.indexOf('id="solo-mode-row"'), HTML.indexOf('id="btn-solo-start"'));
  for (const block of [create, solo]) {
    assert.match(block, /value="poker"[^>]*>Chin-Poquer</);
    assert.match(block, /poker-tickets/);
  }
  assert.match(APP, /modePoker: 'Chin-Poquer'/);
  assert.match(APP, /pokerGuestPrompt: 'Sign up for a free account to play Chin-Poquer/);
  assert.match(APP, /pokerTicketsLeft: '\{n\}\/3 free tickets today'/);
  assert.match(HTML, /id="poker-actions"/);
  assert.match(HTML, /id="poker-pot"/);
  assert.match(HTML, /id="poker-knockout"/);
  assert.match(HTML, /id="solo-poker-deck"/);
  assert.match(HTML, /id="create-poker-deck"/);
  assert.match(HTML, /id="solo-poker-hand"/);
  assert.match(HTML, /id="create-poker-hand"/);
  assert.match(APP, /pokerHandSize: 'Hand size'/);
  assert.match(APP, /pokerHandSize: 'Tamaño de mano'/);
  assert.match(APP, /pokerBadge5: 'Chin-Poquer · 5 cards'/);
  assert.match(APP, /pokerBadge5: 'Chin-Poquer · 5 cartas'/);
  assert.match(APP, /payload\.handSize = selectedPokerHandSize/);
});

test('Chin-Poquer setup shows Classic deck and the client renders Classic faces', () => {
  assert.match(APP, /pokerClassicDeck: 'Card deck: Classic'/);
  assert.match(APP, /pokerClassicDeckNote: 'Chin-Poquer uses the Classic deck for now.'/);
  assert.match(APP, /pokerClassicDeck: 'Baraja: Clasica'/);
  assert.match(APP, /pokerClassicDeckNote: 'Chin-Poquer usa la baraja Clasica por ahora.'/);
  assert.match(APP, /if \(state\.view && state\.view\.gameMode === 'poker'\) deck = 'classic'/);
  assert.match(APP, /payload\.deck = 'classic'/);
  assert.match(APP, /reveal && reveal\.poker/);
  assert.match(APP, /Array\.isArray\(reveal\) \? reveal : \[\]/);
});

test('Chin-Poquer rules cards and public /rules copy use the official name', () => {
  assert.match(APP, /mode: 'Chin-Poquer'/);
  assert.match(APP, /mode: 'Chin-Poquer:'/);
  assert.match(PAGES, /mode: 'Chin-Poquer'/);
  assert.match(PAGES, /1,000 play chips/);
  assert.doesNotMatch(APP, /Chinchón Poker/);
  assert.doesNotMatch(HTML, /Chinchón Poker/);
});

test('Chin-Poquer table chrome uses Spanish Oros Gold and dark text on gold buttons', () => {
  assert.match(CSS, /\.poker-pot \{[^}]*background:\s*#F4BE37/);
  assert.match(CSS, /\.poker-actions \.primary \{[^}]*color:\s*#111317/);
  assert.match(CSS, /\.poker-knockout \{[^}]*background:\s*#F4BE37/);
  assert.match(CSS, /\.poker-actions \{[^}]*flex-wrap:\s*wrap/);
});
