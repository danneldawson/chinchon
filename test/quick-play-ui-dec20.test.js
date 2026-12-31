'use strict';

// Dec 20, 2026: the lobby table list is replaced by Quick Play / Partida rápida
// for everyone. Multiplayer / Multijugador stays beside it. No member-only
// table-list branch.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const PUB = path.join(__dirname, '..', 'public');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');
const MAIN = HTML.slice(HTML.indexOf('id="lobby-main"'), HTML.indexOf('<!-- GAMEPLAY RULES'));

function strings(lang) {
  const start = APP.indexOf('  ' + lang + ': {');
  const body = APP.slice(start, APP.indexOf('\n  },', start));
  return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
}

test('lobby markup replaces the table cards with Quick Play and Multiplayer', () => {
  assert.ok(MAIN.includes('id="btn-quick-play"'));
  assert.ok(MAIN.includes('id="btn-go-create"'));
  assert.ok(MAIN.includes('id="btn-shuffled-play"'));
  assert.ok(MAIN.indexOf('id="btn-quick-play"') < MAIN.indexOf('id="btn-go-create"'));
  assert.ok(MAIN.includes('id="btn-go-join"'));
  assert.ok(MAIN.includes('id="btn-gameplay"'));
  assert.ok(MAIN.includes('id="lobby-chat"'));
  assert.ok(MAIN.includes('id="paused-solo-banner"'));
  assert.ok(MAIN.includes('id="btn-lobby-coins"') || HTML.includes('id="btn-lobby-coins"'));
  assert.ok(HTML.includes('id="btn-rules-top"'));
  assert.doesNotMatch(MAIN, /id="lt-grid"/);
  assert.doesNotMatch(MAIN, /The tables/);
  assert.doesNotMatch(MAIN, /Las mesas/);
  assert.doesNotMatch(MAIN, /Up for a game/);
  assert.match(HTML, /id="btn-quick-play"[^>]*><span class="mode-name" data-i18n="quickPlay">Quick Play</);
  assert.match(HTML, /id="btn-go-create"[^>]*><span class="mode-name" data-i18n="createRoomBtn">Multiplayer</);
  assert.ok(HTML.indexOf('id="btn-quick-play"') < HTML.indexOf('id="btn-shuffled-play"'));
});

test('Quick Play has no caption under the button in markup, copy, or CSS', () => {
  assert.doesNotMatch(HTML, /id="quick-play-help"/);
  assert.doesNotMatch(HTML, /quickPlayHelp/);
  assert.doesNotMatch(HTML, /Fill an open seat at a hosted table/);
  assert.doesNotMatch(APP, /quickPlayHelp/);
  assert.doesNotMatch(APP, /Fill an open seat at a hosted table/);
  assert.doesNotMatch(APP, /Ocupa un asiento libre en una mesa con anfitrión/);
  assert.doesNotMatch(CSS, /#quick-play-help/);
  const en = strings('en');
  const es = strings('es');
  assert.strictEqual(en.get('quickPlayHelp'), undefined);
  assert.strictEqual(es.get('quickPlayHelp'), undefined);
});

test('Quick Play copy is the same for every lobby player, in English and Spanish', () => {
  const en = strings('en');
  const es = strings('es');
  assert.strictEqual(en.get('quickPlay'), 'Quick Play');
  assert.strictEqual(es.get('quickPlay'), 'Partida rápida');
  assert.strictEqual(en.get('createRoomBtn'), 'Multiplayer');
  assert.strictEqual(es.get('createRoomBtn'), 'Multijugador');
  assert.strictEqual(en.get('quickPlayEmpty'), 'No open hosted tables right now — start a solo game, host your own table, or try again in a moment.');
  assert.strictEqual(es.get('quickPlayEmpty'), 'No hay mesas abiertas con anfitrión ahora mismo — juega solo, crea tu propia mesa o inténtalo de nuevo en un momento.');
});

test('client Quick Play is one shared path: no guest vs pass table-list branch', () => {
  assert.match(APP, /postJson\('\/api\/lobby\/quick-play'/);
  assert.match(APP, /function tapQuickPlay\(/);
  assert.match(APP, /\$\('btn-quick-play'\)/);
  assert.doesNotMatch(APP, /passActive\(\)[^\n]*lt-grid|allLooksOpen\(\)[^\n]*The tables/);
  assert.doesNotMatch(APP, /if \(passActive\(\)\)[^\n]*renderTable/);
  assert.doesNotMatch(HTML, /member-tables|pass-tables|all-access-tables/);
  const tap = APP.slice(APP.indexOf('async function tapQuickPlay('), APP.indexOf('let shuffledPlayBusy'));
  assert.doesNotMatch(tap, /passActive|fullAccess|allLooksOpen/);
});

test('Quick Play sits in the 2x2 mode card and does not restyle the phone card table', () => {
  assert.match(CSS, /#lobby-main #lobby-players-panel \.lobby-mode-grid \{[^}]*grid-template-columns:\s*1fr 1fr;/);
  assert.match(CSS, /#lobby-main #btn-quick-play/);
  assert.match(CSS, /#lobby-table \.shuffled-play-wrap \{[^}]*margin-top: 0;/);
  assert.doesNotMatch(CSS, /#game > #table[^{]*quick-play/);
});
