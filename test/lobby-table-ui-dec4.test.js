'use strict';
// R49 (Dec 4, 2026): the "Up for a game" / "Me apunto" table, client side.
// Source guards plus renderTable() run against a stub DOM (no browser here).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PUB = path.join(__dirname, '..', 'public');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const MAIN = HTML.slice(HTML.indexOf('id="lobby-main"'), HTML.indexOf('<!-- GAMEPLAY RULES'));
const TABLE = HTML.slice(HTML.indexOf('id="lobby-table"'), HTML.indexOf('id="lobby-chat-log"'));

function strings(lang) {
  const start = APP.indexOf(`  ${lang}: {`);
  const body = APP.slice(start, APP.indexOf('\n  },', start));
  return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
}

test('the table lives on the main lobby only, between the players box and the chat', () => {
  assert.ok(MAIN.includes('id="lobby-table"'));
  assert.ok(MAIN.indexOf('id="lobby-members"') < MAIN.indexOf('id="lobby-table"'));
  assert.ok(MAIN.indexOf('id="lobby-table"') < MAIN.indexOf('id="lobby-chat-log"'));
  // Not on the name entry, not on Create room, not in the waiting room.
  const enter = HTML.slice(HTML.indexOf('id="lobby-enter"'), HTML.indexOf('id="auth-box"'));
  assert.ok(!enter.includes('lobby-table') && !enter.includes('btn-table'));
  const create = HTML.slice(HTML.indexOf('id="create-pane"'), HTML.indexOf('id="solo-pane"'));
  assert.ok(!create.includes('btn-table') && !create.includes('lobby-table'));
});

test('one tap to join and one tap to leave: a toggle button and a tappable list, no name input', () => {
  for (const id of ['btn-table-toggle', 'btn-table-start', 'table-list', 'table-count', 'table-hint', 'table-msg']) {
    assert.ok(TABLE.includes(`id="${id}"`), `#${id}`);
  }
  assert.doesNotMatch(TABLE, /<input/, 'players never type a name here');
  assert.match(APP, /\$\('btn-table-toggle'\)\.onclick = tableTap/);
  assert.match(APP, /\$\('table-list'\)\.onclick = tableTap/);
  assert.match(APP, /on \? '\/api\/lobby\/table\/leave' : '\/api\/lobby\/table\/join'/);
  assert.match(APP, /if \(!state\.lobbyToken\) \{ \$\('lobby-name'\)\.focus\(\); return; \}/, 'no name yet: nothing is put on the table');
});

test('copy: EN "Up for a game", ES "Me apunto"; every new string exists in both languages, Spanish without accents', () => {
  const en = strings('en'); const es = strings('es');
  assert.strictEqual(en.get('upTableJoin'), 'Up for a game');
  assert.strictEqual(es.get('upTableJoin'), 'Me apunto');
  const keys = [...en.keys()].filter((k) => k.startsWith('upTable'));
  assert.ok(keys.length >= 9);
  for (const k of keys) {
    assert.ok(es.has(k), `Spanish has ${k}`);
    assert.doesNotMatch(es.get(k), /[^\x20-\x7E]/, `Spanish ${k} has no accents or odd characters`);
  }
  assert.match(en.get('upTableFull'), /7/);
  assert.match(es.get('upTableFull'), /7/);
});

test('Start deals straight away, then the client walks into the game; others walk in from their poll', () => {
  assert.match(APP, /postJson\('\/api\/lobby\/table\/start'/);
  assert.match(APP, /function enterTableRoom\(code, seatId\)[\s\S]*?persistSeat\(code, seatId\);[\s\S]*?enterGame\(\);/);
  assert.match(APP, /if \(res\.placed && res\.placed\.code && !state\.code\) \{ enterTableRoom\(res\.placed\.code, res\.placed\.seatId\); return; \}/);
});

// ---- renderTable against a stub DOM
function load() {
  const els = new Map();
  const el = (id) => {
    if (!els.has(id)) els.set(id, { id, textContent: '', disabled: false, innerHTML: '', children: [], classes: new Set(), classList: null, appendChild(c) { this.children.push(c); } });
    const e = els.get(id);
    e.classList = { toggle: (c, on) => (on ? e.classes.add(c) : e.classes.delete(c)), add: (c) => e.classes.add(c), remove: (c) => e.classes.delete(c) };
    return e;
  };
  const src = APP.slice(APP.indexOf('var tableView = null;'), APP.indexOf('function tableMessage('));
  const ctx = {
    $: el,
    t: (k) => k,
    document: { createElement: () => ({ className: '', textContent: '' }) },
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { ctx, el };
}

test('renderTable: empty table invites a tap and shows no Start', () => {
  const { ctx, el } = load();
  ctx.renderTable({ names: [], count: 0, max: 7, min: 2, full: false, youOn: false, youHost: false });
  assert.strictEqual(el('table-count').textContent, 0);
  assert.strictEqual(el('table-list').children[0].textContent, 'upTableEmpty');
  assert.strictEqual(el('btn-table-toggle').textContent, 'upTableJoin');
  assert.ok(el('btn-table-start').classes.has('hidden'));
});

test('renderTable: the host sees Start, disabled until there are 2 names; the crown marks the host', () => {
  const { ctx, el } = load();
  ctx.renderTable({ names: [{ name: 'Anita', isHost: true, isYou: true }], count: 1, max: 7, min: 2, full: false, youOn: true, youHost: true });
  assert.ok(!el('btn-table-start').classes.has('hidden'));
  assert.strictEqual(el('btn-table-start').disabled, true);
  assert.strictEqual(el('table-hint').textContent, 'upTableNeedTwo');
  assert.strictEqual(el('btn-table-toggle').textContent, 'upTableLeave');
  assert.strictEqual(el('table-list').children[0].textContent, '\u{1F451} Anita');
  ctx.renderTable({ names: [{ name: 'Anita', isHost: true, isYou: true }, { name: 'Berto', isHost: false, isYou: false }], count: 2, max: 7, min: 2, full: false, youOn: true, youHost: true });
  assert.strictEqual(el('btn-table-start').disabled, false);
});

test('renderTable: a non-host waits for the host; a full table blocks a newcomer but not someone on it', () => {
  const { ctx, el } = load();
  const names = Array.from({ length: 7 }, (_, i) => ({ name: 'P' + i, isHost: i === 0, isYou: i === 3 }));
  ctx.renderTable({ names, count: 7, max: 7, min: 2, full: true, youOn: true, youHost: false });
  assert.ok(el('btn-table-start').classes.has('hidden'));
  assert.strictEqual(el('table-hint').textContent, 'upTableWaitHost');
  assert.strictEqual(el('btn-table-toggle').disabled, false, 'you can still leave');
  ctx.renderTable({ names, count: 7, max: 7, min: 2, full: true, youOn: false, youHost: false });
  assert.strictEqual(el('btn-table-toggle').disabled, true);
  assert.strictEqual(el('table-hint').textContent, 'upTableFull');
});
