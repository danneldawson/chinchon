'use strict';
// R50 (Dec 13, 2026, Dannel): four lobby tables, client side. renderTable() runs
// against a stub DOM; the polling rates and copy are checked from the source.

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

function makeEl(id) {
  const e = { id, textContent: '', disabled: false, hidden: false, children: [], classes: new Set(), style: {}, dataset: {}, attrs: {}, parent: null };
  e.appendChild = (c) => { e.children.push(c); c.parent = e; return c; };
  e.setAttribute = (k, v) => { e.attrs[k] = v; };
  e.remove = () => { if (e.parent) e.parent.children = e.parent.children.filter((c) => c !== e); };
  e.classList = {
    toggle: (c, on) => { if (on === false) e.classes.delete(c); else if (on === true) e.classes.add(c); else if (e.classes.has(c)) e.classes.delete(c); else e.classes.add(c); },
    add: (c) => e.classes.add(c), remove: (c) => e.classes.delete(c), contains: (c) => e.classes.has(c),
  };
  Object.defineProperty(e, 'className', {
    get() { return [...e.classes].join(' '); },
    set(v) { e.classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); },
  });
  const all = (root) => root.children.flatMap((c) => [c, ...all(c)]);
  const match = (el, sel) => {
    const m = /^\.([\w-]+)(?:\[data-cap="(\d+)"\])?$/.exec(sel);
    if (!m) throw new Error('stub selector ' + sel);
    return el.classes.has(m[1]) && (!m[2] || el.dataset.cap === m[2]);
  };
  e.querySelector = (sel) => all(e).find((c) => match(c, sel)) || null;
  e.querySelectorAll = (sel) => all(e).filter((c) => match(c, sel));
  return e;
}

function load(lang = 'en') {
  const els = new Map();
  const el = (id) => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); };
  const dict = lang === 'es' ? ES : EN;
  const src = APP.slice(APP.indexOf('var tableView = null;'), APP.indexOf('function tableMessage('));
  const ctx = { $: el, t: (k) => (dict.has(k) ? dict.get(k) : k), document: { createElement: () => makeEl('') }, Math, String, Number, window: { ChinchonNames: require('../public/player-names.js') }, lang, dn: (o) => (o ? require('../public/player-names.js').displayName(o.name, !!o.guest, lang) : '') };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { ctx, el };
}
const view = (cap, names, youIdx) => ({
  id: cap, max: cap, min: 2, count: names.length, full: names.length >= cap,
  names: names.map((n, i) => ({ name: n, isHost: i === 0, isYou: i === youIdx })),
  youOn: youIdx !== undefined && youIdx >= 0, youHost: youIdx === 0,
});
const cardOf = (el, cap) => el('lt-grid').querySelector('.lt-card[data-cap="' + cap + '"]');

test('renderTable: before the first poll it still draws six tables (2, 3, 4, 7, 6, 5) with 0/N totals and one seat per chair', () => {
  const { ctx, el } = load();
  ctx.renderTable();
  const cards = el('lt-grid').querySelectorAll('.lt-card');
  assert.deepStrictEqual(cards.map((c) => c.dataset.cap), ['2', '3', '4', '7', '6', '5']);
  for (const c of cards) {
    const cap = Number(c.dataset.cap);
    assert.strictEqual(c.querySelector('.lt-title').textContent, 'Table of ' + cap);
    assert.strictEqual(c.querySelector('.lt-total').textContent, '0/' + cap);
    assert.strictEqual(c.querySelectorAll('.lt-seat').length, cap);
    assert.strictEqual(c.querySelector('.lt-sit').textContent, 'Up for a game');
    assert.strictEqual(c.querySelector('.lt-note').textContent, 'Starts by itself at ' + cap);
  }
  assert.ok(el('btn-table-start').classes.has('hidden'));
});

test('renderTable: each table shows its own total, e.g. 3/7, and it is redrawn in place (no duplicate cards)', () => {
  const { ctx, el } = load();
  const tables = [view(7, ['A', 'B', 'C']), view(6, ['D', 'E']), view(5, ['F', 'G', 'H', 'I']), view(4, ['J', 'K', 'L'])];
  ctx.renderTable({ tables, youTable: null });
  ctx.renderTable({ tables, youTable: null });
  assert.strictEqual(el('lt-grid').querySelectorAll('.lt-card').length, 4);
  assert.deepStrictEqual(el('lt-grid').querySelectorAll('.lt-total').map((x) => x.textContent), ['3/7', '2/6', '4/5', '3/4']);
  assert.strictEqual(cardOf(el, 7).querySelectorAll('.lt-seat').filter((s) => !s.classes.has('empty')).length, 3);
  assert.strictEqual(cardOf(el, 5).querySelector('.lt-names').textContent, 'F, G, H, I');
  assert.ok(cardOf(el, 4).querySelectorAll('.lt-seat').filter((s) => s.classes.has('empty')).every((s) => s.dataset.lt === 'join'), 'empty chairs are tappable');
});

test('renderTable: sitting at one table makes the others say "Move here"; your own says "Leave the table"; Start is the host\'s', () => {
  const { ctx, el } = load();
  const tables = [view(7, ['A', 'B']), view(6, ['Me', 'Z'], 0), view(5, []), view(4, ['J'])];
  ctx.renderTable({ tables, youTable: 6 });
  assert.strictEqual(cardOf(el, 6).querySelector('.lt-sit').textContent, 'Leave the table');
  assert.strictEqual(cardOf(el, 6).querySelector('.lt-sit').dataset.lt, 'leave');
  assert.ok(cardOf(el, 6).classes.has('mine'));
  for (const cap of [7, 5, 4]) {
    assert.strictEqual(cardOf(el, cap).querySelector('.lt-sit').textContent, 'Move here');
    assert.strictEqual(cardOf(el, cap).querySelector('.lt-sit').dataset.lt, 'join');
    assert.ok(!cardOf(el, cap).classes.has('mine'));
  }
  // Empty chairs elsewhere still move you; empty chairs at your own table do nothing.
  assert.ok(cardOf(el, 7).querySelectorAll('.lt-seat').filter((s) => s.classes.has('empty')).every((s) => s.dataset.lt === 'join'));
  assert.ok(cardOf(el, 6).querySelectorAll('.lt-seat').filter((s) => s.classes.has('empty')).every((s) => s.dataset.lt === 'none' && s.disabled));
  // The host (first name) of a table with 2+ names can start it.
  assert.ok(!el('btn-table-start').classes.has('hidden'));
  assert.strictEqual(el('btn-table-start').disabled, false);
  assert.ok(el('lobby-table').classes.has('hosting'));
  assert.strictEqual(el('table-hint').textContent, '');
  // Alone at a table: Start is shown but waits for a second name.
  ctx.renderTable({ tables: [view(7, []), view(6, ['Me'], 0), view(5, []), view(4, [])], youTable: 6 });
  assert.strictEqual(el('btn-table-start').disabled, true);
  assert.strictEqual(el('table-hint').textContent, EN.get('upTableNeedTwo'));
  // A non-host just waits.
  ctx.renderTable({ tables: [view(7, []), view(6, ['Z', 'Me'], 1), view(5, []), view(4, [])], youTable: 6 });
  assert.ok(el('btn-table-start').classes.has('hidden'));
  assert.strictEqual(el('table-hint').textContent, EN.get('upTableWaitHost'));
  // Not seated: no Start, no hint, every button says Up for a game.
  ctx.renderTable({ tables: [view(7, []), view(6, ['Z']), view(5, []), view(4, [])], youTable: null });
  assert.ok(el('btn-table-start').classes.has('hidden'));
  assert.ok(el('lt-grid').querySelectorAll('.lt-sit').every((b) => b.textContent === 'Up for a game'));
});

test('renderTable in Spanish: Mesa de N, totals, and the buttons, all without accents', () => {
  const { ctx, el } = load('es');
  ctx.renderTable({ tables: [view(7, ['A']), view(6, []), view(5, []), view(4, [])], youTable: null });
  assert.strictEqual(cardOf(el, 7).querySelector('.lt-title').textContent, 'Mesa de 7');
  assert.strictEqual(cardOf(el, 7).querySelector('.lt-total').textContent, '1/7');
  assert.strictEqual(cardOf(el, 6).querySelector('.lt-sit').textContent, 'Me apunto');
  assert.strictEqual(cardOf(el, 6).querySelector('.lt-note').textContent, 'Empieza sola con 6');
  ctx.renderTable({ tables: [view(7, ['A']), view(6, ['Yo'], 0), view(5, []), view(4, [])], youTable: 6 });
  assert.strictEqual(cardOf(el, 5).querySelector('.lt-sit').textContent, 'Cambiar aqui');
});

test('copy: the new table strings exist in English and Spanish, and Spanish has no accents', () => {
  const keys = ['upTablesIntro', 'tableOfN', 'tableAutoNote', 'upTableMove', 'tableTapToSit', 'tableYouIn', 'tableNoOne', 'tableStarting', 'lobbyMore', 'upTableTitle', 'upTableFull', 'upTableWaitHost'];
  for (const k of keys) {
    assert.ok(EN.has(k), 'EN ' + k);
    assert.ok(ES.has(k), 'ES ' + k);
    assert.doesNotMatch(ES.get(k), /[^\x20-\x7E]/, 'Spanish ' + k + ' has no accents');
  }
  assert.strictEqual(EN.get('tableOfN'), 'Table of {n}');
  assert.strictEqual(ES.get('tableOfN'), 'Mesa de {n}');
  assert.match(EN.get('tableAutoNote'), /\{n\}/);
  assert.doesNotMatch(EN.get('upTableFull') + ES.get('upTableFull'), /\(7\)/, 'no hard-coded seat count');
});

test('tapping: one tap sits (moving you if needed), the same table again stands you up, the filler walks straight in', () => {
  assert.match(APP, /const body = \{ token: state\.lobbyToken, table: cap \};/);
  assert.match(APP, /on \? '\/api\/lobby\/table\/leave' : '\/api\/lobby\/table\/join'/);
  assert.match(APP, /if \(res && res\.started && res\.started\.code && res\.started\.seatId\) \{[\s\S]*?enterTableRoom\(res\.started\.code, res\.started\.seatId\);/);
  assert.match(APP, /\$\('lt-grid'\)\.addEventListener\('click'/);
  assert.match(APP, /\.closest\('\.lt-seat, \.lt-sit'\)/);
  assert.match(APP, /if \(res\.placed && res\.placed\.code && !state\.code\) \{ enterTableRoom\(res\.placed\.code, res\.placed\.seatId\); return; \}/);
  assert.match(APP, /\$\('btn-table-start'\)\.onclick/);
  assert.match(APP, /postJson\('\/api\/lobby\/table\/start'/);
});

test('polling (R50 load fix): fast only while seated, slower otherwise and when hidden; the numbers match the server\'s', () => {
  const num = (name) => Number(new RegExp('const ' + name + ' = (\\d+);').exec(APP)[1]);
  assert.strictEqual(num('LOBBY_POLL_SEATED_MS'), T.POLL_SEATED_MS);
  assert.strictEqual(num('LOBBY_POLL_IDLE_MS'), T.POLL_IDLE_MS);
  assert.strictEqual(num('LOBBY_POLL_HIDDEN_MS'), T.POLL_HIDDEN_MS);
  assert.deepStrictEqual(JSON.parse(/var LT_CAPS = (\[[^\]]*\]);/.exec(APP)[1]), T.TABLE_CAPS, 'client and server agree on the tables');
  // Run the real lobbyDelay().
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
  // A name beyond the 60 shown is counted, not listed, and the self-heal trusts the server's youIn.
  assert.match(APP, /res\.youIn === undefined \? /);
  assert.match(APP, /t\('lobbyMore'\)/);
});

test('layout: two cards per row on phones, three per row on iPad and desktop (six tables, Dec 15), each with a total badge', () => {
  assert.match(CSS, /#lobby-table \.lt-grid \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(CSS, /@media \(min-width: 641px\) and \(min-height: 501px\) \{\s*#lobby-table \.lt-grid \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
  assert.match(CSS, /#lobby-table \.lt-total \{/);
  assert.match(CSS, /#lobby-table \.lt-card\.mine \{/);
  assert.match(CSS, /#lobby-table \.lt-sit \{[^}]*width: 100%;/);
  // The lobby panel scrolls (the page frame stays pinned) now that four tables are taller than a phone.
  assert.match(CSS, /#globby > #lobby-main \{\s*overflow-x: hidden; overflow-y: auto;/);
  assert.match(CSS, /#lobby-main #lobby-players-panel \{ min-height: auto; \}/);
});

test('markup: the old single-felt ids are gone; the board is drawn into #lt-grid, with the intro line', () => {
  const table = HTML.slice(HTML.indexOf('id="lobby-table"'), HTML.indexOf('id="lobby-chat"'));
  for (const id of ['lt-grid', 'table-intro', 'table-hint', 'btn-table-start', 'table-msg']) assert.ok(table.includes('id="' + id + '"'), id);
  for (const gone of ['btn-table-toggle', 'id="lt-felt"', 'id="lt-center"', 'table-count']) assert.ok(!table.includes(gone), gone);
});
