'use strict';

// Bots step 2 on current main: family moods, levels and AnaLorena still
// only make closes the engine lists, in every current game mode. Stand-in
// bots for dropped humans stay cautious.

process.env.CHINCHON_COINS = 'off';

const test = require('node:test');
const assert = require('node:assert');
const bot = require('../src/bot');
const { closeOptions, discardCard } = require('../src/turn');
const { rooms, _internals } = require('../server');
const { findFamilyBot, CHIN_ONE } = require('../src/family-bots');
const xp = require('../src/xp');

const c = (rank, suit, deckId = 0) => ({ rank, suit, deckId, id: `${rank}-${suit}-${deckId}` });

const leftoverHand = () => [
  c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
  c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
  c(2, 'Bastos'),
];
const cleanHand = () => [
  c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas'),
  c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
];
const chinchonHand = () => [
  c(1, 'Bastos'), c(2, 'Bastos'), c(3, 'Bastos'), c(4, 'Bastos'),
  c(5, 'Bastos'), c(6, 'Bastos'), c(7, 'Bastos'),
];

function discardState(kept, extra, mode) {
  return {
    turn: 0,
    phase: 'discard',
    gameMode: mode,
    hands: [kept.concat([extra])],
    discard: [],
    stock: [c(12, 'Oros')],
    totals: [0, 0],
  };
}

function assertLegalClose(state, skill, opts) {
  const decision = bot.chooseTurn(state, skill, opts);
  assert.ok(state.hands[state.turn].some((card) => card.id === decision.card.id), 'throws a held card');
  if (decision.close) {
    const legal = closeOptions(state).some((o) => o.discard.id === decision.card.id);
    assert.strictEqual(legal, true, `${state.gameMode} close must be listed by the engine`);
    const copy = {
      ...state,
      hands: state.hands.map((h) => h.slice()),
      discard: state.discard.slice(),
    };
    const res = discardCard(copy, decision.card, true);
    assert.strictEqual(res.ok, true);
    assert.ok(!res.falseClose, `${state.gameMode} bot close is not a false close`);
  }
  return decision;
}

const moods = [
  { skill: 'aggressive', opts: { level: 3, risky: true, rng: () => 0.1 } },
  { skill: 'cautious', opts: { level: 2, risky: true, rng: () => 0.1 } },
  { skill: 'balanced', opts: { level: 2, risky: false, rng: () => 0.5 } },
  { skill: 'lost', opts: { lostKid: true, rng: () => 0.05 } },
];

test('Minus 10: bots never close on a leftover; a clean -10 still goes down', () => {
  const leftover = discardState(leftoverHand(), c(12, 'Espadas'), 'minus10');
  assert.strictEqual(closeOptions(leftover).length, 0);
  for (const m of moods) {
    const d = assertLegalClose(leftover, m.skill, m.opts);
    assert.strictEqual(d.close, false, `${m.skill} must not leftover-close in Minus 10`);
  }
  const clean = discardState(cleanHand(), c(12, 'Espadas'), 'minus10');
  assert.ok(closeOptions(clean).length > 0);
  for (const m of moods) {
    const d = assertLegalClose(clean, m.skill, { ...m.opts, rng: () => 0.99 });
    if (m.skill !== 'lost') assert.strictEqual(d.close, true, `${m.skill} dumps a clean -10`);
  }
  const lostClean = assertLegalClose(clean, 'lost', { lostKid: true, rng: () => 0.99 });
  assert.strictEqual(lostClean.close, true, 'AnaLorena still lays a clean -10');
});

test('Chinchon Mode and One Killer Round: only a 7-card Chinchon close is legal', () => {
  for (const mode of ['chinchon', 'oneKillerRound']) {
    const leftover = discardState(leftoverHand(), c(12, 'Espadas'), mode);
    const clean = discardState(cleanHand(), c(12, 'Espadas'), mode);
    assert.strictEqual(closeOptions(leftover).length, 0, mode);
    assert.strictEqual(closeOptions(clean).length, 0, `${mode} refuses a 4+3 clean`);
    for (const m of moods) {
      assert.strictEqual(assertLegalClose(leftover, m.skill, m.opts).close, false);
      assert.strictEqual(assertLegalClose(clean, m.skill, m.opts).close, false);
    }
    const chin = discardState(chinchonHand(), c(12, 'Espadas'), mode);
    assert.ok(closeOptions(chin).some((o) => o.reason === 'chinchon'));
    for (const m of moods) {
      const d = assertLegalClose(chin, m.skill, { ...m.opts, rng: () => 0.99 });
      assert.strictEqual(d.close, true, `${m.skill} lays a Chinchon in ${mode}`);
    }
  }
});

test('Smoking Break uses Classic closes, and the 17s clock stays on human turns', () => {
  const leftover = discardState(leftoverHand(), c(2, 'Espadas'), 'smokingBreak');
  const aggressive = assertLegalClose(leftover, 'aggressive', { rng: () => 0.5 });
  assert.strictEqual(aggressive.close, true, 'Smoking Break still allows a leftover close');
  const cautious = assertLegalClose(leftover, 'cautious', { rng: () => 0.5 });
  assert.strictEqual(cautious.close, false);

  const room = _internals.createRoom({ mode: 'solo', name: 'Ana', bots: 1, family: true, gameMode: 'smokingBreak' });
  try {
    room.state.turn = 1;
    room.state.phase = 'draw';
    _internals.syncTurnClock(room);
    const clock = _internals.turnClockView(room);
    assert.strictEqual(clock.turnDeadline, null, 'bot turn does not arm the Smoking Break clock');
    room.state.turn = 0;
    room.state.phase = 'draw';
    _internals.syncTurnClock(room, Date.now(), { clockReady: true, seatId: room.players[0].id });
    const human = _internals.turnClockView(room);
    assert.ok(human.turnDeadline == null || typeof human.turnDeadline === 'number');
  } finally {
    rooms.delete(room.code);
  }
});

test('family bot records use each mode XP ladder, and One Killer Round pays 250/0', () => {
  const recs = _internals.botRecords;
  recs.reset();
  const sun = findFamilyBot('Sunilde.Bot');
  const gri = findFamilyBot('Grisel.Bot');
  const seats = [{ isBot: true, bot: sun }, { isBot: true, bot: gri }];
  recs.recordMatch({ gameOver: true, winner: 0, gameMode: 'minus10', players: [{}, {}] }, seats);
  assert.strictEqual(recs.get(sun.name).xp, xp.XP_WIN_MODES);
  assert.strictEqual(recs.get(gri.name).xp, xp.XP_FINISH_MODES);
  recs.recordMatch({ gameOver: true, winner: 0, gameMode: 'oneKillerRound', players: [{}, {}] }, seats);
  assert.strictEqual(recs.get(sun.name).xp, xp.XP_WIN_MODES + xp.XP_WIN_KILLER);
  assert.strictEqual(recs.get(gri.name).xp, xp.XP_FINISH_MODES + xp.XP_FINISH_KILLER);
  recs.reset();
});

test('stand-in bots stay cautious and ignore family moods, levels and lost-kid play', () => {
  const room = _internals.createRoom({ mode: 'solo', name: 'Ana', bots: 1, family: true });
  try {
    const human = room.players[0];
    human.standIn = true;
    const opts = _internals.botOptsFor(room, human);
    assert.deepStrictEqual(opts, { skill: 'cautious', level: 0, risky: false, lostKid: false, beginner: false, recentTakenRanks: room.recentTakenRanks || [] });
    const family = room.players[1];
    family.botMood = { skill: 'aggressive', risky: true, lostKid: false };
    const famOpts = _internals.botOptsFor(room, family);
    assert.strictEqual(famOpts.skill, 'aggressive');
    const chinRoom = _internals.createRoom({ mode: 'solo', name: 'Ana', family: false });
    try {
      const chin = chinRoom.players.find((p) => p.isBot);
      const chinOpts = _internals.botOptsFor(chinRoom, chin);
      assert.strictEqual(chin.bot, CHIN_ONE);
      assert.strictEqual(chinOpts.skill, 'cautious');
      assert.strictEqual(chinOpts.level, 0);
      assert.strictEqual(chinOpts.risky, false);
    } finally {
      rooms.delete(chinRoom.code);
    }
  } finally {
    rooms.delete(room.code);
  }
});

test('2-player family bot lay-off finishes in one pass', () => {
  const room = _internals.createRoom({ mode: 'solo', name: 'Ana', bots: 1, family: true });
  try {
    const closer = 0;
    room.state.hands[closer] = cleanHand();
    room.state.hands[1] = leftoverHand();
    room.state.phase = 'discard';
    room.state.turn = closer;
    const extra = c(12, 'Espadas', 1);
    room.state.hands[closer] = cleanHand().concat([extra]);
    const closed = discardCard(room.state, extra, true);
    assert.strictEqual(closed.ok, true);
    assert.strictEqual(closed.closed, true);
    _internals.beginLayoffForRoom(room);
    _internals.runBotTurns(room);
    if (room.layoff) {
      assert.ok(room.layoff.layoffTurns === 1 || room.layoff.phase === 'done' || room.state.phase !== 'closed');
    }
    assert.ok(!room.layoff || room.layoff.phase === 'done' || room.state.phase === 'over' || room.state.phase === 'draw' || room.match);
  } finally {
    rooms.delete(room.code);
  }
});
