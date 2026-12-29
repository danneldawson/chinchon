'use strict';

// Smoking Break (Dec 29, 2026): per-turn limit is 17 seconds. Other modes
// keep no turn clock.

const { test } = require('node:test');
const assert = require('node:assert');

const modes = require('../src/game-modes');

test('Smoking Break turn limit is 17,000 ms and other modes stay untimed', () => {
  assert.strictEqual(modes.TURN_SECONDS, 17);
  assert.strictEqual(modes.TURN_CLOCK_MS, 17000);
  assert.strictEqual(modes.hasTurnClock('smokingBreak'), true);

  const catalog = modes.catalog();
  const smoking = catalog.find((m) => m.id === 'smokingBreak');
  assert.ok(smoking, 'Smoking Break is in the catalog');
  assert.strictEqual(smoking.turnSeconds, 17);

  for (const id of ['classic', 'minus10', 'chinchon', 'oneKillerRound']) {
    assert.strictEqual(modes.hasTurnClock(id), false, id + ' has no turn clock');
    const row = catalog.find((m) => m.id === id);
    assert.ok(row, id + ' is in the catalog');
    assert.strictEqual(row.turnSeconds, null, id + ' turnSeconds stays null');
  }
});
