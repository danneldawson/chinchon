'use strict';
// R47 (Dec 4, 2026, Dannel): closing is not limited by score. A leftover close
// is legal even at 100 or when it would take you over 100; ordinary scoring
// then eliminates anyone at 101 or more. R46 is withdrawn.
const assert = require('node:assert');
const { test } = require('node:test');
const { canClose, allCloseSplits, validateDeclaredClose } = require('../src/scoring');
const { closeOptions, discardCard } = require('../src/turn');
const { createMatch, applyRound } = require('../src/match');
const c = (r, s) => ({ rank: r, suit: s, deckId: 0, id: `${r}-${s}-0` });

// 3+3 + leftover 1 de Copas (value 1)
const kept1 = [c(5, 'Copas'), c(5, 'Espadas'), c(5, 'Bastos'), c(12, 'Copas'), c(12, 'Espadas'), c(12, 'Bastos'), c(1, 'Copas')];
// 3+3 + leftover 3 de Oros (value 3)
const kept3 = [c(2, 'Copas'), c(3, 'Copas'), c(4, 'Copas'), c(12, 'Copas'), c(12, 'Espadas'), c(12, 'Bastos'), c(3, 'Oros')];
// 3+3 + leftover 5 de Oros (value 5)
const kept5 = [c(2, 'Copas'), c(3, 'Copas'), c(4, 'Copas'), c(12, 'Copas'), c(12, 'Espadas'), c(12, 'Bastos'), c(5, 'Oros')];
// 4+3 clean
const clean = [c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas'), c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos')];
const chin = [c(1, 'Bastos'), c(2, 'Bastos'), c(3, 'Bastos'), c(4, 'Bastos'), c(5, 'Bastos'), c(6, 'Bastos'), c(7, 'Bastos')];

test('R47: on 100, a 3+3 close with a leftover of 1 is allowed', () => {
  const v = canClose(kept1, 100);
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.score, 1);
  assert.ok(allCloseSplits(kept1, 100).length > 0);
  const d = validateDeclaredClose(kept1, [kept1.slice(0, 3), kept1.slice(3, 6)], 100);
  assert.strictEqual(d.ok, true);
  assert.strictEqual(d.score, 1);
});

test('R47: a player at 100 may close with a leftover of 3, goes to 103 and is out', () => {
  const v = canClose(kept3, 100);
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.score, 3);
  const d = validateDeclaredClose(kept3, [kept3.slice(0, 3), kept3.slice(3, 6)], 100);
  assert.strictEqual(d.ok, true);
  assert.strictEqual(d.score, 3);

  const m = createMatch(['A', 'B']);
  m.players[0].total = 100;
  m.players[1].total = 50;
  applyRound(m, { valid: true, chinchon: false, scores: [3, 10] });
  assert.strictEqual(m.players[0].total, 103);
  assert.strictEqual(m.players[0].out, true);
  assert.strictEqual(m.players[1].total, 60);
  assert.strictEqual(m.players[1].out, false);
  assert.strictEqual(m.gameOver, true);
  assert.strictEqual(m.winner, 1);
});

test('R47: a player at 99 may close with a leftover of 1, lands on 100 and stays in', () => {
  assert.strictEqual(canClose(kept1, 99).ok, true);
  const m = createMatch(['A', 'B']);
  m.players[0].total = 99;
  m.players[1].total = 50;
  applyRound(m, { valid: true, chinchon: false, scores: [1, 10] });
  assert.strictEqual(m.players[0].total, 100);
  assert.strictEqual(m.players[0].out, false);
  assert.strictEqual(m.gameOver, false);
});

test('a leftover of 5 is still a legal close even when it would take you over 100', () => {
  assert.strictEqual(canClose(kept5, 96).ok, true);
  assert.strictEqual(canClose(kept5, 96).score, 5);
});

test('on 100, a -10 close and a Chinchon are still allowed', () => {
  const v = canClose(clean, 100);
  assert.ok(v.ok); assert.strictEqual(v.score, -10);
  assert.ok(validateDeclaredClose(clean, [clean.slice(0, 4), clean.slice(4)], 100).ok);
  assert.ok(canClose(chin, 100).ok);
  assert.ok(validateDeclaredClose(chin, [chin], 100).ok);
});

test('a bot on 100 may close with a leftover', () => {
  const extra = c(10, 'Oros');
  const state = { phase: 'discard', turn: 0, hands: [[...kept1, extra], []], discard: [], stock: [], active: [0, 1], totals: [100, 0] };
  assert.ok(closeOptions(state).length > 0, 'leftover close is offered on 100');
  const r = discardCard(state, extra, true);
  assert.ok(r.ok);
  assert.ok(r.closed);
  assert.ok(!r.falseClose);
});

test('if everyone reaches 101 in the same round, the lowest total wins', () => {
  const m = createMatch(['A', 'B']);
  m.players[0].total = 100;
  m.players[1].total = 99;
  applyRound(m, { valid: true, chinchon: false, scores: [3, 5] }); // 103 and 104
  assert.strictEqual(m.players[0].out, true);
  assert.strictEqual(m.players[1].out, true);
  assert.strictEqual(m.gameOver, true);
  assert.strictEqual(m.winner, 0);
});
