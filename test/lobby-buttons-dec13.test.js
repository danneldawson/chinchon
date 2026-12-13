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
  assert.match(HTML, /<button id="btn-go-join" class="primary" data-i18n="waitingRoomCode">/);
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

test('the three lobby play buttons share ONE row, equal width, filling the panel (Dannel, correction)', () => {
  const start = CSS.indexOf('/* Lobby buttons: one row');
  // The block ends where the next feature's CSS begins (later branches append after it).
  const nextBlock = CSS.indexOf('\n/* ----', start);
  const block = CSS.slice(start, nextBlock > 0 ? nextBlock : undefined);
  assert.ok(block.length > 0, 'row block present');
  assert.match(block, /#lobby-main #lobby-players-panel \.lobby-actions \{[^}]*flex-direction: row;[^}]*flex-wrap: nowrap;[^}]*width: 100%;/);
  assert.match(block, /#lobby-main #lobby-players-panel \.lobby-actions button \{[^}]*flex: 1 1 0;[^}]*min-width: 0;/);
  assert.match(block, /justify-content: center; text-align: center;/);
  assert.match(block, /#btn-go-create \{ flex: 1 1 0; \}/, 'Multiplayer no longer keeps its own width');
  assert.doesNotMatch(block, /flex-direction: column/, 'no stacking');
  // Narrow phones: a slightly smaller label keeps one-word labels (Multijugador) on one line.
  assert.match(block, /@media \(max-width: 420px\) \{\s*#lobby-main #lobby-players-panel \.lobby-actions button \{ font-size: 0\.84em;/);
  // Later than the older row rules, so it wins.
  assert.ok(CSS.indexOf('/* Lobby buttons: one row') > CSS.lastIndexOf('#lobby-main .lobby-actions { display: flex; gap: 10px; }'));
  assert.ok(CSS.indexOf('/* Lobby buttons: one row') > CSS.lastIndexOf('#lobby-main #btn-go-create { flex-shrink: 0; }'));
});
