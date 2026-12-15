'use strict';

// Dec 9, 2026 (Dannel, refines R44): "the game handling my leftover keeps me
// from possibly putting it in another player's meld and get zero points,
// that's what the not yet button is for". A human closer with a leftover gets
// Lay, Ready and Not yet when the lay-off wraps back to them. Bots keep the
// automatic last word, and a clean -10 close is still counted at once.

const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/layoff-interactive');

const c = (rank, suit) => ({ id: `${rank}-${suit}-0`, rank, suit });
const closer = [c(5, 'Oros'), c(6, 'Oros'), c(7, 'Oros'), c(11, 'Copas'), c(11, 'Espadas'), c(11, 'Bastos'), c(2, 'Oros')];
const a = [c(3, 'Oros'), c(12, 'Copas'), c(10, 'Bastos'), c(2, 'Copas'), c(4, 'Espadas'), c(6, 'Bastos'), c(1, 'Espadas')];
const b = [c(4, 'Oros'), c(12, 'Bastos'), c(10, 'Copas'), c(3, 'Copas'), c(7, 'Espadas'), c(5, 'Bastos'), c(1, 'Copas')];
const declared = [closer.slice(0, 3), closer.slice(3, 6)];
const start = (opts) => L.openPastCloser(L.beginLayoff([closer, a, b], 0, null, declared), opts);
const oros = (lo) => lo.table.findIndex((m) => m.every((x) => x.suit === 'Oros'));

// Dec 15, 2026 (Dannel): "Not yet" is gone; the lay-off goes round twice.
// The close was the closer's first turn, so the wrap is their last.
test('a human closer gets one more turn on the wrap; what is left then is counted', () => {
  const lo = start({ manualCloser: true });
  assert.strictEqual(L.currentPlayer(lo), 1, 'the lay-off still opens with the next player');
  L.declareReady(lo); // A: round one (the 3 does not fit 5-6-7 yet)
  assert.strictEqual(lo.scores[1], null, 'A is not counted after round one');
  assert.ok(L.attachCard(lo, c(4, 'Oros'), oros(lo)).ok, 'B sheds the 4');
  L.declareReady(lo);
  assert.strictEqual(L.currentPlayer(lo), 0, 'the wrap comes back to the closer');
  assert.ok(!L.attachCard(lo, c(2, 'Oros'), oros(lo)).ok, 'the 2 does not fit 4-5-6-7 yet');
  L.declareReady(lo);
  assert.strictEqual(lo.scores[0], 2, 'second turn over: the closer pays the 2');
  assert.strictEqual(L.currentPlayer(lo), 1, 'A gets round two');
  assert.ok(L.attachCard(lo, c(3, 'Oros'), oros(lo)).ok, 'A sheds the 3 now that the 4 is down');
  L.declareReady(lo);
  assert.notStrictEqual(lo.scores[1], null, 'A is counted after round two');
  L.declareReady(lo); // B: round two
  assert.strictEqual(lo.phase, 'done');
});

test('without manualCloser (bots) the closer keeps the automatic last word', () => {
  const lo = start();
  L.passTurn(lo);
  L.attachCard(lo, c(4, 'Oros'), oros(lo));
  L.declareReady(lo);
  assert.strictEqual(L.currentPlayer(lo), 1, 'the closer was played for and counted');
  assert.strictEqual(lo.scores[0], 2, 'the 2 did not fit yet, so it is counted');
});

test('a clean close is still counted at once, even for a human', () => {
  const clean = [c(4, 'Oros'), c(5, 'Oros'), c(6, 'Oros'), c(7, 'Oros'), c(11, 'Copas'), c(11, 'Espadas'), c(11, 'Bastos')];
  const lo = L.openPastCloser(L.beginLayoff([clean, a, b], 0, null, [clean.slice(0, 4), clean.slice(4)]), { manualCloser: true });
  assert.strictEqual(lo.ready[0], true);
  assert.strictEqual(lo.scores[0], -10);
});

test('Lay selected hides with fewer than three cards in hand (Dec 9, Dannel)', () => {
  const APP = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(APP, /const canLayMeld = \(lo\.yourRemaining \|\| \[\]\)\.length >= 3;\s*(\/\/.*\s*)*layBtn\.classList\.toggle\('hidden', !myTurn \|\| !canLayMeld\);/);
});
