'use strict';

// Dec 15, 2026 (Dannel): after someone closes the lay-off goes round the table
// twice, so everyone can lay or shed once the others have laid theirs. "Not
// yet" is gone; an empty hand is counted at once.

const fs = require('fs');
const path = require('path');
const assert = require('node:assert');
const { test } = require('node:test');
const L = require('../src/layoff-interactive');

const c = (r, s, d = 0) => ({ rank: r, suit: s, deckId: d, id: `${r}-${s}-${d}` });
const closer = [c(5, 'Oros'), c(6, 'Oros'), c(7, 'Oros'), c(12, 'Copas'), c(12, 'Espadas'), c(12, 'Bastos'), c(3, 'Oros')];
const a = [c(4, 'Oros'), c(10, 'Bastos'), c(11, 'Bastos'), c(2, 'Espadas'), c(7, 'Copas'), c(10, 'Copas'), c(1, 'Copas')];
const b = [c(2, 'Oros'), c(2, 'Bastos'), c(3, 'Bastos'), c(4, 'Bastos'), c(7, 'Espadas'), c(10, 'Espadas'), c(11, 'Espadas')];
const start = () => L.openPastCloser(L.beginLayoff([closer, a, b], 0), { manualCloser: true });
const run = (lo) => lo.table.findIndex((m) => m.some((x) => x.id === '5-Oros-0'));

test('everyone gets two turns; the closer\'s close was their first', () => {
  const lo = start();
  assert.strictEqual(L.LAYOFF_TURNS, 2);
  assert.strictEqual(L.currentPlayer(lo), 1);
  L.declareReady(lo); // A, round one: holds the 4 back
  L.declareReady(lo); // B, round one: the 2 cannot fit yet
  assert.deepStrictEqual(lo.scores, [null, null, null], 'nobody counted after round one');
  assert.strictEqual(L.currentPlayer(lo), 0, 'the closer\'s second (last) turn');
  L.declareReady(lo);
  assert.strictEqual(lo.scores[0], 3, 'the closer pays the 3 still held');
  assert.strictEqual(L.currentPlayer(lo), 1, 'A, round two');
  assert.ok(L.attachCard(lo, c(4, 'Oros'), run(lo)).ok);
  L.declareReady(lo);
  assert.strictEqual(L.currentPlayer(lo), 2, 'B, round two');
  L.declareReady(lo);
  assert.strictEqual(lo.phase, 'done', 'two rounds, then the round is scored');
});

test('an empty hand is counted at once, with no second round', () => {
  const lo = L.openPastCloser(L.beginLayoff([closer, a, b], 0));
  L.declareReady(lo); // A
  lo.remaining[2] = [];
  const r = L.declareReady(lo); // B holds nothing
  assert.strictEqual(r.scoredPlayer, 2);
  assert.strictEqual(lo.scores[2], 0);
});

test('the old Not yet call can no longer stall the round', () => {
  const lo = start();
  for (let i = 0; i < 6 && lo.phase === 'layoff'; i++) L.passTurn(lo);
  assert.strictEqual(lo.phase, 'done');
});

test('server: laying your last card ends your turn by itself', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /function afterLayoffAction[\s\S]{0,700}\.length === 0\)[\s\S]{0,80}declareReady\(lo\)/);
  assert.match(src, /yourLastTurn:/);
});

test('client: no Not yet button; the one button says when it counts you', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(app, /passBtn\.classList\.add\('hidden'\);/);
  assert.match(app, /lo\.yourLastTurn === false \? t\('doneRound'\) : t\('ready'\)/);
});
