'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { FAMILY_BOTS, CHIN_ONE, isBotName, findFamilyBot, rollBotMood, createBotRecords } = require('../src/family-bots');
const bot = require('../src/bot');
const { _internals } = require('../server');

const c = (rank, suit) => ({ rank, suit, id: `${rank}-${suit}` });

test('AnaLorena.Bot is in FAMILY_BOTS, Lorena stays free, and Spanish bios have no accents', () => {
  const ana = findFamilyBot('AnaLorena.Bot');
  assert.ok(ana, 'AnaLorena.Bot must be in FAMILY_BOTS');
  assert.equal(ana.lostKid, true);
  assert.equal(isBotName('AnaLorena.Bot'), true);
  assert.equal(isBotName('AnaLorena'), true);
  assert.equal(isBotName('Lorena'), false);
  assert.equal(isBotName('Wanape.Bot'), true);

  for (const fb of FAMILY_BOTS) {
    assert.ok(fb.bio && fb.bio.en && fb.bio.es, `bio missing for ${fb.name}`);
    assert.equal(/[áéíóúÁÉÍÓÚüÜ]/.test(fb.bio.es), false, `Spanish bio for ${fb.name} has accents: ${fb.bio.es}`);
  }
});

test('bot records track games, wins, XP, levels, and snapshot/restore; ChinOne is never tracked', () => {
  const recs = createBotRecords();
  assert.equal(recs.get(CHIN_ONE.name), null);
  const sun = findFamilyBot('Sunilde.Bot');
  const gri = findFamilyBot('Grisel.Bot');

  const match = { gameOver: true, winner: 1, chinchonWinner: false, players: [{}, {}, {}] };
  const seats = [
    { isBot: false, accountId: 'acc1' },
    { isBot: true, bot: sun },
    { isBot: true, bot: gri },
  ];
  const out = recs.recordMatch(match, seats);
  assert.equal(out.length, 2);
  assert.deepEqual(recs.get(sun.name), { games: 1, wins: 1, xp: 500, level: 0 });
  assert.deepEqual(recs.get(gri.name), { games: 1, wins: 0, xp: 250, level: 0 });

  // 4 Classic Chinchon wins = 4,000 XP (plus the earlier 500 = 4,500 -> level 4)
  const chMatch = { gameOver: true, winner: 1, chinchonWinner: true, players: [{}, {}, {}] };
  for (let i = 0; i < 4; i++) recs.recordMatch(chMatch, seats);
  assert.equal(recs.get(sun.name).xp, 4500);
  assert.equal(recs.get(sun.name).level, 4);

  // ChinOne never gets a record even if seated in a match.
  recs.recordMatch({ gameOver: true, winner: 1, chinchonWinner: true, players: [{}, {}] }, [
    { isBot: false },
    { isBot: true, bot: CHIN_ONE },
  ]);
  assert.equal(recs.get(CHIN_ONE.name), null);

  // Snapshot / restore round-trip
  const snap = recs.snapshot();
  const recs2 = createBotRecords();
  recs2.restore(snap);
  assert.deepEqual(recs2.get(sun.name), recs.get(sun.name));
  assert.deepEqual(recs2.get(gri.name), recs.get(gri.name));
});

test('rollBotMood keeps ChinOne calm, AnaLorena lostKid, and varies family bots', () => {
  assert.deepEqual(rollBotMood(CHIN_ONE, () => 0.01), { skill: 'cautious', risky: false, lostKid: false });
  const ana = findFamilyBot('AnaLorena.Bot');
  assert.equal(rollBotMood(ana, () => 0.99).lostKid, true);

  const sun = findFamilyBot('Sunilde.Bot');
  const m1 = rollBotMood(sun, () => 0.05);
  const m2 = rollBotMood(sun, () => 0.85);
  assert.equal(m1.risky, true);
  assert.equal(m2.risky, false);
  assert.notEqual(m1.skill, m2.skill);
});

test('AnaLorena.Bot (lostKid) makes erratic draws/discards but still closes on clean -10', () => {
  const hand = [c(1, 'oros'), c(2, 'oros'), c(3, 'oros'), c(5, 'copas'), c(6, 'copas'), c(7, 'copas'), c(12, 'espadas')];
  const state = { turn: 0, hands: [hand], discard: [c(11, 'bastos')], stock: [c(4, 'bastos')] };
  assert.equal(bot.chooseDraw(state, 'lost', { lostKid: true, rng: () => 0.1 }), 'discard');
  assert.equal(bot.chooseDraw(state, 'lost', { lostKid: true, rng: () => 0.49 }), 'discard');
  assert.equal(bot.chooseDraw(state, 'lost', { lostKid: true, rng: () => 0.5 }), 'stock');
  assert.equal(bot.chooseDraw(state, 'lost', { lostKid: true, rng: () => 0.9 }), 'stock');

  // Clean -10 close still taken
  const cleanOpts = [{ discard: c(12, 'espadas'), score: -10, reason: 'clean' }];
  assert.ok(bot.shouldClose(state, 'lost', cleanOpts, { lostKid: true, rng: () => 0.99 }));

  // Normal leftover rarely closes
  const normOpts = [{ discard: c(12, 'espadas'), score: 4, reason: 'low' }];
  assert.equal(bot.shouldClose(state, 'lost', normOpts, { lostKid: true, rng: () => 0.9 }), null);
});

test('level habits: level 2 closes earlier, level 3 avoids feeding recentTakenRanks', () => {
  const state = { turn: 0, hands: [[c(7, 'oros'), c(7, 'copas'), c(1, 'espadas'), c(2, 'espadas'), c(3, 'espadas'), c(4, 'bastos'), c(5, 'bastos'), c(6, 'bastos')]], discard: [], stock: [] };
  const opts = [{ discard: c(7, 'oros'), score: 4, reason: 'low' }];
  // Balanced at level 0 holds score 4; at level 2 (when habit fires, rng >= 0.2) closes.
  assert.equal(bot.shouldClose(state, 'balanced', opts, { level: 0, rng: () => 0.5 }), null);
  assert.ok(bot.shouldClose(state, 'balanced', opts, { level: 2, rng: () => 0.5 }));

  // Level 3 blocking: two equal-deadwood high cards (10 oros and 10 copas vs 11 espadas? Use two 10s of different ranks? Same value 10: 10 and 11 have value 10)
  const blockHand = [
    c(1, 'oros'), c(2, 'oros'), c(3, 'oros'),
    c(5, 'copas'), c(6, 'copas'), c(7, 'copas'),
    c(10, 'espadas'), c(11, 'bastos'),
  ];
  const blockState = { turn: 0, hands: [blockHand], discard: [], stock: [] };
  // Both 10 and 11 have cardValue 10 and leave same deadwood; if 10 was recently taken, level 3 throws 11 instead.
  const pick = bot.chooseDiscard(blockState, { level: 3, recentTakenRanks: [10], rng: () => 0.5 });
  assert.equal(pick.rank, 11);
});

test('server serializes level + botCard for family bots, null for ChinOne, and persists familyBots in snapshot', () => {
  _internals.botRecords.reset();
  const rFree = _internals.createRoom({ mode: 'solo', name: 'Dannel', bots: 1, family: false });
  const vFree = _internals.serialize(rFree, rFree.players[0].id, 0);
  const chinOpp = vFree.opponents.find((o) => o.isBot);
  assert.equal(chinOpp.name, 'Wanape.Bot');
  assert.equal(chinOpp.level, null);
  assert.equal(chinOpp.botCard, null);

  const rFam = _internals.createRoom({ mode: 'solo', name: 'Dannel', bots: 2, family: true });
  const vFam = _internals.serialize(rFam, rFam.players[0].id, 0);
  const famOpps = vFam.opponents.filter((o) => o.isBot);
  assert.equal(famOpps.length, 2);
  for (const o of famOpps) {
    assert.equal(typeof o.level, 'number');
    assert.ok(o.botCard && o.botCard.bio && o.botCard.bio.en && o.botCard.bio.es);
  }

  // Record match via awardMatchXp and verify snapshot/loadRooms round-trip
  rFam.match.gameOver = true;
  rFam.match.winner = 1;
  _internals.awardMatchXp(rFam);
  const winnerName = rFam.players[1].name;
  assert.equal(_internals.botRecords.get(winnerName).wins, 1);

  const tmpFile = path.join(os.tmpdir(), `chinchon-bots-${Date.now()}.json`);
  try {
    _internals.saveRooms(tmpFile);
    _internals.botRecords.reset();
    assert.equal(_internals.botRecords.get(winnerName).wins, 0);
    _internals.loadRooms(tmpFile);
    assert.equal(_internals.botRecords.get(winnerName).wins, 1);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
});
