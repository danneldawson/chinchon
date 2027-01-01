'use strict';

// Smoking Break (Dec 25, 2026): Classic close / Chinchon / lay-off rules,
// out at 51, 17-second turn clock metadata.

const { test } = require('node:test');
const assert = require('node:assert');

const modes = require('../src/game-modes');
const { canClose } = require('../src/scoring');
const { createMatch, applyRound, isEliminated } = require('../src/match');
const { timeoutDiscardChoice, highestValueCard } = require('../src/turn');

const c = (rank, suit, deckId = 0) => ({ rank, suit, deckId, id: `${rank}-${suit}-${deckId}` });

const cleanHand = () => [
  c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas'),
  c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
];
const leftoverHand = () => [
  c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
  c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
  c(2, 'Bastos'),
];
const chinchonHand = () => [
  c(1, 'Bastos'), c(2, 'Bastos'), c(3, 'Bastos'), c(4, 'Bastos'),
  c(5, 'Bastos'), c(6, 'Bastos'), c(7, 'Bastos'),
];

test('Smoking Break identity, out at 51, Classic close and Chinchon scoring', () => {
  assert.strictEqual(modes.SMOKING_BREAK, 'smokingBreak');
  assert.strictEqual(modes.eliminationScore('smokingBreak'), 51);
  assert.strictEqual(modes.TURN_CLOCK_MS, 17000);
  assert.strictEqual(modes.TURN_SECONDS, 17);
  assert.strictEqual(modes.hasTurnClock('smokingBreak'), true);
  assert.strictEqual(modes.hasTurnClock('classic'), false);
  assert.strictEqual(modes.chinchonWinsMatch('smokingBreak'), true);
  assert.strictEqual(modes.cleanCloseScore('smokingBreak'), -10);
  assert.strictEqual(modes.closeRequiresClean('smokingBreak'), false);
  assert.strictEqual(modes.allowLayoffs('smokingBreak'), true);
  assert.strictEqual(modes.layoffTurns('smokingBreak'), 2);
  assert.strictEqual(modes.labels('smokingBreak').en, 'Smoking Break');
  assert.strictEqual(modes.labels('smokingBreak').es, 'Pausa de Cigarro');

  assert.ok(canClose(cleanHand(), null, 'smokingBreak').ok);
  assert.strictEqual(canClose(cleanHand(), null, 'smokingBreak').score, -10);
  assert.ok(canClose(leftoverHand(), null, 'smokingBreak').ok);
  assert.strictEqual(canClose(chinchonHand(), null, 'smokingBreak').reason, 'chinchon');

  assert.ok(!isEliminated(50, 'smokingBreak'));
  assert.ok(isEliminated(51, 'smokingBreak'));

  const match = createMatch(['Ana', 'Beto'], 'smokingBreak');
  assert.strictEqual(match.gameMode, 'smokingBreak');
  assert.strictEqual(match.eliminationScore, 51);
  applyRound(match, { valid: true, chinchon: true, winner: 0, scores: [0, 12] });
  assert.strictEqual(match.gameOver, true);
  assert.strictEqual(match.chinchonWinner, true);
  assert.strictEqual(match.winner, 0);
});

test('timeout discard keeps the best leftover hand; lastDrawn is only a tie-break', () => {
  const last = c(3, 'Copas');
  const high = c(12, 'Espadas');
  const state = {
    turn: 0,
    lastDrawn: last,
    hands: [[c(2, 'Bastos'), high, last]],
  };
  // Throwing the 12 leaves leftover 5; throwing lastDrawn 3 leaves leftover 12.
  assert.strictEqual(timeoutDiscardChoice(state).id, high.id);
  state.lastDrawn = null;
  assert.strictEqual(timeoutDiscardChoice(state).id, high.id);
  assert.strictEqual(highestValueCard(state.hands[0]).id, high.id);
});

test('catalog descriptions cover every mode so a later mode can plug in', () => {
  const cat = modes.catalog();
  assert.deepStrictEqual(cat.map((row) => row.id), modes.modeIds());
  for (const row of cat) {
    assert.ok(row.descriptions.en, row.id + ' en');
    assert.ok(row.descriptions.es, row.id + ' es');
    assert.ok(row.rulesHeadings.en, row.id + ' rules heading');
  }
  assert.match(modes.descriptions('classic').en, /out at 101/);
  assert.match(modes.descriptions('minus10').en, /out at 51/);
  assert.match(modes.descriptions('chinchon').en, /out at 76/);
  assert.match(modes.descriptions('smokingBreak').en, /17-second turn clock/);
  assert.match(modes.descriptions('smokingBreak').en, /starts on your turn/);
  assert.match(modes.descriptions('oneKillerRound').en, /1 round/);
  assert.match(modes.descriptions('oneKillerRound').en, /Premier Pass to host/);
  const extra = modes.extraRulesCards(['Classic Mode', 'Minus 10 Mode', 'Chinchon Mode', 'One Killer Round', 'Smoking Break Mode', 'Chin-Poquer']);
  assert.deepStrictEqual(extra, []);
});
