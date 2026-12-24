'use strict';
// Dec 20, 2026: the lobby table cards are gone. Polling rates from R50 stay.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const T = require('../src/lobby-table');

const PUB = path.join(__dirname, '..', 'public');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');

function strings(lang) {
  const start = APP.indexOf('  ' + lang + ': {');
  const body = APP.slice(start, APP.indexOf('\n  },', start));
  return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
}
const EN = strings('en');
const ES = strings('es');

test('the lobby no longer draws six table cards; Quick Play is the join path', () => {
  assert.doesNotMatch(HTML, /id="lt-grid"/);
  assert.match(HTML, /id="btn-quick-play"/);
  assert.match(APP, /function renderQuickPlay\(/);
  assert.match(APP, /function tapQuickPlay\(/);
  assert.doesNotMatch(APP, /function renderTable\(/);
  assert.doesNotMatch(APP, /\$\('lt-grid'\)\.addEventListener\('click'/);
});

test('copy: Quick Play strings exist in English and Spanish', () => {
  assert.strictEqual(EN.get('quickPlay'), 'Quick Play');
  assert.strictEqual(ES.get('quickPlay'), 'Partida rápida');
  assert.strictEqual(EN.get('quickPlayHelp'), undefined);
  assert.strictEqual(ES.get('quickPlayHelp'), undefined);
});

test('polling (R50 load fix): fast only while seated, slower otherwise and when hidden; the numbers match the server\'s', () => {
  const num = (name) => Number(new RegExp('const ' + name + ' = (\\d+);').exec(APP)[1]);
  assert.strictEqual(num('LOBBY_POLL_SEATED_MS'), T.POLL_SEATED_MS);
  assert.strictEqual(num('LOBBY_POLL_IDLE_MS'), T.POLL_IDLE_MS);
  assert.strictEqual(num('LOBBY_POLL_HIDDEN_MS'), T.POLL_HIDDEN_MS);
  assert.deepStrictEqual(JSON.parse(/var LT_CAPS = (\[[^\]]*\]);/.exec(APP)[1]), T.TABLE_CAPS, 'client and server agree on the tables');
  const src = APP.slice(APP.indexOf('const LOBBY_POLL_SEATED_MS'), APP.indexOf('// The timer ticks every 2s'));
  const run = (tableView, hidden) => {
    const ctx = { tableView, document: { hidden } };
    vm.createContext(ctx);
    vm.runInContext(src + '\nthis.out = lobbyDelay();', ctx);
    return ctx.out;
  };
  assert.strictEqual(run({ youTable: 5 }, false), 2000, 'seated');
  assert.strictEqual(run({ youTable: 5 }, true), 2000, 'seated, tab hidden: still fast, so the hand-off never lags');
  assert.strictEqual(run({ youTable: null }, false), 4000, 'not seated');
  assert.strictEqual(run(null, false), 4000, 'no state yet');
  assert.strictEqual(run({ youTable: null }, true), 10000, 'not seated, tab hidden');
});

test('polling: the page sends the fingerprint, keeps its screen on a "same" reply, and ticks through one function', () => {
  assert.ok(APP.includes('&v=') && APP.includes('encodeURIComponent(lobbyV)'), 'sends v');
  assert.match(APP, /if \(res\.same\) return;/);
  assert.match(APP, /lobbyV = res\.v \|\| null;/);
  assert.match(APP, /function startLobbyPolling\(\) \{[\s\S]*?lobbyV = null;[\s\S]*?setInterval\(lobbyTick, LOBBY_POLL_SEATED_MS\)/);
  assert.doesNotMatch(APP, /setInterval\(lobbyPoll, 2000\)/, 'every lobby timer goes through startLobbyPolling');
  assert.ok((APP.match(/startLobbyPolling\(\);/g) || []).length >= 4);
  assert.match(APP, /document\.addEventListener\('visibilitychange'/);
  assert.match(APP, /res\.youIn === undefined \? /);
});

test('layout: the four modes share one 2x2 card; the lobby panel can still scroll', () => {
  assert.match(CSS, /#lobby-main #lobby-players-panel \.lobby-mode-grid \{[^}]*grid-template-columns:\s*1fr 1fr;/);
  assert.match(CSS, /#globby > #lobby-main \{\s*overflow-x: hidden; overflow-y: auto;/);
  assert.match(CSS, /#lobby-main #lobby-players-panel \{ min-height: auto; \}/);
});

test('markup: Quick Play ids are present and the old table card ids are gone', () => {
  const modes = HTML.slice(HTML.indexOf('id="lobby-players-panel"'), HTML.indexOf('id="lobby-table"'));
  for (const id of ['btn-quick-play', 'btn-go-create', 'quick-play-msg']) assert.ok(modes.includes('id="' + id + '"'), id);
  const table = HTML.slice(HTML.indexOf('id="lobby-table"'), HTML.indexOf('id="lobby-chat"'));
  assert.ok(table.includes('id="btn-shuffled-play"'));
  for (const gone of ['lt-grid', 'btn-table-start', 'table-intro', 'table-hint']) assert.ok(!table.includes('id="' + gone + '"'), gone);
});
