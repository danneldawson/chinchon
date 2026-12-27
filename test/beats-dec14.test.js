// Dannel's beats (Dec 14, 2026): a chin as a table's first hand is dealt,
// a game over when someone goes above 101, each from a shuffled bag.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../public/sound.js');

const sb = (ranks) => ranks.map((r, i) => ({ id: 's' + i, eliminatedRank: r }));
const v = (o) => ({ code: 'ABCD', started: true, gameOver: false, roundEnd: false, roundHistory: [], scoreboard: sb([0, 0, 0]), ...o });

test('every beat file exists', () => {
  for (const f of [...S.BEATS.chin, ...S.BEATS.over]) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', f)), f);
  assert.strictEqual(S.BEATS.chin.length, 19);
  assert.strictEqual(S.BEATS.over.length, 3);
});

test('chin shuffle bag is chin-01.m4a through chin-19.m4a, each present and non-empty', () => {
  const expected = Array.from({ length: 19 }, (_, i) => 'beats/chin-' + String(i + 1).padStart(2, '0') + '.m4a');
  assert.deepStrictEqual([...S.BEATS.chin], expected);
  assert.strictEqual(S.BEATS.chin.length, 19);
  for (const f of S.BEATS.chin) {
    const full = path.join(__dirname, '..', 'public', f);
    assert.ok(fs.existsSync(full), f);
    assert.ok(fs.statSync(full).size > 0, f + ' is empty');
  }
});

test('chin plays on the first hand of a table, not on later hands', () => {
  assert.strictEqual(S.beatForView({ code: 'ABCD', started: false }, v()), 'chin');
  assert.strictEqual(S.beatForView(null, v()), 'chin');
  assert.strictEqual(S.beatForView(v(), v()), null); // an ordinary poll
  assert.strictEqual(S.beatForView(v({ roundEnd: true, roundHistory: [{}] }), v({ roundHistory: [{}] })), 'chin'); // every shuffle (Dec 15)
  assert.strictEqual(S.beatForView(v({ roundHistory: [{}] }), v({ roundHistory: [{}, {}] })), 'chin'); // next hand, end view missed
  assert.strictEqual(S.beatForView(v({ roundHistory: [{}] }), v({ roundHistory: [{}] })), null); // poll mid-hand
  assert.strictEqual(S.beatForView(v(), v({ roundEnd: true, roundHistory: [{}] })), null); // hand ends
  assert.strictEqual(S.beatForView(null, v({ roundHistory: [{}] })), null);
  assert.strictEqual(S.beatForView(v({ gameOver: true, roundHistory: [{}] }), v()), 'chin'); // rematch
});

test('game over plays when someone goes above 101, never on a fresh view', () => {
  assert.strictEqual(S.beatForView(v(), v({ scoreboard: sb([0, 1, 0]), roundHistory: [{}] })), 'over');
  assert.strictEqual(S.beatForView(v({ scoreboard: sb([0, 1, 0]) }), v({ scoreboard: sb([0, 1, 0]) })), null);
  assert.strictEqual(S.beatForView(null, v({ scoreboard: sb([0, 1, 0]), roundHistory: [{}] })), null);
  assert.strictEqual(S.beatForView(v({ scoreboard: sb([0, 1, 0]) }), v({ gameOver: true, scoreboard: sb([2, 1, 0]) })), 'over');
});

test('beats come shuffled, each once per round of the bag, no back-to-back repeat', () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let last = null;
  for (let pass = 0; pass < 4; pass++) {
    const got = S.BEATS.chin.map(() => S.nextBeat('chin', rand));
    assert.deepStrictEqual([...got].sort(), [...S.BEATS.chin].sort());
    assert.notStrictEqual(got[0], last);
    last = got[got.length - 1];
  }
});

test('win beats exist and come one at random from a shuffled bag (Dec 18, 2026)', () => {
  for (const f of S.BEATS.win) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', f)), f);
  assert.strictEqual(S.BEATS.win.length, 3);
  let seed = 13;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let last = null;
  for (let pass = 0; pass < 4; pass++) {
    const got = S.BEATS.win.map(() => S.nextBeat('win', rand));
    assert.deepStrictEqual([...got].sort(), [...S.BEATS.win].sort());
    assert.notStrictEqual(got[0], last);
    last = got[got.length - 1];
  }
});

test('winner hears win beat and loser hears game-over beat on their own device (Dec 18, 2026)', () => {
  const opps = (mine) => [0, 1, 2].map((seat) => ({ seat, name: 'P' + seat, isYou: seat === mine }));
  // Seat 0 wins, Seat 1 goes over 101, Seat 2 was already out earlier
  const prev = v({ scoreboard: sb([0, 0, 1]), opponents: opps(0) });
  const nextBase = { gameOver: true, winner: 'P0', winnerSeat: 0, scoreboard: sb([0, 2, 1]) };
  assert.strictEqual(S.beatForView(prev, v({ ...nextBase, opponents: opps(0) })), 'win', 'winner hears win');
  assert.strictEqual(S.beatForView(v({ scoreboard: sb([0, 0, 1]), opponents: opps(1) }), v({ ...nextBase, opponents: opps(1) })), 'over', 'loser hears over');
  assert.strictEqual(S.beatForView(v({ scoreboard: sb([0, 0, 1]), opponents: opps(2) }), v({ ...nextBase, opponents: opps(2) })), null, 'already-eliminated player does not hear over twice');
  // Chinchon win while everyone is still under 101
  const chWin = { gameOver: true, winner: 'P0', winnerSeat: 0, scoreboard: sb([0, 0, 0]) };
  assert.strictEqual(S.beatForView(v({ opponents: opps(0) }), v({ ...chWin, opponents: opps(0) })), 'win');
  assert.strictEqual(S.beatForView(v({ opponents: opps(1) }), v({ ...chWin, opponents: opps(1) })), 'over');
  // Mid-match elimination in 3-player game: only the eliminated player hears over
  assert.strictEqual(S.beatForView(v({ opponents: opps(0) }), v({ scoreboard: sb([0, 1, 0]), opponents: opps(0) })), null);
  assert.strictEqual(S.beatForView(v({ opponents: opps(1) }), v({ scoreboard: sb([0, 1, 0]), opponents: opps(1) })), 'over');
});
