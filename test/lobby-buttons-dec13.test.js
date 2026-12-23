'use strict';

// Dec 13, 2026 (Dannel): "Change the button join room as Waiting Room Code and
// extend the width of all buttons to occupy the whole line."
// The lobby's "Join room" button becomes "Waiting Room Code" / "Codigo de sala
// de espera". The three lobby play buttons (Multiplayer, Waiting Room Code,
// Play solo) stack one per line, each the full width of the players panel.
// The join pane keeps its own heading and submit button ("Join room").

const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert');

const PUB = path.join(__dirname, '..', 'public');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');

test('the lobby Join room button reads "Waiting Room Code" / "Codigo de sala de espera"', () => {
  assert.match(HTML, /<button id="btn-go-join" class="outline" data-i18n="waitingRoomCode">/);
  assert.match(APP, /waitingRoomCode: 'Waiting Room Code'/);
  assert.match(APP, /waitingRoomCode: 'Codigo de sala de espera'/);
  assert.doesNotMatch(APP, /waitingRoomCode: '[^']*[áéíóú]/);
});

test('the join pane keeps its heading and submit label', () => {
  assert.match(HTML, /<h3 id="join-h" data-i18n="joinRoom">/);
  assert.match(HTML, /<button id="btn-join" class="primary" data-i18n="joinRoomShort">/);
  assert.match(APP, /joinRoom: 'Join room'/);
  assert.match(APP, /joinRoomShort: 'Join room'/);
});

test('tapping Waiting Room Code still opens the join pane', () => {
  assert.match(APP, /\$\('btn-go-join'\)\.onclick = \(\) => \{[^}]*showJoinPane\(\)/);
});

test('Waiting Room Code and Play solo share ONE row; Quick Play and Multiplayer share the row below', () => {
  const start = CSS.indexOf('/* Lobby buttons: one row');
  const nextBlock = CSS.indexOf('\n/* ----', start);
  const block = CSS.slice(start, nextBlock > 0 ? nextBlock : undefined);
  assert.ok(block.length > 0, 'row block present');
  assert.match(block, /#lobby-main #lobby-players-panel \.lobby-actions \{[^}]*flex-direction: row;[^}]*flex-wrap: nowrap;[^}]*width: 100%;/);
  assert.match(block, /#lobby-main #lobby-players-panel \.lobby-actions button \{[^}]*flex: 1 1 0;[^}]*min-width: 0;/);
  assert.match(CSS, /#lobby-table \.quick-play-actions \{[^}]*flex-direction: row;/);
  assert.match(HTML, /id="btn-quick-play"/);
  assert.match(HTML, /id="btn-go-create"/);
  assert.ok(HTML.indexOf('id="btn-quick-play"') < HTML.indexOf('id="btn-go-create"'));
});
