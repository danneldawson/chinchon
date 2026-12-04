'use strict';
// R49 (Dec 4, 2026): the "Up for a game" / "Me apunto" table, client side.
// The lobby table is drawn as a small felt with seats on the rim (look update,
// Dec 4). Source guards plus renderTable() run against a stub DOM.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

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

test('the lobby block is a felt board with seats, not a second name list', () => {
  for (const id of ['btn-table-toggle', 'btn-table-start', 'lt-felt', 'lt-board', 'lt-center', 'table-count', 'table-hint', 'table-msg']) {
    assert.ok(TABLE.includes(`id="${id}"`), `#${id}`);
  }
  assert.doesNotMatch(TABLE, /id="table-list"/);
  assert.doesNotMatch(TABLE, /<input/, 'players never type a name here');
  assert.match(TABLE, /class="lt-felt"/);
  assert.match(CSS, /#lobby-table \.lt-felt/);
  // Same cloth and wooden rim as the in-game table, scoped to the lobby board.
  assert.match(CSS, /#lobby-table \.lt-felt \{[\s\S]*?radial-gradient\(circle at 50% 42%, #2f6aa8 0%, #23558c 55%, #183d66 100%\)/);
  assert.match(CSS, /#lobby-table \.lt-felt \{[\s\S]*?inset 0 0 0 7px #6e4524, inset 0 0 0 10px #3f2713/);
  // Players list is a proper panel on desktop too, not a raw bullet list.
  assert.match(CSS, /#lobby-main ul\.members \{ list-style: none/);
  // The lobby grid column must shrink on a 390px phone, or overflow:hidden clips Salir and Enviar.
  assert.match(CSS, /#globby > #lobby-main \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(APP, /\$\('btn-table-toggle'\)\.onclick = tableTap/);
  assert.match(APP, /\$\('lt-felt'\)\.addEventListener\('click'/);
  assert.match(APP, /dataset\.lt === 'join'|act === 'join'/);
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

function makeEl(id) {
  const e = {
    id,
    textContent: '',
    disabled: false,
    children: [],
    classes: new Set(),
    style: {},
    dataset: {},
    attrs: {},
    classList: null,
    appendChild(c) { this.children.push(c); c.parent = this; return c; },
    querySelectorAll(sel) {
      const cls = String(sel).replace(/^\./, '');
      return this.children.filter((c) => c.classes.has(cls) || String(c._className || '').split(/\s+/).includes(cls));
    },
    setAttribute(k, v) { this.attrs[k] = v; },
    remove() {
      if (!this.parent) return;
      this.parent.children = this.parent.children.filter((c) => c !== this);
    },
  };
  e.classList = {
    toggle: (c, on) => { if (on === false) e.classes.delete(c); else if (on === true) e.classes.add(c); else if (e.classes.has(c)) e.classes.delete(c); else e.classes.add(c); },
    add: (c) => e.classes.add(c),
    remove: (c) => e.classes.delete(c),
    contains: (c) => e.classes.has(c),
  };
  Object.defineProperty(e, 'className', {
    get() { return [...e.classes].join(' '); },
    set(v) { e.classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); e._className = String(v || ''); },
  });
  return e;
}

function load() {
  const els = new Map();
  const el = (id) => {
    if (!els.has(id)) els.set(id, makeEl(id));
    return els.get(id);
  };
  const src = APP.slice(APP.indexOf('var tableView = null;'), APP.indexOf('function tableMessage('));
  const ctx = {
    $: el,
    t: (k) => k,
    document: { createElement: () => makeEl('') },
    Math,
    String,
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { ctx, el };
}

function seats(felt) { return felt.querySelectorAll('.lt-seat'); }

test('renderTable: an empty board shows 7 empty seats, the sit prompt in the centre, and no Start', () => {
  const { ctx, el } = load();
  ctx.renderTable({ names: [], count: 0, max: 7, min: 2, full: false, youOn: false, youHost: false });
  assert.strictEqual(el('table-count').textContent, 0);
  const all = seats(el('lt-felt'));
  assert.strictEqual(all.length, 7);
  assert.ok(all.every((s) => s.classes.has('empty') && s.dataset.lt === 'join'));
  assert.strictEqual(el('lt-center').textContent, 'upTableEmpty');
  assert.strictEqual(el('btn-table-toggle').textContent, 'upTableJoin');
  assert.ok(el('btn-table-start').classes.has('hidden'));
});

test('renderTable: the host seat has a crown and a Host tag; Start stays under the table and is disabled until there are 2 names', () => {
  const { ctx, el } = load();
  ctx.renderTable({ names: [{ name: 'Anita', isHost: true, isYou: true }], count: 1, max: 7, min: 2, full: false, youOn: true, youHost: true });
  assert.ok(!el('btn-table-start').classes.has('hidden'));
  assert.strictEqual(el('btn-table-start').disabled, true);
  assert.strictEqual(el('table-hint').textContent, 'upTableNeedTwo');
  assert.strictEqual(el('btn-table-toggle').textContent, 'upTableLeave');
  assert.ok(el('lobby-table').classes.has('hosting'));
  const all = seats(el('lt-felt'));
  assert.strictEqual(all.length, 7);
  const host = all[0];
  assert.ok(host.classes.has('host') && host.classes.has('you'));
  assert.strictEqual(host.dataset.lt, 'leave');
  const names = host.children.filter((c) => c.classes.has('lt-name'));
  const tags = host.children.filter((c) => c.classes.has('lt-tag'));
  const avatars = host.children.filter((c) => c.classes.has('lt-avatar'));
  assert.strictEqual(names[0].textContent, 'Anita');
  assert.strictEqual(tags[0].textContent, 'hostTag');
  assert.ok(avatars[0].children.some((c) => c.classes.has('lt-crown')));
  const empties = all.filter((s) => s.classes.has('empty'));
  assert.strictEqual(empties.length, 6);
  assert.ok(empties.every((s) => s.dataset.lt === 'none' && s.disabled), 'already seated: empty slots do not join again');
  ctx.renderTable({ names: [{ name: 'Anita', isHost: true, isYou: true }, { name: 'Berto', isHost: false, isYou: false }], count: 2, max: 7, min: 2, full: false, youOn: true, youHost: true });
  assert.strictEqual(el('btn-table-start').disabled, false);
  assert.strictEqual(seats(el('lt-felt')).filter((s) => !s.classes.has('empty')).length, 2);
});

test('renderTable: a non-host waits for the host; a full table blocks a newcomer but not someone on it', () => {
  const { ctx, el } = load();
  const names = Array.from({ length: 7 }, (_, i) => ({ name: 'P' + i, isHost: i === 0, isYou: i === 3 }));
  ctx.renderTable({ names, count: 7, max: 7, min: 2, full: true, youOn: true, youHost: false });
  assert.ok(el('btn-table-start').classes.has('hidden'));
  assert.strictEqual(el('table-hint').textContent, 'upTableWaitHost');
  assert.strictEqual(el('btn-table-toggle').disabled, false, 'you can still leave');
  const all = seats(el('lt-felt'));
  assert.strictEqual(all.length, 7);
  assert.strictEqual(all.filter((s) => s.classes.has('empty')).length, 0);
  assert.strictEqual(all[3].dataset.lt, 'leave');
  assert.strictEqual(all[0].dataset.lt, 'none');
  const asGuest = names.map((n) => ({ ...n, isYou: false }));
  ctx.renderTable({ names: asGuest, count: 7, max: 7, min: 2, full: true, youOn: false, youHost: false });
  assert.strictEqual(el('btn-table-toggle').disabled, true);
  assert.strictEqual(el('table-hint').textContent, 'upTableFull');
  assert.strictEqual(el('lt-center').textContent, 'upTableFull');
  assert.ok(seats(el('lt-felt')).every((s) => s.dataset.lt === 'none'));
});
