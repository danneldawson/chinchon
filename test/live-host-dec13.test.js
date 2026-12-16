'use strict';
// R54 (Dec 13, 2026, Dannel): free live play is 2 players. Without the one-time
// "Host live tables up to 7 players" unlock (catalog id 'bigger-rooms', 500
// coins, shop tab Live Host) a host opens private rooms of at most 2 and may sit
// only at the free 2-seat lobby table; the tables are 7, 6, 5 and 2. With the
// unlock: rooms of 3 to 7 and the 7, 6 and 5 seat tables. With coins off,
// nothing is gated. The 2-seat table deals itself on its 2nd seat (R50 rules).
delete process.env.STRIPE_SECRET_KEY;
delete process.env.CHINCHON_COINS;
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createServer, rooms, _internals } = require('../server');
const { mailer, lobbyRef } = _internals;
const shop = require('../public/deck-levels.js');
const HL = require('../src/host-limits');
const T = require('../src/lobby-table');
const H = require('./coins-helpers');
const coins = () => _internals.coinsRef();
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

let k = 0;
function give(accountId) {
  k += 1;
  return coins().creditPurchase({ eventId: 'evt_lh_' + k, sessionId: 'cs_lh_' + k, paymentIntent: 'pi_lh_' + k, accountId, packId: 'coins-600', amountCents: 499 });
}
function reset() {
  rooms.clear();
  lobbyRef.members.clear();
  lobbyRef.board.tables.forEach((t) => { t.entries = []; });
  lobbyRef.placed.clear();
}
const run = (fn) => H.withServer(createServer, async (base) => { reset(); try { await fn(base); } finally { reset(); } });
const enter = async (base, name, cookie) => (await H.api(base, 'POST', '/api/lobby/enter', { name, build: 'x' }, cookie)).json;
const sit = (base, token, table, cookie) => H.api(base, 'POST', '/api/lobby/table/join', { token, table }, cookie);
const newRoom = (base, body, cookie) => H.api(base, 'POST', '/api/room/new', { mode: 'multi', ...body }, cookie);
const join = (base, code, name) => H.api(base, 'POST', '/api/room/join', { code, name });

// ---- engine ----------------------------------------------------------------

test('engine: the free limit is 4 (Dec 15), the unlock allows 5 to 7, coins off gates nothing', () => {
  assert.strictEqual(HL.FREE_ROOM_MAX, 4);
  assert.strictEqual(HL.BIG_ROOM_MAX, 7);
  assert.strictEqual(HL.canHostBig({ coinsOn: true, owned: [] }), false);
  assert.strictEqual(HL.canHostBig({ coinsOn: true, owned: ['bigger-rooms'] }), true);
  assert.strictEqual(HL.canHostBig({ coinsOn: true, owned: [], full: true }), true, 'full-access testers');
  assert.strictEqual(HL.canHostBig({ coinsOn: false, owned: [] }), true, 'coins off: no gate');
  assert.deepStrictEqual(HL.checkRoomSize(undefined, false), { ok: true, max: 4 });
  for (const n of [2, 3, 4]) assert.deepStrictEqual(HL.checkRoomSize(n, false), { ok: true, max: n });
  for (const n of [5, 6, 7]) {
    assert.strictEqual(HL.checkRoomSize(n, false).code, 'needs-live-host', String(n));
    assert.deepStrictEqual(HL.checkRoomSize(n, true), { ok: true, max: n });
  }
  assert.deepStrictEqual(HL.checkRoomSize(undefined, true), { ok: true, max: 7 });
  for (const bad of [1, 8, 'x', 0]) assert.strictEqual(HL.checkRoomSize(bad, true).code, 'bad-size', String(bad));
  assert.deepStrictEqual(T.TABLE_CAPS.map(HL.tableNeedsUnlock), [false, false, false, true, true, true]);
});

test('engine: the 7, 6 and 5 tables refuse a player without the unlock; the 2-table takes them and deals on seat 2', () => {
  const b = T.createBoard();
  for (const cap of [7, 6, 5]) assert.strictEqual(T.boardJoin(b, cap, 'a', null, null, { canBig: false }).code, 'needs-live-host', String(cap));
  assert.strictEqual(T.tableOf(b, 'a'), null, 'nobody was seated');
  assert.strictEqual(T.boardJoin(b, 7, 'a', null, null, { canBig: true }).ok, true, 'with the unlock');
  assert.strictEqual(T.boardJoin(b, 2, 'b', null, null, { canBig: false }).ok, true);
  const r = T.boardJoin(b, 2, 'c', null, null, { canBig: false });
  assert.deepStrictEqual(r.filled.map((e) => e.token), ['b', 'c'], 'the 2nd seat deals the table');
  const v = T.boardView(b, new Map(), 'x', { canBig: false });
  assert.deepStrictEqual(v.tables.map((t) => !!t.locked), [false, false, false, true, true, true]);
  assert.ok(T.boardView(b, new Map(), 'x', { canBig: true }).tables.every((t) => !t.locked));
});

test('catalog: the unlock is one item in the Live Host tab, 200 coins (Dec 15), named for players', () => {
  const it = shop.item('bigger-rooms');
  assert.strictEqual(it.kind, 'unlock');
  assert.strictEqual(it.price, 200);
  assert.strictEqual(it.en, 'Host live tables of 5 to 7 players');
  assert.strictEqual(it.es, 'Organiza mesas en vivo de 5 a 7 jugadores');
  assert.ok(!shop.KINDS.includes('unlock'), 'never equipped');
  assert.doesNotMatch(it.es, /[áéíóúÁÉÍÓÚ]/);
});

// ---- server ----------------------------------------------------------------

test('server: a guest host makes a room of 4 (Dec 15); a fifth player is turned away; asking for 5 needs the unlock', () => run(async (base) => {
  const r = await newRoom(base, { name: 'Anita' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.maxPlayers, 4);
  assert.strictEqual(rooms.get(r.json.code).maxPlayers, 4);
  for (const n of ['Berto', 'Beatriz', 'Bruno']) assert.strictEqual((await join(base, r.json.code, n)).status, 200, n);
  const fifth = await join(base, r.json.code, 'Carla');
  assert.strictEqual(fifth.status, 400);
  assert.strictEqual(fifth.json.code, 'room-full');
  assert.ok(fifth.json.message.en && fifth.json.message.es);
  assert.strictEqual(rooms.get(r.json.code).players.length, 4);
  assert.strictEqual((await newRoom(base, { name: 'Dina', maxPlayers: 3 })).status, 200, 'a room of 3 is free');
  const big = await newRoom(base, { name: 'Dora', maxPlayers: 5 });
  assert.strictEqual(big.status, 403);
  assert.strictEqual(big.json.code, 'needs-live-host');
  assert.strictEqual(big.json.limit, 4);
  assert.match(big.json.message.en, /Host live tables of 5 to 7 players/);
  assert.match(big.json.message.es, /Organiza mesas en vivo de 5 a 7 jugadores/);
  assert.doesNotMatch(big.json.message.es, /[áéíóú]/);
}));

test('server: buying the unlock lets the host open rooms of 5 to 7 (default 7); without it a signed-in host is capped at 4', () => run(async (base) => {
  const a = await H.signUp(base, mailer, 'host-lh@example.com', 'Hostlive');
  assert.strictEqual((await newRoom(base, { name: 'x', maxPlayers: 5 }, a.cookie)).json.code, 'needs-live-host');
  give(a.id);
  const buy = await H.api(base, 'POST', '/api/shop/buy', { item: 'bigger-rooms' }, a.cookie);
  assert.strictEqual(buy.status, 200, JSON.stringify(buy.json));
  assert.ok(buy.json.catalog.find((x) => x.id === 'bigger-rooms').open);
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/buy', { item: 'bigger-rooms' }, a.cookie)).status, 409, 'owned for good, not bought twice');
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/equip', { kind: 'unlock', item: 'bigger-rooms' }, a.cookie)).status, 400, 'nothing to equip');
  const r5 = await newRoom(base, { name: 'x', maxPlayers: 5 }, a.cookie);
  assert.strictEqual(r5.status, 200);
  assert.strictEqual(r5.json.maxPlayers, 5);
  for (const n of ['B', 'C', 'D', 'E']) assert.strictEqual((await join(base, r5.json.code, 'Pl' + n + 'x')).status, 200);
  assert.strictEqual((await join(base, r5.json.code, 'Plfx')).json.code, 'room-full');
  rooms.clear();
  const r7 = await newRoom(base, { name: 'x' }, a.cookie);
  assert.strictEqual(r7.json.maxPlayers, 7);
  assert.strictEqual((await newRoom(base, { name: 'x', maxPlayers: 8 }, a.cookie)).status, 400);
}));

test('server: lobby tables are 2, 3, 4, 7, 6 and 5; a guest is locked out of 7, 6, 5 and plays at the 2-table, which deals itself', () => run(async (base) => {
  const a = await enter(base, 'Plax');
  const b = await enter(base, 'Plbx');
  const st = (await H.api(base, 'GET', '/api/lobby/state?token=' + a.token)).json;
  assert.deepStrictEqual(st.tables.map((t) => [t.id, !!t.locked]), [[2, false], [3, false], [4, false], [7, true], [6, true], [5, true]]);
  for (const cap of [7, 6, 5]) {
    const r = await sit(base, a.token, cap);
    assert.strictEqual(r.status, 403, String(cap));
    assert.strictEqual(r.json.code, 'needs-live-host');
  }
  assert.strictEqual((await sit(base, a.token, undefined)).status, 403, 'no table named means the 7-table, which is locked too');
  const first = await sit(base, a.token, 2);
  assert.strictEqual(first.status, 200);
  assert.strictEqual(first.json.started, undefined, 'one name: waits');
  const done = await sit(base, b.token, 2);
  assert.ok(done.json.started && done.json.started.code, 'the 2nd seat deals the 2-table');
  const room = rooms.get(done.json.started.code);
  assert.strictEqual(room.players.length, 2);
  assert.strictEqual(room.started, true, 'same as every table: dealt at once');
  assert.ok(room.players.every((p) => !p.isBot));
  assert.strictEqual(room.hostId, room.players[0].id);
  assert.deepStrictEqual((await H.api(base, 'GET', '/api/lobby/state?token=' + a.token)).json.placed, { code: room.code, seatId: room.players[0].id });
}));

test('server: with the unlock, a signed-in player sits at the 7-table and sees nothing locked', () => run(async (base) => {
  const a = await H.signUp(base, mailer, 'table-lh@example.com', 'Mesagrande');
  give(a.id);
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/buy', { item: 'bigger-rooms' }, a.cookie)).status, 200);
  const me = await enter(base, 'ignored', a.cookie);
  const st = (await H.api(base, 'GET', '/api/lobby/state?token=' + me.token, null, a.cookie)).json;
  assert.ok(st.tables.every((t) => !t.locked));
  const r = await sit(base, me.token, 7, a.cookie);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.youTable, 7);
}));

// ---- client ----------------------------------------------------------------

test('client: Live Host tab, the unlock card has a note and no Use button, locked tables say how to unlock', () => {
  const strings = (lang) => {
    const start = APP.indexOf('  ' + lang + ': {');
    const body = APP.slice(start, APP.indexOf('\n  },', start));
    return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
  };
  const EN = strings('en');
  const ES = strings('es');
  assert.strictEqual(EN.get('shopTabLiveHost'), 'Extras');
  assert.strictEqual(ES.get('shopTabLiveHost'), 'Extras');
  for (const key of ['shopUnlockNote', 'tableLockedNote', 'tableUnlock', 'tableLockedMsg']) {
    assert.ok(EN.get(key), key);
    assert.ok(ES.get(key), key);
    assert.doesNotMatch(ES.get(key), /[áéíóúÁÉÍÓÚ]/, key);
  }
  assert.match(EN.get('tableLockedNote'), /Host live tables of 5 to 7 players/);
  assert.match(ES.get('tableLockedNote'), /Organiza mesas en vivo de 5 a 7 jugadores/);
  assert.match(EN.get('tableUnlock'), /200 coins/);
  assert.match(ES.get('tableUnlock'), /200 monedas/);
  assert.match(APP, /\{ id: 'unlock', key: 'shopTabLiveHost' \}/);
  assert.match(APP, /if \(it\.kind === 'unlock' && it\.open\) \{/);
  assert.match(APP, /var LT_CAPS = \[2, 3, 4, 7, 6, 5\];/);
  assert.match(APP, /if \(act === 'shop'\) \{ setShopOpen\(true, 'unlock'\); return; \}/);
  assert.match(APP, /res\.code === 'needs-live-host'\) return t\('tableLockedMsg'\)/);
});

test('client: renderTable greys a locked table and turns its button into "Unlock in the shop"; owning the unlock clears it', () => {
  const card = () => {
    const e = { classes: new Set(), dataset: {}, textContent: '', disabled: false, children: [], style: {} };
    e.classList = { toggle: (c, on) => (on ? e.classes.add(c) : e.classes.delete(c)) };
    return e;
  };
  const parts = {};
  const root = card();
  for (const sel of ['.lt-title', '.lt-total', '.lt-names', '.lt-note', '.lt-center', '.lt-sit', '.lt-felt']) parts[sel] = card();
  parts['.lt-felt'].querySelectorAll = () => [];
  parts['.lt-felt'].appendChild = () => {};
  root.querySelector = (s) => parts[s];
  const btn = () => { const b = card(); b.setAttribute = () => {}; b.appendChild = () => {}; return b; };
  const src = APP.slice(APP.indexOf('function ownsLiveHost('), APP.indexOf('function renderTable('));
  const ctx = { state: { coins: { catalog: [{ id: 'bigger-rooms', open: false }] } }, t: (k) => k, document: { createElement: () => btn() }, Math, String, Number, ltColour: () => '#000' };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const v = { id: 7, max: 7, min: 2, names: [], count: 0, full: false, youOn: false, youHost: false, locked: true };
  ctx.ltFillCard(root, v, null);
  assert.ok(root.classes.has('locked'));
  assert.strictEqual(parts['.lt-sit'].dataset.lt, 'shop');
  assert.strictEqual(parts['.lt-sit'].textContent, 'tableUnlock');
  assert.strictEqual(parts['.lt-note'].textContent, 'tableLockedNote');
  ctx.state.coins.catalog[0].open = true; // just bought it; the next full poll has not come yet
  ctx.ltFillCard(root, v, null);
  assert.ok(!root.classes.has('locked'));
  assert.strictEqual(parts['.lt-sit'].dataset.lt, 'join');
});
