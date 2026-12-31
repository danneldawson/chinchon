'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { FAMILY_BOTS, CHIN_ONE, isBotName, createBotRecords } = require('../src/family-bots');

test('Dec 27 bot renames and emoji removal apply cleanly', () => {
  const names = FAMILY_BOTS.map((b) => b.name);
  for (const expected of ['Kika.Bot', 'Mary.Bot', 'Nidia.Bot', 'Kiki.Bot', 'MariaGoya.Bot']) {
    assert.ok(names.includes(expected), `${expected} is in FAMILY_BOTS`);
    assert.strictEqual(isBotName(expected), true);
  }
  for (const removed of ['Matea.Bot', 'Chon.Bot', 'Tibursio.Bot', 'Clavillazo.Bot']) {
    assert.ok(!names.includes(removed), `${removed} removed from FAMILY_BOTS`);
  }
  assert.strictEqual(CHIN_ONE.name, 'Wanape.Bot');
  assert.strictEqual(isBotName('Wanape'), true);
  assert.strictEqual(isBotName('ChinOne'), false);

  for (const b of FAMILY_BOTS.concat([CHIN_ONE])) {
    assert.strictEqual(b.emoji, '', `${b.name} has no emoji`);
  }
});

test('createBotRecords migrates legacy bot names on restore', () => {
  const recs = createBotRecords();
  recs.restore({
    'Matea.Bot': { games: 4, wins: 2, xp: 120 },
    'Chon.Bot': { games: 1, wins: 0, xp: 20 },
  });
  assert.strictEqual(recs.get('Kika.Bot').games, 4);
  assert.strictEqual(recs.get('Mary.Bot').games, 1);
});

test('Dec 31: Lety.Bot is renamed Nidia.Bot and keeps any saved record', () => {
  const names = FAMILY_BOTS.map((b) => b.name);
  assert.ok(names.includes('Nidia.Bot'));
  assert.ok(!names.includes('Lety.Bot'));
  assert.strictEqual(isBotName('Nidia'), true);
  const recs = createBotRecords();
  recs.restore({ 'Lety.Bot': { games: 2, wins: 1, xp: 300 } });
  assert.strictEqual(recs.get('Nidia.Bot').xp, 300);
});
