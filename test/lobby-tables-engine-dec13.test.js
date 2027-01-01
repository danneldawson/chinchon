'use strict';
// R50 (Dec 13, 2026, Dannel): four lobby tables that deal by themselves when
// full. R54 (same day) made the last one a free 2-seat table: 7, 6, 5 and 2. Engine layer: pure helpers, no I/O.

const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/lobby-table');

const members = (names, now = 1000) => new Map(names.map((n) => [n, { token: n, name: n.toUpperCase(), lastSeen: now, at: now }]));
const total = (b) => b.tables.reduce((n, t) => n + t.entries.length, 0);

test('six tables (Dec 15): 2, 3, 4, 7, 6 and 5 seats, in that order (free tables first)', () => {
  assert.deepStrictEqual(T.TABLE_CAPS, [2, 3, 4, 7, 6, 5]);
  const b = T.createBoard();
  assert.deepStrictEqual(b.tables.map((t) => t.cap), [2, 3, 4, 7, 6, 5]);
  assert.strictEqual(T.DEFAULT_TABLE, 7, 'a join with no table named still means the 7-table');
  assert.ok(b.tables.every((t) => t.entries.length === 0));
  assert.strictEqual(T.MAX_SEATS, 7, 'R9 is unchanged: never more than 7');
});

test('sitting is idempotent, and a player sits at ONE table at a time (moving frees the old seat)', () => {
  const b = T.createBoard();
  assert.strictEqual(T.boardJoin(b, 7, 'a').already, false);
  assert.strictEqual(T.boardJoin(b, 7, 'a').already, true);
  assert.strictEqual(total(b), 1);
  const r = T.boardJoin(b, 5, 'a');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.moved, true);
  assert.strictEqual(T.tableByCap(b, 7).entries.length, 0, 'the 7-table seat is free again');
  assert.strictEqual(T.tableByCap(b, 5).entries.length, 1);
  assert.strictEqual(T.tableOf(b, 'a').cap, 5);
  assert.strictEqual(total(b), 1);
});

test('an unknown table is refused and nothing changes', () => {
  const b = T.createBoard();
  T.boardJoin(b, 7, 'a');
  for (const bad of [1, 8, 0, 'x', null, -1]) {
    const r = T.boardJoin(b, bad, 'a');
    assert.strictEqual(r.status, 400, String(bad));
  }
  assert.strictEqual(T.tableOf(b, 'a').cap, 7, 'a bad tap never moves anyone');
  assert.strictEqual(T.boardJoin(b, 7, '').status, 400, 'no token');
});

test('the last seat fills the table: it is handed back in tap order and clears for a new group', () => {
  for (const cap of T.TABLE_CAPS) {
    const b = T.createBoard();
    for (let i = 0; i < cap - 1; i++) {
      const r = T.boardJoin(b, cap, 'p' + i, i === 0 ? 'acc' : null);
      assert.strictEqual(r.filled, undefined, 'not yet (seat ' + (i + 1) + ' of ' + cap + ')');
    }
    const last = T.boardJoin(b, cap, 'p' + (cap - 1));
    assert.ok(last.filled, 'table of ' + cap + ' deals on its last seat');
    assert.deepStrictEqual(last.filled.map((e) => e.token), Array.from({ length: cap }, (_, i) => 'p' + i));
    assert.strictEqual(last.filled[0].accountId, 'acc', 'the account rides along');
    assert.strictEqual(T.tableByCap(b, cap).entries.length, 0, 'cleared at once');
    // A new group can sit down straight away, and the old group is gone.
    assert.strictEqual(T.boardJoin(b, cap, 'q0').ok, true);
    assert.strictEqual(T.hostToken(T.tableByCap(b, cap)), 'q0');
  }
});

test('the deck pick rides along with the seat (host deck is read from the first name)', () => {
  const b = T.createBoard();
  T.boardJoin(b, 5, 'a', null, 'hispania');
  T.boardJoin(b, 5, 'b');
  T.boardJoin(b, 5, 'c');
  T.boardJoin(b, 5, 'd');
  const r = T.boardJoin(b, 5, 'e');
  assert.strictEqual(r.filled[0].deck, 'hispania');
  assert.strictEqual(r.filled[1].deck, undefined);
});

test('moving into the last seat of another table deals that table and frees the seat you left', () => {
  const b = T.createBoard();
  T.boardJoin(b, 7, 'm');          // m sits at the 7-table
  T.boardJoin(b, 2, 'a');
  const r = T.boardJoin(b, 2, 'm'); // m moves to the 2-table: its 2nd seat
  assert.ok(r.moved);
  assert.deepStrictEqual(r.filled.map((e) => e.token), ['a', 'm']);
  assert.strictEqual(total(b), 0, 'both tables are empty: nobody is left half-seated');
});

test('a full table never displaces anyone and never over-fills (defensive: it cannot normally exist)', () => {
  const b = T.createBoard();
  const t2 = T.tableByCap(b, 2);
  ['a', 'b'].forEach((k) => t2.entries.push({ token: k, accountId: null })); // forced, as a race would
  T.boardJoin(b, 7, 'x');
  const r = T.boardJoin(b, 2, 'x');
  assert.strictEqual(r.error, 'full');
  assert.strictEqual(r.status, 409);
  assert.strictEqual(t2.entries.length, 2, 'not over-filled');
  assert.strictEqual(T.tableOf(b, 'x').cap, 7, 'the refused player stays where they were');
});

test('race: many taps in any order never over-fill, never double-start, and never seat a name twice', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const b = T.createBoard();
  const started = [];
  for (let step = 0; step < 4000; step++) {
    const tok = 'p' + Math.floor(rnd() * 30);
    const op = rnd();
    if (op < 0.8) {
      const cap = T.TABLE_CAPS[Math.floor(rnd() * T.TABLE_CAPS.length)];
      const r = T.boardJoin(b, cap, tok);
      if (r.filled) started.push({ cap, tokens: r.filled.map((e) => e.token) });
    } else T.boardLeave(b, tok);
    for (const t of b.tables) assert.ok(t.entries.length < t.cap, 'table of ' + t.cap + ' is never left full');
    const seen = new Set();
    for (const t of b.tables) for (const e of t.entries) { assert.ok(!seen.has(e.token), 'one table at a time'); seen.add(e.token); }
  }
  assert.ok(started.length > 20, 'plenty of tables dealt in the run');
  for (const s of started) {
    assert.strictEqual(s.tokens.length, s.cap, 'each group is exactly the table size');
    assert.strictEqual(new Set(s.tokens).size, s.cap, 'no name twice in a group');
  }
});

test('manual Start still works: the host of the table they sit at, with 2+ names', () => {
  const b = T.createBoard();
  assert.strictEqual(T.boardCanStart(b, 'a').status, 403, 'not seated');
  T.boardJoin(b, 6, 'a');
  assert.strictEqual(T.boardCanStart(b, 'a').status, 400, 'a lone host needs 2');
  T.boardJoin(b, 6, 'b');
  assert.strictEqual(T.boardCanStart(b, 'b').status, 403, 'only the host');
  const ok = T.boardCanStart(b, 'a');
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.table.cap, 6);
  assert.deepStrictEqual(T.takeAll(ok.table).map((e) => e.token), ['a', 'b']);
  assert.strictEqual(T.tableByCap(b, 6).entries.length, 0);
});

test('prune works across all four tables (stale, gone, or now in a room)', () => {
  const b = T.createBoard();
  T.boardJoin(b, 7, 'fresh'); T.boardJoin(b, 6, 'stale'); T.boardJoin(b, 5, 'gone'); T.boardJoin(b, 2, 'busy');
  const m = members(['fresh', 'stale', 'busy'], 100000);
  m.get('stale').lastSeen = 100000 - T.STALE_MS - 1;
  const gone = T.boardPrune(b, m, 100000, (tok) => tok === 'busy');
  assert.deepStrictEqual(gone.sort(), ['busy', 'gone', 'stale']);
  assert.strictEqual(total(b), 1);
  assert.strictEqual(T.tableOf(b, 'fresh').cap, 7);
});

test('the board view carries all four totals and which table you are at', () => {
  const b = T.createBoard();
  T.boardJoin(b, 7, 'a'); T.boardJoin(b, 7, 'b'); T.boardJoin(b, 5, 'c');
  const v = T.boardView(b, members(['a', 'b', 'c']), 'c');
  assert.deepStrictEqual(v.tables.map((t) => [t.id, t.max, t.count]), [[2, 2, 0], [3, 3, 0], [4, 4, 0], [7, 7, 2], [6, 6, 0], [5, 5, 1]]);
  assert.strictEqual(v.youTable, 5);
  assert.deepStrictEqual(v.tables.map((t) => t.youOn), [false, false, false, false, false, true]);
  assert.strictEqual(v.tables.find((t) => t.id === 5).youHost, true);
  assert.strictEqual(T.boardView(b, members(['a', 'b', 'c']), 'zzz').youTable, null);
});

test('the signature changes whenever who sits where changes, and only then', () => {
  const b = T.createBoard();
  const s0 = T.boardSignature(b);
  T.boardJoin(b, 7, 'a');
  const s1 = T.boardSignature(b);
  assert.notStrictEqual(s0, s1);
  assert.strictEqual(T.boardSignature(b), s1, 'stable when nothing changes');
  T.boardJoin(b, 6, 'a');
  assert.notStrictEqual(T.boardSignature(b), s1, 'moving changes it');
  T.boardLeave(b, 'a');
  assert.strictEqual(T.boardSignature(b), s0);
});

test('poll timing (R50 load fix): seated polls fast, others slow; the stale timeout stays far above the seated rate', () => {
  assert.strictEqual(T.POLL_SEATED_MS, 2000, 'the hand-off feel is unchanged for seated players');
  assert.ok(T.POLL_SEATED_MS < T.POLL_IDLE_MS && T.POLL_IDLE_MS < T.POLL_HIDDEN_MS);
  assert.ok(T.POLL_IDLE_MS <= 5000, 'an idle visible player still polls within 5s');
  // Only seated names are pruned, and they poll every POLL_SEATED_MS.
  assert.ok(T.STALE_MS >= 10 * T.POLL_SEATED_MS, 'at least 10 missed seated polls before a name drops');
});

test('order change (Dec 13): tables are found by size, so seats stay on their own table', () => {
  // A board built in the old order keeps every seat on the table it was taken at.
  const old = T.createBoard([7, 6, 5, 2]);
  T.boardJoin(old, 6, 'a'); T.boardJoin(old, 2, 'b'); T.boardJoin(old, 7, 'c');
  assert.strictEqual(T.tableOf(old, 'a').cap, 6);
  assert.strictEqual(T.tableOf(old, 'b').cap, 2);
  const b = T.createBoard();
  T.boardJoin(b, 6, 'a'); T.boardJoin(b, 2, 'b'); T.boardJoin(b, 5, 'c');
  const v = T.boardView(b, members(['a', 'b', 'c']), 'b');
  assert.deepStrictEqual(v.tables.map((t) => [t.id, t.count]), [[2, 1], [3, 0], [4, 0], [7, 0], [6, 1], [5, 1]]);
  assert.strictEqual(v.youTable, 2);
  // Moving names the target table by size: from the 2-table to the 5-table.
  const r = T.boardJoin(b, 5, 'b');
  assert.strictEqual(r.moved, true);
  assert.strictEqual(T.tableOf(b, 'b').cap, 5);
  assert.strictEqual(T.tableByCap(b, 2).entries.length, 0);
});
