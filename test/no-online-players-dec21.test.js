'use strict';

// Dec 21, 2026 (Dannel): remove the lobby feature that shows which players
// are on, or how many. The play-actions panel, Quick Play, chat, Coming Soon,
// room seating, and /api/activity stay.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, '..', 'public');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const MAIN = HTML.slice(HTML.indexOf('id="lobby-main"'), HTML.indexOf('<!-- GAMEPLAY RULES'));

function table(lang) {
  const start = APP.indexOf(`  ${lang}: {`);
  const body = APP.slice(start, APP.indexOf('\n  },', start));
  return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
}

test('the lobby no longer shows who is online or how many players are here', () => {
  for (const id of ['lobby-players-label', 'lobby-total', 'lobby-members']) {
    assert.ok(!HTML.includes(`id="${id}"`), id);
  }
  assert.doesNotMatch(HTML, /data-i18n="playersHere"/);
  assert.doesNotMatch(HTML, /Players here/);
  assert.doesNotMatch(HTML, /Jugadores aquí/);
  assert.doesNotMatch(MAIN, /id="lobby-members"/);
});

test('client strings and renderer for the online list are gone in English and Spanish', () => {
  const en = table('en');
  const es = table('es');
  assert.ok(!en.has('playersHere'));
  assert.ok(!es.has('playersHere'));
  assert.ok(!en.has('lobbyMore'));
  assert.ok(!es.has('lobbyMore'));
  assert.doesNotMatch(APP, /\$\('lobby-total'\)/);
  assert.doesNotMatch(APP, /\$\('lobby-members'\)/);
  assert.doesNotMatch(APP, /t\('lobbyMore'\)/);
  assert.doesNotMatch(APP, /playersHere:/);
  assert.doesNotMatch(CSS, /#lobby-members|#lobby-main ul\.members|ul\.members/);
});

test('lobby play actions, chat, Coming Soon, room seating, and /api/activity stay', () => {
  for (const id of ['lobby-players-panel', 'btn-go-join', 'btn-gameplay', 'btn-quick-play', 'btn-go-create', 'lobby-chat', 'lobby-soon', 'lobby-players']) {
    assert.ok(HTML.includes(`id="${id}"`), id);
  }
  assert.match(HTML, /id="lobby-players" class="seat-cards"/);
  assert.match(APP, /res\.youIn === undefined \? res\.members\.some/);
  assert.match(SERVER, /function activitySummary/);
  assert.match(SERVER, /p === '\/api\/activity'/);
  assert.strictEqual(table('es').get('comingSoon'), 'Próximamente');
  assert.strictEqual(table('es').get('quickPlay'), 'Partida rápida');
});
