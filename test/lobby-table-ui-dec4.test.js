'use strict';
// Dec 20, 2026: the lobby table cards were replaced by Quick Play. This file
// now guards that the old board is gone and the in-game table CSS is untouched.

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

test('Quick Play lives on the main lobby only, between the play-actions box and the chat', () => {
  assert.ok(MAIN.includes('id="lobby-table"'));
  assert.ok(MAIN.indexOf('id="lobby-players-panel"') < MAIN.indexOf('id="lobby-table"'));
  assert.ok(MAIN.indexOf('id="lobby-table"') < MAIN.indexOf('id="lobby-chat"'));
  const enter = HTML.slice(HTML.indexOf('id="lobby-enter"'), HTML.indexOf('id="auth-box"'));
  assert.ok(!enter.includes('btn-quick-play'));
  const create = HTML.slice(HTML.indexOf('id="create-pane"'), HTML.indexOf('id="solo-pane"'));
  assert.ok(!create.includes('btn-quick-play'));
});

test('the lobby block is Quick Play plus Multiplayer, not a board of felt tables', () => {
  const modes = HTML.slice(HTML.indexOf('id="lobby-players-panel"'), HTML.indexOf('id="lobby-table"'));
  for (const id of ['btn-quick-play', 'btn-go-create', 'quick-play-msg']) {
    assert.ok(modes.includes('id="' + id + '"'), '#' + id);
  }
  assert.doesNotMatch(TABLE, /id="lt-grid"/);
  assert.doesNotMatch(TABLE, /id="btn-table-start"/);
  assert.doesNotMatch(TABLE, /<input/, 'players never type a name here');
  assert.match(CSS, /#globby > #lobby-main \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(APP, /postJson\('\/api\/lobby\/quick-play'/);
  assert.match(APP, /if \(!state\.lobbyToken\) \{ \$\('lobby-name'\)\.focus\(\); return; \}/);
});

test('the in-game table CSS was not edited by the lobby-board look', () => {
  assert.match(CSS, /A slightly bigger in-game table \(Dec 4, 2026, Dannel: "too cramped"\)/);
  assert.match(CSS, /#game > #table::before \{[\s\S]*?radial-gradient\(circle at 50% 42%, #2f6aa8 0%, #23558c 55%, #183d66 100%\)/);
  assert.match(CSS, /#game > #table::before \{[\s\S]*?inset 0 0 0 9px #6e4524, inset 0 0 0 12px #3f2713/);
  assert.match(CSS, /@media \(min-height: 1000px\) \{[\s\S]*?#app:has\(> #game:not\(\.hidden\)\)/);
  assert.doesNotMatch(CSS, /#game > #table \.lt-felt|#game > #table \.lt-seat/);
});

test('copy: Quick Play / Partida rápida; Multiplayer stays Multijugador', () => {
  const strings = (lang) => {
    const start = APP.indexOf(`  ${lang}: {`);
    const body = APP.slice(start, APP.indexOf('\n  },', start));
    return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
  };
  const en = strings('en'); const es = strings('es');
  assert.strictEqual(en.get('quickPlay'), 'Quick Play');
  assert.strictEqual(es.get('quickPlay'), 'Partida rápida');
  assert.strictEqual(en.get('createRoomBtn'), 'Multiplayer');
  assert.strictEqual(es.get('createRoomBtn'), 'Multijugador');
  assert.strictEqual(en.get('hostTag'), 'Host');
  assert.strictEqual(es.get('hostTag'), 'Anfitrion');
});

test('a placed hand-off still walks the player into the dealt game', () => {
  assert.match(APP, /function enterTableRoom\(code, seatId\)[\s\S]*?persistSeat\(code, seatId\);[\s\S]*?enterGame\(\);/);
  assert.match(APP, /if \(res\.placed && res\.placed\.code && !state\.code\) \{ enterTableRoom\(res\.placed\.code, res\.placed\.seatId\); return; \}/);
});
