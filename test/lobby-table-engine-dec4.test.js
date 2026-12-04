'use strict';
// R49 (Dec 4, 2026): the "Up for a game" table, engine layer. Pure helpers.

const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/lobby-table');

const members = (names, now = 1000) => new Map(names.map((n) => [n, { token: n, name: n.toUpperCase(), lastSeen: now, at: now }]));

test('constants follow R9: up to 7 seats, 2 needed to start', () => {
  assert.strictEqual(T.MAX_SEATS, 7);
  assert.strictEqual(T.MIN_TO_START, 2);
});

test('one tap joins; a second tap never doubles the name', () => {
  const t = T.createTable();
  assert.deepStrictEqual(T.join(t, 'a', null), { ok: true, already: false });
  assert.deepStrictEqual(T.join(t, 'a', null), { ok: true, already: true });
  assert.strictEqual(t.entries.length, 1);
});

test('the first name is the host; others keep adding in tap order', () => {
  const t = T.createTable();
  ['a', 'b', 'c'].forEach((k) => T.join(t, k));
  assert.strictEqual(T.hostToken(t), 'a');
  const v = T.view(t, members(['a', 'b', 'c']), 'b');
  assert.deepStrictEqual(v.names.map((n) => n.name), ['A', 'B', 'C']);
  assert.deepStrictEqual(v.names.map((n) => n.isHost), [true, false, false]);
  assert.deepStrictEqual(v.names.map((n) => n.isYou), [false, true, false]);
  assert.strictEqual(v.youOn, true);
  assert.strictEqual(v.youHost, false);
});

test('cap 7: the eighth tap is refused and nobody is displaced', () => {
  const t = T.createTable();
  for (let i = 0; i < 7; i++) assert.ok(T.join(t, 'p' + i).ok);
  const r = T.join(t, 'p7');
  assert.strictEqual(r.error, 'full');
  assert.strictEqual(r.status, 409);
  assert.strictEqual(t.entries.length, 7);
  assert.strictEqual(T.view(t, members([]), 'p7').full, true);
});

test('one tap leaves; leaving when not on the table is harmless', () => {
  const t = T.createTable();
  T.join(t, 'a'); T.join(t, 'b');
  assert.deepStrictEqual(T.leave(t, 'b'), { ok: true, was: true });
  assert.deepStrictEqual(T.leave(t, 'b'), { ok: true, was: false });
  assert.strictEqual(t.entries.length, 1);
});

test('when the host leaves, the next name becomes host', () => {
  const t = T.createTable();
  ['a', 'b', 'c'].forEach((k) => T.join(t, k));
  T.leave(t, 'a');
  assert.strictEqual(T.hostToken(t), 'b');
  assert.strictEqual(T.view(t, members(['b', 'c']), 'b').youHost, true);
});

test('a lone host cannot start: at least 2 names are required', () => {
  const t = T.createTable();
  T.join(t, 'a');
  assert.deepStrictEqual(T.canStart(t, 'a'), { error: 'need 2 or more players to start', status: 400 });
  T.join(t, 'b');
  assert.deepStrictEqual(T.canStart(t, 'a'), { ok: true });
});

test('only the host can start', () => {
  const t = T.createTable();
  T.join(t, 'a'); T.join(t, 'b');
  assert.strictEqual(T.canStart(t, 'b').status, 403);
  assert.strictEqual(T.canStart(t, 'zzz').status, 403);
  assert.strictEqual(T.canStart(t, null).status, 403);
});

test('prune drops a stale name, a name that left the lobby, and a player now in a room', () => {
  const t = T.createTable();
  ['fresh', 'stale', 'gone', 'busy'].forEach((k) => T.join(t, k));
  const m = members(['fresh', 'stale', 'busy'], 100000);
  m.get('stale').lastSeen = 100000 - T.STALE_MS - 1;
  const gone = T.prune(t, m, 100000, (tok) => tok === 'busy');
  assert.deepStrictEqual(gone.sort(), ['busy', 'gone', 'stale']);
  assert.deepStrictEqual(t.entries.map((e) => e.token), ['fresh']);
});

test('a stale host hands the table to the next name', () => {
  const t = T.createTable();
  ['a', 'b'].forEach((k) => T.join(t, k));
  const m = members(['a', 'b'], 100000);
  m.get('a').lastSeen = 1; m.get('a').at = 1;
  T.prune(t, m, 100000);
  assert.strictEqual(T.hostToken(t), 'b');
});

test('takeAll hands back everyone in order and clears the table straight away', () => {
  const t = T.createTable();
  T.join(t, 'a', 'acc1'); T.join(t, 'b'); T.join(t, 'c');
  const all = T.takeAll(t);
  assert.deepStrictEqual(all.map((e) => e.token), ['a', 'b', 'c']);
  assert.strictEqual(all[0].accountId, 'acc1');
  assert.strictEqual(t.entries.length, 0);
  assert.strictEqual(T.hostToken(t), null);
  // A new group can sign up at once.
  assert.ok(T.join(t, 'x').ok);
  assert.strictEqual(T.hostToken(t), 'x');
});

test('the view for someone not on the table says so', () => {
  const t = T.createTable();
  T.join(t, 'a');
  const v = T.view(t, members(['a', 'z']), 'z');
  assert.strictEqual(v.youOn, false);
  assert.strictEqual(v.youHost, false);
  assert.strictEqual(v.count, 1);
  assert.strictEqual(v.max, 7);
});
