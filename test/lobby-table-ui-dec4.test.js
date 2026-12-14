'use strict';
// R49 (Dec 4, 2026): the "Up for a game" / "Me apunto" table, client side.
// The lobby table is drawn as a small felt with seats on the rim (look update,
// Dec 4). Source guards plus renderTable() run against a stub DOM.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, '..', 'public');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');
const MAIN = HTML.slice(HTML.indexOf('id="lobby-main"'), HTML.indexOf('<!-- GAMEPLAY RULES'));
const TABLE = HTML.slice(HTML.indexOf('id="lobby-table"'), HTML.indexOf('id="lobby-chat"'));

function strings(lang) {
  const start = APP.indexOf(`  ${lang}: {`);
  const body = APP.slice(start, APP.indexOf('\n  },', start));
  return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
}

test('the table lives on the main lobby only, between the players box and the chat', () => {
  assert.ok(MAIN.includes('id="lobby-table"'));
  assert.ok(MAIN.indexOf('id="lobby-members"') < MAIN.indexOf('id="lobby-table"'));
  assert.ok(MAIN.indexOf('id="lobby-table"') < MAIN.indexOf('id="lobby-chat"'));
  const enter = HTML.slice(HTML.indexOf('id="lobby-enter"'), HTML.indexOf('id="auth-box"'));
  assert.ok(!enter.includes('lobby-table') && !enter.includes('btn-table'));
  const create = HTML.slice(HTML.indexOf('id="create-pane"'), HTML.indexOf('id="solo-pane"'));
  assert.ok(!create.includes('btn-table') && !create.includes('lobby-table'));
});

test('the lobby block is a board of felt tables with seats, not a second name list', () => {
  // R50 (Dec 13, 2026): four tables, drawn into #lt-grid by renderTable().
  for (const id of ['lt-grid', 'btn-table-start', 'table-hint', 'table-msg', 'table-intro']) {
    assert.ok(TABLE.includes('id="' + id + '"'), '#' + id);
  }
  assert.doesNotMatch(TABLE, /id="table-list"/);
  assert.doesNotMatch(TABLE, /<input/, 'players never type a name here');
  assert.match(CSS, /#lobby-table \.lt-felt/);
  // Same cloth and wooden rim as the in-game table, scoped to the lobby board.
  assert.match(CSS, /#lobby-table \.lt-felt \{[\s\S]*?radial-gradient\(circle at 50% 42%, #2f6aa8 0%, #23558c 55%, #183d66 100%\)/);
  assert.match(CSS, /#lobby-table \.lt-felt \{[\s\S]*?inset 0 0 0 7px #6e4524, inset 0 0 0 10px #3f2713/);
  // Players list is a proper panel on desktop too, not a raw bullet list.
  assert.match(CSS, /#lobby-main ul\.members \{ list-style: none/);
  // The lobby grid column must shrink on a 390px phone, or overflow:hidden clips Salir and Enviar.
  assert.match(CSS, /#globby > #lobby-main \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(APP, /\$\('lt-grid'\)\.addEventListener\('click'/);
  assert.match(APP, /on \? '\/api\/lobby\/table\/leave' : '\/api\/lobby\/table\/join'/);
  assert.match(APP, /if \(!state\.lobbyToken\) \{ \$\('lobby-name'\)\.focus\(\); return; \}/);
});

test('the in-game table CSS was not edited by the lobby-board look', () => {
  // The Dec 4 bigger-table work on main, and the round-felt cloth, stay as they were.
  assert.match(CSS, /A slightly bigger in-game table \(Dec 4, 2026, Dannel: "too cramped"\)/);
  assert.match(CSS, /#game > #table::before \{[\s\S]*?radial-gradient\(circle at 50% 42%, #2f6aa8 0%, #23558c 55%, #183d66 100%\)/);
  assert.match(CSS, /#game > #table::before \{[\s\S]*?inset 0 0 0 9px #6e4524, inset 0 0 0 12px #3f2713/);
  assert.match(CSS, /@media \(min-height: 1000px\) \{[\s\S]*?#app:has\(> #game:not\(\.hidden\)\)/);
  assert.doesNotMatch(CSS, /#game > #table \.lt-felt|#game > #table \.lt-seat/);
});

test('copy: EN "Up for a game", ES "Me apunto"; Spanish has no accents; Host is Anfitrion', () => {
  const en = strings('en'); const es = strings('es');
  assert.strictEqual(en.get('upTableJoin'), 'Up for a game');
  assert.strictEqual(es.get('upTableJoin'), 'Me apunto');
  assert.strictEqual(en.get('upTableEmpty'), 'Tap to add your name');
  assert.strictEqual(es.get('upTableEmpty'), 'Toca para apuntarte');
  assert.strictEqual(en.get('hostTag'), 'Host');
  assert.strictEqual(es.get('hostTag'), 'Anfitrion');
  const keys = [...en.keys()].filter((k) => k.startsWith('upTable'));
  assert.ok(keys.length >= 9);
  for (const k of keys) {
    assert.ok(es.has(k), `Spanish has ${k}`);
    assert.doesNotMatch(es.get(k), /[^\x20-\x7E]/, `Spanish ${k} has no accents or odd characters`);
  }
  assert.doesNotMatch(es.get('hostTag'), /[^\x20-\x7E]/);
});

test('Start deals straight away, then the client walks into the game; others walk in from their poll', () => {
  assert.match(APP, /postJson\('\/api\/lobby\/table\/start'/);
  assert.match(APP, /function enterTableRoom\(code, seatId\)[\s\S]*?persistSeat\(code, seatId\);[\s\S]*?enterGame\(\);/);
  assert.match(APP, /if \(res\.placed && res\.placed\.code && !state\.code\) \{ enterTableRoom\(res\.placed\.code, res\.placed\.seatId\); return; \}/);
});
