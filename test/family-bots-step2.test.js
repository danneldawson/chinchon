'use strict';
// Port of PR #50 bots step 2 tests onto current main names, XP, and APIs.
// Wanape.Bot is the free beginner (was ChinOne.Bot). Family records live in
// src/family-bots.js. Spanish copy stays accent-free; bot emojis were removed
// on Dec 27, so the seat card uses a colour chip instead.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  FAMILY_BOTS, CHIN_ONE, isBotName, findFamilyBot, rollBotMood, createBotRecords,
} = require('../src/family-bots');
const xp = require('../src/xp');
const bot = require('../src/bot');
const { startRound, drawFromStock, drawFromDiscard, discardCard, closeOptions, topOfDiscard } = require('../src/turn');
const { rooms, _internals } = require('../server');

const ACCENT = /[áéíóúÁÉÍÓÚüÜ¿¡]/;

function script(values) {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}
function card(rank, suit, deckId = 0) {
  return { rank, suit, deckId, id: `${rank}-${suit}-${deckId}` };
}
function cardsIn(state) {
  return state.stock.length + state.discard.length + state.hands.reduce((n, h) => n + h.length, 0);
}

test('AnaLorena.Bot is on the family roster and plays lost-kid; Lorena is not reserved', () => {
  const ana = findFamilyBot('AnaLorena.Bot');
  assert.ok(ana, 'AnaLorena.Bot is a family bot');
  assert.strictEqual(ana.lostKid, true);
  assert.strictEqual(ana.skill, 'lost');
  assert.ok(FAMILY_BOTS.length >= 11);
  assert.ok(findFamilyBot('AnaLorena.Bot'));
  assert.ok(!findFamilyBot('Wanape.Bot'));
  assert.ok(!findFamilyBot('Lorena'));
  assert.ok(isBotName('AnaLorena') && isBotName('AnaLorena.Bot') && isBotName('analorena'));
  assert.ok(!isBotName('Lorena'), 'the real tester keeps Lorena');
  assert.ok(!isBotName('LorenaBot'));
  assert.strictEqual(CHIN_ONE.beginner, true);
  assert.strictEqual(CHIN_ONE.name, 'Wanape.Bot');
  assert.ok(!FAMILY_BOTS.some((b) => b.beginner));
});

test('every family bio is one line in English and Spanish, Spanish without accents', () => {
  for (const b of FAMILY_BOTS) {
    assert.ok(b.bio && b.bio.en && b.bio.es, b.name);
    assert.ok(!b.bio.en.includes('\n') && !b.bio.es.includes('\n'), b.name);
    assert.doesNotMatch(b.bio.es, ACCENT, b.name + ' ' + b.bio.es);
  }
});

test('a game rolls aggressive, cautious or balanced, sometimes risky; Wanape and AnaLorena do not', () => {
  const sun = findFamilyBot('Sunilde.Bot');
  assert.deepStrictEqual(rollBotMood(sun, script([0, 0])), { skill: 'aggressive', risky: true, lostKid: false });
  assert.deepStrictEqual(rollBotMood(sun, script([0.4, 0.4])), { skill: 'cautious', risky: false, lostKid: false });
  assert.deepStrictEqual(rollBotMood(sun, script([0.9, 0.9])), { skill: 'balanced', risky: false, lostKid: false });
  assert.deepStrictEqual(rollBotMood(CHIN_ONE, script([0, 0])), { skill: 'cautious', risky: false, lostKid: false });
  const ana = findFamilyBot('AnaLorena.Bot');
  assert.deepStrictEqual(rollBotMood(ana, script([0.9, 0.9])), { skill: 'lost', risky: true, lostKid: true });
});

test('the original close skills are unchanged when no mood context is passed', () => {
  const leftover5 = { discard: { id: 'a' }, reason: 'leftover', score: 5 };
  const leftover2 = { discard: { id: 'c' }, reason: 'leftover', score: 2 };
  const clean = { discard: { id: 'e' }, reason: 'clean', score: -10 };
  assert.strictEqual(bot.shouldClose({}, 'cautious', [leftover5]), null);
  assert.strictEqual(bot.shouldClose({}, 'balanced', [leftover2]), leftover2);
  assert.strictEqual(bot.shouldClose({}, 'balanced', [leftover5]), null);
  assert.strictEqual(bot.shouldClose({}, 'aggressive', [leftover5, clean]), clean);
});

test('level 2 closes a little earlier, and a slip or a low level does not', () => {
  const left4 = { discard: { id: '4' }, reason: 'leftover', score: 4 };
  assert.strictEqual(bot.shouldClose({}, 'balanced', [left4], { level: 0, rng: () => 0.5 }), null);
  assert.ok(bot.shouldClose({}, 'balanced', [left4], { level: 2, rng: () => 0.5 }));
  assert.strictEqual(bot.shouldClose({}, 'balanced', [left4], { level: 2, rng: () => 0.1 }), null, 'a slip keeps the old hold');
});

test('a risky mood sometimes closes sooner than the skill would', () => {
  const left5 = { discard: { id: '5' }, reason: 'leftover', score: 5 };
  assert.ok(bot.shouldClose({}, 'cautious', [left5], { risky: true, level: 0, rng: () => 0.1 }));
  assert.strictEqual(bot.shouldClose({}, 'cautious', [left5], { risky: true, level: 0, rng: () => 0.9 }), null);
});

test('AnaLorena dumps a bad leftover sometimes and holds it the rest; a chinchon or clean -10 always goes', () => {
  const left5 = { discard: { id: '5' }, reason: 'leftover', score: 5 };
  const clean = { discard: { id: 'e' }, reason: 'clean', score: -10 };
  const chin = { discard: { id: 'f' }, reason: 'chinchon', score: 0 };
  assert.ok(bot.shouldClose({}, 'lost', [left5], { lostKid: true, rng: script([0.1, 0]) }));
  assert.strictEqual(bot.shouldClose({}, 'lost', [left5], { lostKid: true, rng: () => 0.9 }), null);
  assert.strictEqual(bot.shouldClose({}, 'lost', [left5, clean], { lostKid: true, rng: () => 0.99 }), clean);
  assert.strictEqual(bot.shouldClose({}, 'lost', [left5, chin], { lostKid: true, rng: () => 0.99 }), chin);
});

test('AnaLorena uses the keep test, sometimes throws a taken discard back, and throws a random card more than half the time', () => {
  const hand = [card(1, 'oros'), card(2, 'oros'), card(3, 'oros'), card(5, 'copas'), card(6, 'copas'), card(7, 'copas'), card(12, 'espadas')];
  const state = { turn: 0, hands: [hand], discard: [card(11, 'bastos')], stock: [card(4, 'bastos')] };
  assert.strictEqual(bot.chooseDraw(state, 'lost', { lostKid: true, rng: () => 0.05 }), 'stock');
  assert.strictEqual(bot.chooseDraw(state, 'lost', { lostKid: true, rng: () => 0.5 }), 'stock');
  state.phase = 'discard';
  state.hands[0] = hand.concat([card(2, 'copas', 1)]);
  const tossed = bot.chooseDiscard(state, { lostKid: true, rng: script([0.1, 0.99]) });
  assert.ok(state.hands[0].some((c) => c.id === tossed.id));
  const held = bot.chooseDiscard(state, { lostKid: true, rng: () => 0.9 });
  assert.ok(state.hands[0].some((c) => c.id === held.id));
});

test('level 1 discard memory prefers a card the pile has already seen', () => {
  const hand = [
    card(1, 'oros'), card(2, 'oros'), card(3, 'oros'),
    card(5, 'copas'), card(6, 'copas'), card(7, 'copas'),
    card(12, 'espadas'), card(12, 'bastos'),
  ];
  const state = {
    turn: 0,
    hands: [hand],
    discard: [card(12, 'copas'), card(12, 'oros'), card(11, 'espadas')],
    stock: [],
  };
  const pick = bot.chooseDiscard(state, { level: 1, rng: () => 0.5 });
  assert.strictEqual(pick.rank, 12);
});

test('level 3 blocking keeps a rank an opponent just picked up, when another throw is close', () => {
  const blockHand = [
    card(1, 'oros'), card(2, 'oros'), card(3, 'oros'),
    card(5, 'copas'), card(6, 'copas'), card(7, 'copas'),
    card(10, 'espadas'), card(11, 'bastos'),
  ];
  const blockState = { turn: 0, hands: [blockHand], discard: [], stock: [] };
  const pick = bot.chooseDiscard(blockState, { level: 3, recentTakenRanks: [10], rng: () => 0.5 });
  assert.strictEqual(pick.rank, 11);
});

test('lost-kid draws and discards are legal cards, and a close is one the engine listed', () => {
  const rng = script([0, 0.99, 0, 0.2, 1, 0.1]);
  const hand = [12, 11, 10, 7, 6, 5, 4, 3].map((rank, i) => card(rank, ['oros', 'copas', 'espadas', 'bastos'][i % 4], i));
  const state = { hands: [hand], discard: [card(2, 'oros')], stock: [card(1, 'copas')], turn: 0, phase: 'draw' };
  assert.ok(['stock', 'discard'].includes(bot.chooseDraw(state, 'lost', { rng, lostKid: true })));
  state.phase = 'discard';
  state.hands[0] = hand.concat([card(2, 'copas', 1)]);
  const tossed = bot.chooseDiscard(state, { lostKid: true, rng: script([0, 0.99]) });
  assert.ok(state.hands[0].some((c) => c.id === tossed.id));
  const held = bot.chooseDiscard(state, { lostKid: true, rng: script([1]) });
  assert.ok(state.hands[0].some((c) => c.id === held.id));
});

test('a table of lost kids still reaches a close or plays only legal moves', () => {
  function mulberry32(seed) {
    return function rng() {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | seed)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let closed = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const rng = mulberry32(seed);
    const state = startRound(3, rng);
    let guard = 0;
    while (state.phase !== 'closed' && state.phase !== 'over' && guard < 600) {
      guard += 1;
      assert.strictEqual(cardsIn(state), 80, 'cards stay in the shoe');
      const ctx = { lostKid: true, rng, risky: false, level: 0 };
      if (state.phase === 'draw') {
        const src = bot.chooseDraw(state, 'lost', ctx);
        assert.ok(src === 'stock' || src === 'discard');
        const top = topOfDiscard(state);
        const draw = src === 'discard' && top ? drawFromDiscard(state) : drawFromStock(state, rng);
        assert.strictEqual(draw.ok, true);
      } else {
        const decision = bot.chooseTurn(state, 'lost', ctx);
        assert.ok(state.hands[state.turn].some((c) => c.id === decision.card.id), 'discard is from the hand');
        if (decision.close) {
          const legal = closeOptions(state).some((o) => o.discard.id === decision.card.id);
          assert.strictEqual(legal, true, 'a close is one the engine listed');
        }
        const res = discardCard(state, decision.card, decision.close);
        assert.strictEqual(res.ok, true);
      }
    }
    assert.ok(guard < 600, 'seed ' + seed + ' did not finish');
    if (state.phase === 'closed') closed += 1;
  }
  assert.ok(closed >= 1, 'at least one seed closed instead of stalling');
});

test('records: games, wins and XP, a level every 1,000; Wanape is never stored', () => {
  const recs = createBotRecords();
  const seats = [
    { name: 'Ana', isBot: false },
    { name: 'Grisel.Bot', isBot: true, bot: findFamilyBot('Grisel.Bot') },
    { name: 'AnaLorena.Bot', isBot: true, bot: findFamilyBot('AnaLorena.Bot') },
    { name: 'Wanape.Bot', isBot: true, bot: CHIN_ONE },
  ];
  recs.recordMatch({ gameOver: true, winner: 1, chinchonWinner: false, players: [{}, {}, {}, {}] }, seats);
  assert.deepStrictEqual(
    { games: recs.get('Grisel.Bot').games, wins: recs.get('Grisel.Bot').wins, xp: recs.get('Grisel.Bot').xp },
    { games: 1, wins: 1, xp: xp.XP_WIN },
  );
  assert.strictEqual(recs.get('AnaLorena.Bot').games, 1);
  assert.strictEqual(recs.get('AnaLorena.Bot').wins, 0);
  assert.strictEqual(recs.get('AnaLorena.Bot').xp, xp.XP_FINISH);
  assert.strictEqual(recs.get('Wanape.Bot'), null);
  assert.strictEqual(recs.get('Ana'), null);
  recs.recordMatch({ gameOver: true, winner: 2, chinchonWinner: true, players: [{}, {}, {}, {}] }, seats);
  assert.strictEqual(recs.get('AnaLorena.Bot').wins, 1);
  assert.strictEqual(recs.get('AnaLorena.Bot').xp, xp.XP_FINISH + xp.XP_CHINCHON);
  const snap = recs.snapshot();
  assert.ok(!snap['Wanape.Bot']);
  assert.strictEqual(snap['Grisel.Bot'].wins, 1);
  const again = createBotRecords();
  again.restore({ ...snap, 'Wanape.Bot': { games: 9, wins: 9, xp: 9000 }, Lorena: { games: 4, wins: 4, xp: 4000 }, 'Grisel.Bot': { games: -3, wins: 'no', xp: 1000 } });
  assert.strictEqual(again.get('Wanape.Bot'), null);
  assert.strictEqual(again.get('Lorena'), null);
  assert.strictEqual(again.get('Grisel.Bot').xp, 1000);
  assert.strictEqual(again.get('Grisel.Bot').games, 0, 'a bad games count does not go negative');
  assert.strictEqual(again.get('Grisel.Bot').level, 1);
});

test('solo seats a mood; Wanape stays cautious and AnaLorena stays lost-kid', () => {
  const fam = _internals.createRoom({ mode: 'solo', name: 'Ana', bots: 6, family: true });
  const bots = fam.players.filter((p) => p.isBot);
  assert.strictEqual(bots.length, 6);
  assert.ok(bots.every((p) => p.name !== 'Wanape.Bot'));
  for (const p of bots) {
    if (p.bot.lostKid) assert.deepStrictEqual(p.botMood, { skill: 'lost', risky: true, lostKid: true });
    else {
      assert.ok(['aggressive', 'cautious', 'balanced'].includes(p.botMood.skill), p.botMood.skill);
      assert.strictEqual(typeof p.botMood.risky, 'boolean');
    }
  }
  const free = _internals.createRoom({ mode: 'solo', name: 'Ana', family: false });
  const chin = free.players.find((p) => p.isBot);
  assert.deepStrictEqual(chin.botMood, { skill: 'cautious', risky: false, lostKid: false });
  rooms.delete(fam.code);
  rooms.delete(free.code);
});

test('a finished match records the family bot once, shows level and record, and never levels Wanape', () => {
  _internals.botRecords.reset();
  const room = _internals.createRoom({ mode: 'solo', name: 'Ana', bots: 1, family: true });
  const botSeat = room.players.find((p) => p.isBot);
  room.match.gameOver = true;
  room.match.winner = botSeat.seat;
  room.match.chinchonWinner = false;
  _internals.awardMatchXp(room);
  _internals.awardMatchXp(room);
  const rec = _internals.botRecords.get(botSeat.name);
  assert.deepStrictEqual({ games: rec.games, wins: rec.wins, xp: rec.xp }, { games: 1, wins: 1, xp: xp.XP_WIN });
  let view = _internals.serialize(room, room.players[0].id);
  let shown = view.opponents.find((o) => o.isBot);
  assert.strictEqual(shown.level, 0);
  assert.ok(shown.botCard && shown.botCard.bio.en && shown.botCard.bio.es);
  assert.strictEqual(shown.botCard.games, 1);
  assert.strictEqual(shown.botCard.wins, 1);
  assert.doesNotMatch(shown.botCard.bio.es, ACCENT);
  _internals.botRecords.restore({ [botSeat.name]: { games: 8, wins: 4, xp: 3000 } });
  view = _internals.serialize(room, room.players[0].id);
  assert.strictEqual(view.opponents.find((o) => o.isBot).level, 3, 'level 3 is blocking');

  const free = _internals.createRoom({ mode: 'solo', name: 'Ana', family: false });
  free.match.gameOver = true;
  free.match.winner = 1;
  free.match.chinchonWinner = true;
  _internals.awardMatchXp(free);
  assert.strictEqual(_internals.botRecords.get('Wanape.Bot'), null);
  const chin = _internals.serialize(free, free.players[0].id).opponents.find((o) => o.isBot);
  assert.strictEqual(chin.level, null);
  assert.strictEqual(chin.botCard, null);
  rooms.delete(room.code);
  rooms.delete(free.code);
  _internals.botRecords.reset();
});

test('family records round-trip in the rooms snapshot and an old snapshot does not wipe them', () => {
  const recs = _internals.botRecords;
  recs.reset();
  recs.recordMatch(
    { gameOver: true, winner: 0, chinchonWinner: false, players: [{}, {}] },
    [{ isBot: true, bot: findFamilyBot('Kika.Bot') }, { isBot: true, bot: CHIN_ONE }],
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-bots-'));
  const file = path.join(dir, 'rooms.json');
  assert.ok(_internals.saveRooms(file));
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(saved.familyBots['Kika.Bot'].wins, 1);
  assert.ok(!saved.familyBots['Wanape.Bot']);
  recs.reset();
  rooms.clear();
  assert.ok(_internals.loadRooms(file, saved.savedAt) >= 0);
  assert.strictEqual(recs.get('Kika.Bot').wins, 1);
  assert.strictEqual(recs.get('Kika.Bot').xp, xp.XP_WIN);

  const old = { ...saved };
  delete old.familyBots;
  const oldFile = path.join(dir, 'old.json');
  fs.writeFileSync(oldFile, JSON.stringify(old));
  _internals.loadRooms(oldFile, old.savedAt);
  assert.strictEqual(recs.get('Kika.Bot').wins, 1, 'a snapshot from before step 2 leaves the record');
  recs.reset();
});

test('the seat card is a tap overlay: name, level, record, bio, and the table size is untouched', () => {
  const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.match(HTML, /id="table"/);
  assert.match(APP, /function openBotCard/);
  assert.match(APP, /function closeBotCard/);
  assert.match(APP, /bot-card-pop/);
  assert.match(APP, /ev\.key === "Escape" && openBotCardData/);
  assert.match(APP, /bot-card-name/);
  assert.match(APP, /bot-card-meta/);
  assert.match(APP, /bot-card-bio/);
  assert.match(APP, /card\.bio\[lang\] \|\| card\.bio\.en/);
  assert.match(APP, /botCardRecord: '\{g\} games · \{w\} wins'/);
  assert.match(APP, /botCardRecord: '\{g\} partidas · \{w\} victorias'/);
  assert.match(APP, /botCardClose: 'Cerrar'/);
  assert.doesNotMatch(APP.match(/botCardRecord: '\{g\} partidas[^']*'/)[0], ACCENT);
  assert.match(CSS, /\.bot-card-pop \{[^}]*position:\s*absolute/);
  assert.match(CSS, /\.bot-card-pop \{[^}]*font-family:\s*"Baloo 2"/);
  assert.match(CSS, /\.bot-card-name \{[^}]*color:\s*var\(--oros-gold\)/);
  assert.match(CSS, /\.bot-card-pop \{[^}]*border:\s*1px solid var\(--oros-border\)/);
  assert.match(CSS, /\.bot-card-bio \{[^}]*color:\s*var\(--oros-body\)/);
  assert.match(CSS, /\.bot-card-meta \{[^}]*color:\s*var\(--oros-muted\)/);
  const fit = CSS.slice(CSS.indexOf('Fit to the viewport (Oct 5, 2026)'));
  if (fit) assert.match(CSS, /#game > #table \{/);
});

test('a taken discard is remembered for blocking, and a lost-kid bot turn stays legal', () => {
  const botMod = require('../src/bot');
  const orig = botMod.chooseDraw;
  botMod.chooseDraw = () => 'discard';
  const room = _internals.createRoom({ mode: 'solo', name: 'Ana', bots: 1, family: true });
  try {
    const seat = room.players.find((p) => p.isBot);
    seat.bot = { ...seat.bot, lostKid: true, skill: 'lost' };
    seat.botMood = { skill: 'lost', risky: true, lostKid: true };
    room.state.turn = seat.seat;
    room.state.phase = 'draw';
    const top = room.state.discard[room.state.discard.length - 1];
    assert.doesNotThrow(() => _internals.runBotTurns(room));
    assert.ok(Array.isArray(room.recentTakenRanks));
    assert.ok(room.recentTakenRanks.includes(top.rank));
    assert.ok(room.state && room.state.phase);
  } finally {
    botMod.chooseDraw = orig;
    rooms.delete(room.code);
  }
});
