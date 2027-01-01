'use strict';

// Family bots with the fewest persisted games sit first. Ties break at random.
// Wanape.Bot stays the R65 / free-solo fill bot.

const test = require('node:test');
const assert = require('node:assert');
const { FAMILY_BOTS, CHIN_ONE, pickFamilyBotsByGames, createBotRecords } = require('../src/family-bots');
const { _internals, rooms } = require('../server');

function mulberry32(seed) {
  return function rng() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | seed)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('least-played family bots are chosen first', () => {
  const recs = createBotRecords();
  recs.restore({
    'Sunilde.Bot': { games: 9, wins: 1, xp: 100 },
    'Grisel.Bot': { games: 8, wins: 1, xp: 100 },
    'Flor.Bot': { games: 1, wins: 0, xp: 10 },
    'Kiki.Bot': { games: 0, wins: 0, xp: 0 },
    'Yoya.Bot': { games: 4, wins: 0, xp: 10 },
  });
  const picked = pickFamilyBotsByGames(3, { records: recs, rng: () => 0.5 });
  assert.strictEqual(picked.length, 3);
  assert.strictEqual(new Set(picked.map((b) => b.name)).size, 3);
  for (const bot of picked) {
    assert.strictEqual(recs.get(bot.name).games, 0, bot.name);
  }
  assert.ok(!picked.some((b) => b.name === 'Sunilde.Bot' || b.name === 'Flor.Bot' || b.name === 'Wanape.Bot'));
});

test('ties among equal games are random with a seeded RNG, and picks stay unique', () => {
  const recs = createBotRecords();
  const a = pickFamilyBotsByGames(4, { records: recs, rng: mulberry32(1) }).map((b) => b.name);
  const b = pickFamilyBotsByGames(4, { records: recs, rng: mulberry32(1) }).map((b) => b.name);
  const c = pickFamilyBotsByGames(4, { records: recs, rng: mulberry32(99) }).map((b) => b.name);
  assert.deepStrictEqual(a, b);
  assert.notDeepStrictEqual(a, c);
  assert.strictEqual(new Set(a).size, 4);
  assert.ok(a.every((name) => FAMILY_BOTS.some((bot) => bot.name === name)));
});

test('solo family seating uses persisted games and never duplicates a bot', () => {
  _internals.botRecords.reset();
  _internals.botRecords.restore({
    'Sunilde.Bot': { games: 12, wins: 2, xp: 800 },
    'Grisel.Bot': { games: 11, wins: 2, xp: 800 },
    'Flor.Bot': { games: 10, wins: 2, xp: 800 },
    'Mary.Bot': { games: 0, wins: 0, xp: 0 },
    'Kika.Bot': { games: 0, wins: 0, xp: 0 },
    'AnaLorena.Bot': { games: 0, wins: 0, xp: 0 },
  });
  const room = _internals.createRoom({ mode: 'solo', name: 'Ana', bots: 3, family: true });
  try {
    const names = room.players.filter((p) => p.isBot).map((p) => p.name);
    assert.strictEqual(names.length, 3);
    assert.strictEqual(new Set(names).size, 3);
    assert.ok(!names.includes('Wanape.Bot'));
    assert.ok(!names.includes('Sunilde.Bot'));
    for (const name of names) {
      assert.ok(_internals.botRecords.get(name).games <= 1, name);
    }
  } finally {
    rooms.delete(room.code);
    _internals.botRecords.reset();
  }
});

test('R65 and free solo still seat Wanape.Bot, and stand-ins stay unnamed fill', () => {
  const free = _internals.createRoom({ mode: 'solo', name: 'Ana', bots: 1, family: false });
  try {
    assert.deepStrictEqual(free.players.filter((p) => p.isBot).map((p) => p.name), ['Wanape.Bot']);
    assert.strictEqual(CHIN_ONE.name, 'Wanape.Bot');
  } finally {
    rooms.delete(free.code);
  }

  const waiting = _internals.createRoom({ mode: 'multi', name: 'Hosty', countdownMs: 60000 });
  try {
    waiting.pending.until = Date.now() - 1;
    _internals.serialize(waiting, waiting.players[0].id);
    assert.deepStrictEqual(waiting.players.filter((p) => p.isBot).map((p) => p.name), ['Wanape.Bot']);
  } finally {
    rooms.delete(waiting.code);
  }

  const room = _internals.createRoom({ mode: 'solo', name: 'Ana', bots: 1, family: true });
  try {
    room.players[0].standIn = true;
    const opts = _internals.botOptsFor(room, room.players[0]);
    assert.strictEqual(opts.skill, 'cautious');
    assert.strictEqual(opts.lostKid, false);
    assert.strictEqual(room.players[0].isBot, false);
  } finally {
    rooms.delete(room.code);
  }
});

test('records snapshot keeps games-played so rotation survives a restore', () => {
  const recs = createBotRecords();
  recs.restore({ 'Nidia.Bot': { games: 6, wins: 1, xp: 400 }, 'Yoya.Bot': { games: 0, wins: 0, xp: 0 } });
  const snap = recs.snapshot();
  const again = createBotRecords();
  again.restore(snap);
  const picked = pickFamilyBotsByGames(1, { records: again, rng: () => 0.2 });
  assert.notStrictEqual(picked[0].name, 'Nidia.Bot');
  assert.strictEqual(again.get('Nidia.Bot').games, 6);
});
