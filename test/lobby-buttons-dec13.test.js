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

test('the lobby Join room button reads "Join with Code" / "Unirse con código"', () => {
  assert.match(HTML, /<button id="btn-go-join" class="outline"><span class="mode-name" data-i18n="waitingRoomCode">Join with Code<\/span>/);
  assert.match(APP, /waitingRoomCode: 'Join with Code'/);
  assert.match(APP, /waitingRoomCode: 'Unirse con código'/);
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

test('the four lobby modes share one equal 2x2 grid', () => {
  const panel = HTML.slice(HTML.indexOf('id="lobby-players-panel"'), HTML.indexOf('id="lobby-table"'));
  const order = ['btn-quick-play', 'btn-go-create', 'btn-gameplay', 'btn-go-join'];
  for (let i = 1; i < order.length; i++) {
    assert.ok(panel.indexOf('id="' + order[i - 1] + '"') < panel.indexOf('id="' + order[i] + '"'), order.join(' → '));
  }
  assert.match(HTML, /class="lobby-mode-grid"/);
  assert.match(CSS, /#lobby-main #lobby-players-panel \.lobby-mode-grid \{[^}]*grid-template-columns:\s*1fr 1fr;/);
  assert.match(CSS, /#lobby-main #lobby-players-panel \.lobby-mode-grid button \{[^}]*height:\s*44px;/);
  assert.ok(HTML.indexOf('id="btn-quick-play"') < HTML.indexOf('id="btn-go-create"'));
  assert.ok(HTML.indexOf('id="lobby-players-panel"') < HTML.indexOf('id="btn-shuffled-play"'));
});
