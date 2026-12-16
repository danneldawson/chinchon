'use strict';
// Bots step 2 (Dec 16, 2026): family bots keep a record and a level, each
// game rolls a mood on the three skills, higher levels learn habits, and
// AnaLorena.Bot plays like a lost kid. ChinOne.Bot never levels.
// "Lorena" stays free for the real tester.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  FAMILY_BOTS, CHIN_ONE, isBotName, isFamilyBot, rollStyle, RISKY_GAME_CHANCE,
} = require('../src/family-bots');
const { createStore } = require('../src/family-records');
const xp = require('../src/xp');
const bot = require('../src/bot');
const { startRound, drawFromStock, drawFromDiscard, discardCard, closeOptions, topOfDiscard } = require('../src/turn');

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

test('AnaLorena.Bot is on the family roster and plays erratic; Lorena is not reserved', () => {
  const ana = FAMILY_BOTS.find((b) => b.name === 'AnaLorena.Bot');
  assert.ok(ana, 'AnaLorena.Bot is a family bot');
  assert.strictEqual(ana.erratic, true);
  assert.strictEqual(ana.skill, 'erratic');
  assert.strictEqual(FAMILY_BOTS.length, 11);
  assert.ok(isFamilyBot('AnaLorena.Bot'));
  assert.ok(!isFamilyBot('ChinOne.Bot'));
  assert.ok(!isFamilyBot('Lorena'));
  assert.ok(isBotName('AnaLorena') && isBotName('AnaLorena.Bot') && isBotName('ana lorena'));
  assert.ok(!isBotName('Lorena'), 'the real tester keeps Lorena');
  assert.ok(!isBotName('LorenaBot'));
  assert.strictEqual(CHIN_ONE.beginner, true);
  assert.ok(!FAMILY_BOTS.some((b) => b.beginner));
});

test('every family blurb is one line in English and Spanish, Spanish without accents', () => {
  for (const b of FAMILY_BOTS) {
    assert.ok(b.blurb && b.blurb.en && b.blurb.es, b.name);
    assert.ok(!b.blurb.en.includes('\n') && !b.blurb.es.includes('\n'), b.name);
    assert.doesNotMatch(b.blurb.es, ACCENT, b.name + ' ' + b.blurb.es);
    assert.ok(b.emoji, b.name);
  }
});

test('a game rolls aggressive, cautious or balanced, sometimes risky; ChinOne and AnaLorena do not', () => {
  const sun = FAMILY_BOTS[0];
  assert.deepStrictEqual(rollStyle(sun, script([0, 0])), { skill: 'aggressive', risky: true });
  assert.deepStrictEqual(rollStyle(sun, script([0.4, 0.4])), { skill: 'cautious', risky: false });
  assert.deepStrictEqual(rollStyle(sun, script([0.9, 0.9])), { skill: 'balanced', risky: false });
  assert.ok(RISKY_GAME_CHANCE > 0 && RISKY_GAME_CHANCE < 0.5);
  assert.deepStrictEqual(rollStyle(CHIN_ONE, script([0, 0])), { skill: 'cautious', risky: false });
  const ana = FAMILY_BOTS.find((b) => b.name === 'AnaLorena.Bot');
  assert.deepStrictEqual(rollStyle(ana, script([0.9, 0.9])), { skill: 'erratic', risky: true });
});

test('levels unlock memory, then an earlier close, then blocking; level 0 is just the mood', () => {
  assert.deepStrictEqual(bot.habitsFor(0), { memory: false, earlierClose: false, blocking: false });
  assert.deepStrictEqual(bot.habitsFor(1), { memory: true, earlierClose: false, blocking: false });
  assert.deepStrictEqual(bot.habitsFor(2), { memory: true, earlierClose: true, blocking: false });
  assert.deepStrictEqual(bot.habitsFor(3), { memory: true, earlierClose: true, blocking: true });
  assert.deepStrictEqual(bot.habitsFor(8), bot.habitsFor(3));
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

test('earlier close pays a small leftover, and a slip or a low level does not', () => {
  const left1 = { discard: { id: '1' }, reason: 'leftover', score: 1 };
  const left2 = { discard: { id: '2' }, reason: 'leftover', score: 2 };
  const left3 = { discard: { id: '3' }, reason: 'leftover', score: 3 };
  const left4 = { discard: { id: '4' }, reason: 'leftover', score: 4 };
  const habits = { memory: true, earlierClose: true, blocking: false };
  const hold = { habits, level: 2, rng: script([0]) };
  assert.strictEqual(bot.shouldClose({}, 'cautious', [left1], hold), null, 'a slip keeps the old cautious hold');
  const go = { habits, level: 2, rng: script([1]) };
  assert.strictEqual(bot.shouldClose({}, 'cautious', [left1], go), left1);
  assert.strictEqual(bot.shouldClose({}, 'cautious', [left2], go), null, 'level 2 cautious still holds a 2');
  assert.strictEqual(bot.shouldClose({}, 'cautious', [left2], { habits, level: 5, rng: script([1]) }), left2);
  assert.strictEqual(bot.shouldClose({}, 'balanced', [left3], { habits, level: 2, rng: script([1]) }), left3);
  assert.strictEqual(bot.shouldClose({}, 'balanced', [left4], { habits, level: 2, rng: script([1]) }), null);
  assert.strictEqual(bot.shouldClose({}, 'balanced', [left4], { habits, level: 5, rng: script([1]) }), left4);
  assert.strictEqual(bot.shouldClose({}, 'cautious', [left1], { habits: bot.habitsFor(0), level: 0, rng: script([1]) }), null);
});

test('a risky mood sometimes closes sooner than the skill would', () => {
  const left2 = { discard: { id: '2' }, reason: 'leftover', score: 2 };
  const left5 = { discard: { id: '5' }, reason: 'leftover', score: 5 };
  const ctx = { risky: true, level: 0, rng: script([0]) };
  assert.strictEqual(bot.shouldClose({}, 'cautious', [left2], ctx), left2);
  assert.strictEqual(bot.shouldClose({}, 'cautious', [left5], { risky: true, level: 0, rng: script([0]) }), null, 'risky cautious does not dump a 5');
});

test('AnaLorena dumps a bad leftover sometimes and holds it the rest; a chinchon always goes', () => {
  const left5 = { discard: { id: '5' }, reason: 'leftover', score: 5 };
  const clean = { discard: { id: 'e' }, reason: 'clean', score: -10 };
  const chin = { discard: { id: 'f' }, reason: 'chinchon', score: 0 };
  assert.strictEqual(bot.shouldClose({}, 'erratic', [left5], { rng: script([0]) }), left5);
  assert.strictEqual(bot.shouldClose({}, 'erratic', [left5], { rng: script([1]) }), null);
  assert.strictEqual(bot.shouldClose({}, 'erratic', [left5, clean], { rng: script([1]) }), clean);
  assert.strictEqual(bot.shouldClose({}, 'erratic', [left5, chin], { rng: script([1]) }), chin);
});

test('discard memory throws the card the pile has already seen', () => {
  const high = { card: card(12, 'Oros'), deadwood: 10, value: 10 };
  const low = { card: card(3, 'Copas'), deadwood: 10, value: 3 };
  const memory = [card(3, 'Bastos'), card(3, 'Espadas'), card(3, 'Oros', 1)];
  const picked = bot.preferDiscard([high, low], {
    habits: { memory: true, blocking: false },
    memory,
    rng: script([1]),
  });
  assert.strictEqual(picked.id, low.card.id);
  assert.strictEqual(bot.preferDiscard([high, low], { habits: bot.habitsFor(0), rng: script([1]) }).id, high.card.id);
});

test('blocking keeps a rank an opponent just picked up, when another throw is close', () => {
  const seven = { card: card(7, 'Oros'), deadwood: 10, value: 7 };
  const four = { card: card(4, 'Copas'), deadwood: 12, value: 4 };
  const ctx = {
    habits: { memory: false, blocking: true },
    taken: [{ seat: 0, rank: 7, suit: 'Espadas' }],
    seat: 1,
    rng: script([1]),
  };
  assert.strictEqual(bot.preferDiscard([seven, four], ctx).id, four.card.id);
  assert.strictEqual(bot.preferDiscard([seven, four], { ...ctx, habits: bot.habitsFor(0) }).id, seven.card.id);
});

test('memory will take a discard that builds a meld even when deadwood does not drop', () => {
  const hand = [12, 11, 10, 7, 6, 5, 4].map((rank, i) => card(rank, ['Oros', 'Copas', 'Espadas', 'Bastos'][i % 4], 0));
  const top = card(12, 'Copas');
  const state = { hands: [hand, []], discard: [top], stock: [], turn: 0, phase: 'draw' };
  assert.strictEqual(bot.improvesHand(hand, top), false);
  const ctx = { habits: bot.habitsFor(1), memory: [], level: 1, rng: script([1]) };
  assert.strictEqual(bot.chooseDraw(state, 'cautious', ctx), 'discard');
  assert.strictEqual(bot.chooseDraw(state, 'cautious', { ...ctx, rng: script([0]) }), 'stock', 'a slip ignores the memory');
  assert.strictEqual(bot.chooseDraw(state, 'cautious'), 'stock', 'no habit: cautious still wants the stock');
});

test('erratic draws and discards are legal cards, and a close is one the engine listed', () => {
  const rng = script([0, 0.99, 0, 0.2, 1, 0.1]);
  const hand = [12, 11, 10, 7, 6, 5, 4, 3].map((rank, i) => card(rank, ['Oros', 'Copas', 'Espadas', 'Bastos'][i % 4], i));
  const state = { hands: [hand], discard: [card(2, 'Oros')], stock: [card(1, 'Copas')], turn: 0, phase: 'draw' };
  assert.strictEqual(bot.chooseDraw(state, 'erratic', { rng, skill: 'erratic' }), 'discard');
  state.phase = 'discard';
  state.hands[0] = hand.concat([card(2, 'Copas', 1)]);
  const tossed = bot.chooseDiscard(state, { skill: 'erratic', rng: script([0, 0.99]) });
  assert.strictEqual(tossed.id, state.hands[0][state.hands[0].length - 1].id);
  const held = bot.chooseDiscard(state, { skill: 'erratic', rng: script([1]) });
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
      const ctx = { skill: 'erratic', rng, habits: null, risky: false, level: 0, seat: state.turn, memory: state.discard.slice(), taken: [] };
      if (state.phase === 'draw') {
        const src = bot.chooseDraw(state, 'erratic', ctx);
        assert.ok(src === 'stock' || src === 'discard');
        const top = topOfDiscard(state);
        const draw = src === 'discard' && top ? drawFromDiscard(state) : drawFromStock(state, rng);
        assert.strictEqual(draw.ok, true);
      } else {
        const decision = bot.chooseTurn(state, 'erratic', ctx);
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

test('records: games, wins and XP, a level every 1,000; ChinOne is never stored', () => {
  const store = createStore();
  const seats = [
    { name: 'Ana', isBot: false },
    { name: 'Grisel.Bot', isBot: true },
    { name: 'AnaLorena.Bot', isBot: true },
    { name: 'ChinOne.Bot', isBot: true },
  ];
  store.noteMatch(seats, 1, false);
  assert.deepStrictEqual(
    { games: store.read('Grisel.Bot').games, wins: store.read('Grisel.Bot').wins, xp: store.read('Grisel.Bot').xp },
    { games: 1, wins: 1, xp: xp.XP_WIN },
  );
  assert.strictEqual(store.read('AnaLorena.Bot').games, 1);
  assert.strictEqual(store.read('AnaLorena.Bot').wins, 0);
  assert.strictEqual(store.read('AnaLorena.Bot').xp, xp.XP_FINISH);
  assert.strictEqual(store.read('ChinOne.Bot'), null);
  assert.strictEqual(store.read('Ana'), null);
  assert.strictEqual(store.levelOf('Grisel.Bot'), 0);
  store.noteMatch(seats, 2, true);
  assert.strictEqual(store.read('AnaLorena.Bot').wins, 1);
  assert.strictEqual(store.read('AnaLorena.Bot').xp, xp.XP_FINISH + xp.XP_CHINCHON);
  const snap = store.snapshot();
  assert.ok(!snap['ChinOne.Bot']);
  assert.strictEqual(snap['Grisel.Bot'].wins, 1);
  const again = createStore();
  again.load({ ...snap, 'ChinOne.Bot': { games: 9, wins: 9, xp: 9000 }, 'Lorena': { games: 4, wins: 4, xp: 4000 }, 'Grisel.Bot': { games: -3, wins: 'no', xp: 1000 } });
  assert.strictEqual(again.read('ChinOne.Bot'), null);
  assert.strictEqual(again.read('Lorena'), null);
  assert.strictEqual(again.read('Grisel.Bot').xp, 1000);
  assert.strictEqual(again.read('Grisel.Bot').games, 0, 'a bad games count does not go negative');
  assert.strictEqual(again.levelOf('Grisel.Bot'), 1);
  assert.strictEqual(again.publicCard('Grisel.Bot').level, 1);
  assert.strictEqual(again.publicCard('ChinOne.Bot'), null);
  assert.ok(again.publicCard('AnaLorena.Bot').blurb.es);
  again.load(null);
  assert.strictEqual(again.read('Grisel.Bot').games, 0);
});

// --- server: the record rides in the rooms snapshot, and the seat view shows it ---
const { rooms, _internals } = require('../server');
const { createRoom } = _internals;
const xpMod = require('../src/xp');

test('solo seats a mood; ChinOne stays cautious and AnaLorena stays erratic', () => {
  const fam = createRoom({ mode: 'solo', name: 'Ana', bots: 6, family: true });
  const bots = fam.players.filter((p) => p.isBot);
  assert.strictEqual(bots.length, 6);
  assert.ok(bots.every((p) => p.name !== 'ChinOne.Bot'));
  for (const p of bots) {
    if (p.bot.erratic) assert.deepStrictEqual(p.style, { skill: 'erratic', risky: true });
    else {
      assert.ok(['aggressive', 'cautious', 'balanced'].includes(p.style.skill), p.style.skill);
      assert.strictEqual(typeof p.style.risky, 'boolean');
    }
  }
  const free = createRoom({ mode: 'solo', name: 'Ana', family: false });
  const chin = free.players.find((p) => p.isBot);
  assert.deepStrictEqual(chin.style, { skill: 'cautious', risky: false });
  rooms.delete(fam.code);
  rooms.delete(free.code);
});

test('a finished match records the family bot once, shows level and record, and never levels ChinOne', () => {
  const fr = _internals.familyRecords;
  fr.reset();
  const room = createRoom({ mode: 'solo', name: 'Ana', bots: 1, family: true });
  const botSeat = room.players.find((p) => p.isBot);
  room.match.gameOver = true;
  room.match.winner = botSeat.seat;
  room.match.chinchonWinner = false;
  _internals.awardMatchXp(room);
  _internals.awardMatchXp(room);
  const rec = fr.read(botSeat.name);
  assert.deepStrictEqual({ games: rec.games, wins: rec.wins, xp: rec.xp }, { games: 1, wins: 1, xp: xpMod.XP_WIN });
  let view = _internals.serialize(room, room.players[0].id);
  let shown = view.opponents.find((o) => o.isBot);
  assert.strictEqual(shown.family, true);
  assert.strictEqual(shown.level, 0);
  assert.deepStrictEqual(shown.record, { games: 1, wins: 1 });
  assert.ok(shown.blurb.en && shown.blurb.es);
  assert.doesNotMatch(shown.blurb.es, ACCENT);
  fr.load({ [botSeat.name]: { games: 8, wins: 4, xp: 3000 } });
  view = _internals.serialize(room, room.players[0].id);
  assert.strictEqual(view.opponents.find((o) => o.isBot).level, 3, 'level 3 is blocking');

  const free = createRoom({ mode: 'solo', name: 'Ana', family: false });
  free.match.gameOver = true;
  free.match.winner = 1;
  free.match.chinchonWinner = true;
  _internals.awardMatchXp(free);
  assert.strictEqual(fr.read('ChinOne.Bot'), null);
  const chin = _internals.serialize(free, free.players[0].id).opponents.find((o) => o.isBot);
  assert.strictEqual(chin.level, null);
  assert.strictEqual(chin.family, false);
  assert.strictEqual(chin.record, null);
  rooms.delete(room.code);
  rooms.delete(free.code);
  fr.reset();
});

test('family records round-trip in the rooms snapshot and an old snapshot does not wipe them', () => {
  const fr = _internals.familyRecords;
  fr.reset();
  fr.noteMatch([{ name: 'Matea.Bot', isBot: true }, { name: 'ChinOne.Bot', isBot: true }], 0, false);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-bots-'));
  const file = path.join(dir, 'rooms.json');
  assert.ok(_internals.saveRooms(file));
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(saved.familyBots['Matea.Bot'].wins, 1);
  assert.ok(!saved.familyBots['ChinOne.Bot']);
  fr.reset();
  rooms.clear();
  assert.strictEqual(_internals.loadRooms(file, saved.savedAt) >= 0, true);
  assert.strictEqual(fr.read('Matea.Bot').wins, 1);
  assert.strictEqual(fr.read('Matea.Bot').xp, xpMod.XP_WIN);

  const old = { ...saved, savedAt: saved.savedAt };
  delete old.familyBots;
  const oldFile = path.join(dir, 'old.json');
  fs.writeFileSync(oldFile, JSON.stringify(old));
  _internals.loadRooms(oldFile, old.savedAt);
  assert.strictEqual(fr.read('Matea.Bot').wins, 1, 'a snapshot from before step 2 leaves the record');
  fr.reset();
});

test('the seat card is a tap overlay: name, level, record, blurb, and the table size is untouched', () => {
  const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  const table = HTML.slice(HTML.indexOf('id="table"'), HTML.indexOf('id="me-seat"'));
  assert.match(table, /id="bot-card"/, 'the card lives on the table, out of the document flow');
  assert.match(APP, /class="seat-inspect"/);
  assert.match(APP, /function renderBotCard/);
  assert.match(APP, /function closeBotCard/);
  assert.match(APP, /closest\('#bot-card'\) \|\| t\.closest\('\.seat-inspect'\)/);
  assert.match(APP, /e\.key === 'Escape' && state\.botCardSeat != null\) \{ closeBotCard\(\); return; \}/);
  assert.match(APP, /e\.key === 'Escape' && chatIsOpen\(\)/);
  assert.match(APP, /bot-card-name/);
  assert.match(APP, /bot-card-level/);
  assert.match(APP, /bot-card-record/);
  assert.match(APP, /bot-card-blurb/);
  assert.match(APP, /o\.blurb && \(o\.blurb\[lang\] \|\| o\.blurb\.en\)/);
  assert.match(APP, /botCardRecord: '\{g\} games · \{w\} wins'/);
  assert.match(APP, /botCardRecord: '\{g\} partidas · \{w\} victorias'/);
  assert.match(APP, /botCardClose: 'Cerrar'/);
  assert.doesNotMatch(APP.match(/botCardRecord: '\{g\} partidas[^']*'/)[0], ACCENT);
  assert.doesNotMatch(APP.match(/botCardOpen: 'Sobre[^']*'/)[0], ACCENT);
  const cardFn = APP.slice(APP.indexOf('function renderBotCard'), APP.indexOf('function renderTableSeats'));
  assert.doesNotMatch(cardFn, /coin|moneda/i, 'coins stay in the lobby');
  assert.match(CSS, /#opponents \{[^}]*pointer-events: none/);
  assert.match(CSS, /\.seat-inspect \{[^}]*pointer-events: auto/);
  assert.match(CSS, /#bot-card \{[^}]*position:\s*absolute/);
  assert.match(CSS, /#bot-card \{[^}]*width:\s*min\(240px, 70%\)/);
  const fit = CSS.slice(CSS.indexOf('Fit to the viewport (Oct 5, 2026)'));
  assert.match(fit, /#game > #table \{[^}]*flex:\s*1 1 430px/);
  assert.doesNotMatch(CSS.slice(CSS.indexOf('Family bot card')), /#table \{[^}]*height/);
});

test('a taken discard is remembered for blocking, and an erratic bot turn stays legal', () => {
  const botMod = require('../src/bot');
  const orig = botMod.chooseDraw;
  botMod.chooseDraw = () => 'discard';
  const room = createRoom({ mode: 'solo', name: 'Ana', bots: 1, family: true });
  try {
    const seat = room.players.find((p) => p.isBot);
    seat.bot = { ...seat.bot, erratic: true, skill: 'erratic' };
    seat.style = { skill: 'erratic', risky: true };
    room.state.turn = seat.seat;
    room.state.phase = 'draw';
    const top = room.state.discard[room.state.discard.length - 1];
    assert.doesNotThrow(() => _internals.runBotTurns(room));
    assert.ok(Array.isArray(room.takenDiscards));
    assert.ok(room.takenDiscards.some((t) => t.id === top.id && t.seat === seat.seat));
    assert.ok(room.state && room.state.phase);
  } finally {
    botMod.chooseDraw = orig;
    rooms.delete(room.code);
  }
});
