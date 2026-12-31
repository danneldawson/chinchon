'use strict';

// Game modes (Dec 19, 2026): Classic stays the default; Minus 10 only closes
// on a clean -10, a 7-card meld is a -10 close (not an instant win), out at
// 51, win at -50, false close exposes the hand for the rest of the round.

const { test } = require('node:test');
const assert = require('node:assert');

const modes = require('../src/game-modes');
const { canClose, allCloseSplits, validateDeclaredClose, isChinchon } = require('../src/scoring');
const { createMatch, applyRound, isEliminated } = require('../src/match');
const { startRound, startNextRound, discardCard, closeOptions, drawFromStock, topOfDiscard, replenishStock } = require('../src/turn');
const { resolveRound } = require('../src/layoff');
const { beginLayoff, openPastCloser, layMeld, attachCard, declareReady, currentPlayer } = require('../src/layoff-interactive');
const bot = require('../src/bot');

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
const junkHand = () => [
  c(2, 'Copas'), c(5, 'Espadas'), c(7, 'Bastos'),
  c(10, 'Oros'), c(12, 'Copas'), c(11, 'Bastos'), c(4, 'Espadas'),
];
// Two formed melds plus one unmatched 7. Whole-hand value is 43; deadwood is 7.
const meldHand = () => [
  c(1, 'Bastos'), c(2, 'Bastos'), c(3, 'Bastos'),
  c(12, 'Oros'), c(12, 'Espadas'), c(12, 'Bastos'),
  c(7, 'Espadas'),
];
const meldHandValue = 1 + 2 + 3 + 10 + 10 + 10 + 7;

test('Classic is the default mode; unknown values fall back to Classic', () => {
  assert.strictEqual(modes.normalize(undefined), 'classic');
  assert.strictEqual(modes.normalize('classic'), 'classic');
  assert.strictEqual(modes.normalize('minus10'), 'minus10');
  assert.strictEqual(modes.normalize('chinchon'), 'chinchon');
  assert.strictEqual(modes.normalize('smokingBreak'), 'smokingBreak');
  assert.strictEqual(modes.normalize('nope'), 'classic');
  assert.strictEqual(createMatch(['A', 'B']).gameMode, 'classic');
  assert.strictEqual(modes.labels('classic').en, 'Classic');
  assert.strictEqual(modes.labels('classic').es, 'Clasico');
  assert.strictEqual(modes.labels('minus10').en, 'Minus 10');
  assert.strictEqual(modes.labels('minus10').es, 'Menos 10');
  assert.strictEqual(modes.labels('chinchon').en, 'Chinchon');
  assert.strictEqual(modes.labels('chinchon').es, 'Chinchon');
  assert.strictEqual(modes.labels('smokingBreak').en, 'Smoking Break');
  assert.strictEqual(modes.labels('smokingBreak').es, 'Pausa de Cigarro');
});

test('Classic close rules are unchanged: leftover <=5, chinchon, out at 101, floor -50 does not win', () => {
  assert.ok(canClose(cleanHand()).ok);
  assert.strictEqual(canClose(cleanHand()).score, -10);
  assert.ok(canClose(leftoverHand()).ok);
  assert.strictEqual(canClose(leftoverHand()).reason, 'closed with leftover');
  assert.strictEqual(canClose(chinchonHand()).reason, 'chinchon');
  assert.ok(!isEliminated(100));
  assert.ok(isEliminated(101));

  const match = createMatch(['Ana', 'Beto']);
  match.players[0].total = -45;
  applyRound(match, { valid: true, chinchon: false, scores: [-10, 12] });
  assert.strictEqual(match.players[0].total, -50);
  assert.strictEqual(match.gameOver, false, 'Classic does not win at -50');
});

test('Minus 10: only a clean -10 close is legal; leftover closes are refused', () => {
  assert.ok(canClose(cleanHand(), null, 'minus10').ok);
  assert.strictEqual(canClose(cleanHand(), null, 'minus10').score, -10);
  assert.ok(!canClose(leftoverHand(), null, 'minus10').ok);
  assert.strictEqual(allCloseSplits(leftoverHand(), null, 'minus10').length, 0);
  const declared = validateDeclaredClose(leftoverHand(), [
    leftoverHand().slice(0, 3), leftoverHand().slice(3, 6),
  ], null, 'minus10');
  assert.ok(!declared.ok);
});

test('Minus 10: a 7-card Chinchon scores -10 and does not win the match on the spot', () => {
  assert.ok(isChinchon(chinchonHand()));
  const close = canClose(chinchonHand(), null, 'minus10');
  assert.ok(close.ok);
  assert.strictEqual(close.reason, 'chinchon');
  assert.strictEqual(close.score, -10);
  const declared = validateDeclaredClose(chinchonHand(), [chinchonHand()], null, 'minus10');
  assert.ok(declared.ok);
  assert.strictEqual(declared.kind, 'chinchon');
  assert.strictEqual(declared.score, -10);

  const resolved = resolveRound([chinchonHand(), junkHand()], 0, [0, 1], null, 'minus10');
  assert.ok(resolved.valid);
  assert.strictEqual(resolved.chinchon, false);
  assert.strictEqual(resolved.gameOver, false);
  assert.strictEqual(resolved.scores[0], -10);

  const lo = beginLayoff([chinchonHand(), junkHand()], 0, [0, 1], { ok: true, kind: 'chinchon', melds: [chinchonHand()], leftovers: [] }, 'minus10');
  assert.ok(lo.valid);
  assert.strictEqual(lo.chinchon, false);
  assert.strictEqual(lo.phase, 'layoff');
  assert.ok(lo.locked.every(Boolean), 'a -10 close still locks the closer melds (R42)');

  const match = createMatch(['Ana', 'Beto'], 'minus10');
  applyRound(match, { valid: true, chinchon: true, winner: 0, closerIndex: 0, scores: [-10, 20] });
  assert.strictEqual(match.gameOver, false);
  assert.strictEqual(match.chinchonWinner, false);
  assert.strictEqual(match.players[0].total, -10);
});

test('Minus 10: hitting -50 or lower wins immediately', () => {
  const match = createMatch(['Ana', 'Beto'], 'minus10');
  match.players[0].total = -40;
  applyRound(match, { valid: true, chinchon: false, scores: [-10, 8] });
  assert.strictEqual(match.players[0].total, -50);
  assert.strictEqual(match.gameOver, true);
  assert.strictEqual(match.winner, 0);
});

test('Minus 10: 51 or more is out for good; 50 survives; no re-entry', () => {
  assert.ok(!isEliminated(50, 'minus10'));
  assert.ok(isEliminated(51, 'minus10'));
  const match = createMatch(['Ana', 'Beto', 'Cami'], 'minus10');
  match.players[1].total = 45;
  applyRound(match, { valid: true, chinchon: false, scores: [4, 6, 3] });
  assert.strictEqual(match.players[1].total, 51);
  assert.strictEqual(match.players[1].out, true);
  applyRound(match, { valid: true, chinchon: false, scores: [-10, 0, 5] });
  assert.strictEqual(match.players[1].out, true, 'no re-entry');
});

test('Minus 10: last player standing still wins if everyone else is out', () => {
  const match = createMatch(['Ana', 'Beto'], 'minus10');
  match.players[1].total = 50;
  applyRound(match, { valid: true, chinchon: false, scores: [3, 1] });
  assert.strictEqual(match.players[1].out, true);
  assert.strictEqual(match.gameOver, true);
  assert.strictEqual(match.winner, 0);
});

test('Minus 10 false close: discard lands, hand exposed, round continues, exposure lasts the round', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = 'minus10';
  state.phase = 'discard';
  state.turn = 0;
  const junk = junkHand();
  const thrown = c(12, 'Espadas');
  state.hands[0] = [...junk, thrown];
  const topBefore = state.discard[state.discard.length - 1];
  const res = discardCard(state, thrown, true);
  assert.ok(res.falseClose);
  assert.strictEqual(state.discard[state.discard.length - 1].id, thrown.id);
  assert.notStrictEqual(state.discard[state.discard.length - 1].id, topBefore && topBefore.id);
  assert.strictEqual(state.phase, 'draw');
  assert.strictEqual(state.turn, 1);
  assert.ok(state.falseClose);
  assert.strictEqual(state.falseClose.seat, 0);
  assert.strictEqual(state.falseClose.untilRoundEnd, true);
  assert.deepStrictEqual(state.falseClose.hand.map((x) => x.id).sort(), junk.map((x) => x.id).sort());

  // Opponent plays a full turn; exposure stays.
  drawFromStock(state);
  discardCard(state, state.hands[1][0], false);
  assert.ok(state.falseClose, 'still exposed after the other player');

  // False-closer draws and discards again: Minus 10 keeps the hand up.
  drawFromStock(state);
  discardCard(state, state.hands[0].find((x) => junk.some((j) => j.id === x.id)) || state.hands[0][0], false);
  assert.ok(state.falseClose, 'Minus 10 exposure lasts the rest of the round');

  const next = startNextRound(state, 2, () => 0.4, [0, 1]);
  assert.ok(!next.falseClose, 'exposure clears when the next round starts');
  assert.strictEqual(next.gameMode, 'minus10');
});

test('Classic false close still clears after the closer discards again', () => {
  const state = startRound(2, () => 0.5);
  state.phase = 'discard';
  state.turn = 0;
  const junk = junkHand();
  const thrown = c(12, 'Espadas');
  state.hands[0] = [...junk, thrown];
  discardCard(state, thrown, true);
  assert.ok(state.falseClose);
  assert.ok(!state.falseClose.untilRoundEnd);
  drawFromStock(state);
  discardCard(state, state.hands[1][0], false);
  drawFromStock(state);
  discardCard(state, state.hands[0][0], false);
  assert.strictEqual(state.falseClose, null);
});

test('Minus 10 valid -10 close still ends the round', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = 'minus10';
  state.phase = 'discard';
  state.turn = 0;
  const kept = cleanHand();
  const thrown = c(12, 'Copas');
  state.hands[0] = [...kept, thrown];
  const groups = [kept.slice(0, 4), kept.slice(4)];
  const verdict = validateDeclaredClose(kept, groups, null, 'minus10');
  const res = discardCard(state, thrown, true, verdict);
  assert.ok(res.closed);
  assert.strictEqual(state.phase, 'closed');
  assert.strictEqual(state.falseClose, null);
});

test('Minus 10: an empty stock reshuffles the discard pile and the round continues (R16)', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = 'minus10';
  // Drain the stock into the discard pile, keeping more than the face-up top.
  state.discard = [...state.stock, ...state.discard];
  state.stock = [];
  const top = topOfDiscard(state);
  const cardsBefore = state.stock.length + state.discard.length + state.hands.flat().length;
  assert.strictEqual(cardsBefore, 80);

  assert.ok(replenishStock(state, () => 0.3), 'empty stock is rebuilt from the discard pile');
  assert.ok(state.stock.length > 0, 'the round has cards to draw again');
  assert.strictEqual(state.discard.length, 1, 'only the top discard stays face up');
  assert.strictEqual(topOfDiscard(state).id, top.id, 'the visible discard is kept');
  assert.strictEqual(state.stock.length + state.discard.length + state.hands.flat().length, 80);

  // Drawing after the pile ran dry reshuffles and the turn continues.
  state.discard = [...state.stock, ...state.discard];
  state.stock = [];
  const keptTop = topOfDiscard(state).id;
  state.phase = 'draw';
  state.turn = 0;
  const draw = drawFromStock(state, () => 0.2);
  assert.ok(draw.ok, 'the draw succeeds after the reshuffle');
  assert.strictEqual(draw.reshuffled, true);
  assert.strictEqual(state.phase, 'discard', 'the round keeps going; only a close ends it');
  assert.notStrictEqual(state.phase, 'over');
  assert.strictEqual(topOfDiscard(state).id, keptTop);
  assert.strictEqual(state.hands[0].length, 8);

  // Minus 10 rounds can run long: a second empty-stock reshuffle still works.
  state.discard = [...state.stock, state.hands[0].pop(), ...state.discard];
  state.stock = [];
  state.phase = 'draw';
  const again = drawFromStock(state, () => 0.7);
  assert.ok(again.ok);
  assert.strictEqual(again.reshuffled, true);
  assert.strictEqual(state.phase, 'discard');
  assert.strictEqual(state.gameMode, 'minus10');
});

test('bots follow Minus 10: they only close on a clean -10, never a leftover', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = 'minus10';
  state.phase = 'discard';
  state.turn = 0;
  state.hands[0] = [...leftoverHand(), c(12, 'Copas')];
  const leftoverOpts = closeOptions(state);
  assert.strictEqual(leftoverOpts.length, 0, 'a leftover close is not offered in Minus 10');
  const hold = bot.chooseTurn(state, 'aggressive');
  assert.strictEqual(hold.close, false);

  state.hands[0] = [...cleanHand(), c(12, 'Copas')];
  const cleanOpts = closeOptions(state);
  assert.ok(cleanOpts.length > 0);
  const dump = bot.chooseTurn(state, 'cautious');
  assert.strictEqual(dump.close, true);

  state.hands[0] = [...chinchonHand(), c(12, 'Copas')];
  const chin = bot.chooseTurn(state, 'cautious');
  assert.strictEqual(chin.close, true, 'bots close a 7-card meld as a -10 in Minus 10');
});

test('Minus 10: after a -10 close, non-closers still lay formed melds and pay only unmatched deadwood', () => {
  const closer = cleanHand();
  const other = meldHand();
  const full = other.reduce((s, card) => s + (card.rank >= 10 ? 10 : card.rank), 0);
  assert.strictEqual(full, meldHandValue);

  const resolved = resolveRound([closer, other], 0, [0, 1], [closer.slice(0, 4), closer.slice(4)], 'minus10');
  assert.ok(resolved.valid);
  assert.strictEqual(resolved.scores[0], -10);
  assert.ok(resolved.laidOff[1].melds.length >= 2, 'the non-closer laid their formed melds');
  assert.strictEqual(resolved.scores[1], 7, 'only the unmatched 7 is scored');
  assert.notStrictEqual(resolved.scores[1], full, 'the whole 7-card hand is not charged');

  const lo = beginLayoff([closer, other], 0, [0, 1], {
    ok: true, kind: 'clean', melds: [closer.slice(0, 4), closer.slice(4)], leftovers: [],
  }, 'minus10');
  openPastCloser(lo, { manualCloser: true });
  assert.strictEqual(currentPlayer(lo), 1);
  assert.ok(layMeld(lo, other.slice(0, 3)).ok, 'non-closer may lay a formed run');
  assert.ok(layMeld(lo, other.slice(3, 6)).ok, 'non-closer may lay a formed set');
  declareReady(lo); // first lay-off round
  if (currentPlayer(lo) === 1) declareReady(lo);
  assert.strictEqual(lo.scores[1], 7, 'interactive lay-off also scores leftover deadwood only');
  assert.strictEqual(lo.remaining[1].length, 1);
});

test('Minus 10: lay off onto another non-closer meld, never onto the -10 closer', () => {
  const closer = cleanHand();
  const layer = [
    c(2, 'Copas'), c(3, 'Copas'), c(4, 'Copas'),
    c(10, 'Oros'), c(11, 'Oros'), c(12, 'Oros'),
    c(7, 'Espadas'),
  ];
  const holder = [
    c(5, 'Copas'),
    c(6, 'Bastos'), c(7, 'Bastos'), c(10, 'Bastos'),
    c(12, 'Espadas'), c(11, 'Espadas'), c(1, 'Espadas'),
  ];
  const declared = [closer.slice(0, 4), closer.slice(4)];
  const resolved = resolveRound([closer, layer, holder], 0, [0, 1, 2], declared, 'minus10');
  assert.ok(resolved.valid);
  assert.ok(resolved.laidOff[1].melds.length >= 1, 'non-closer laid own melds');
  assert.ok(resolved.laidOff[2].shed.some((card) => card.id === '5-Copas-0'), 'Minus 10 lays off onto another non-closer meld');
  assert.ok(!resolved.laidOff[2].shed.some((card) => card.suit === 'Copas' && card.rank === 1), 'did not attach onto the closer run');

  const lo = beginLayoff([closer, layer, holder], 0, [0, 1, 2], {
    ok: true, kind: 'clean', melds: declared, leftovers: [],
  }, 'minus10');
  assert.strictEqual(lo.allowLayoffs, true);
  assert.ok(lo.locked[0] && lo.locked[1], 'R42: -10 closer melds stay locked');
  openPastCloser(lo, { manualCloser: true });
  assert.strictEqual(currentPlayer(lo), 1);
  assert.ok(layMeld(lo, layer.slice(0, 3)).ok);
  const openMeld = lo.table.length - 1;
  declareReady(lo);
  if (currentPlayer(lo) === 1) declareReady(lo);
  assert.strictEqual(currentPlayer(lo), 2);
  const ontoCloser = attachCard(lo, holder[0], 0);
  assert.ok(!ontoCloser.ok, 'cannot lay off onto the -10 closer meld');
  const ontoOther = attachCard(lo, holder[0], openMeld);
  assert.ok(ontoOther.ok, 'can lay off onto another non-closer meld');
  assert.ok(!lo.remaining[2].some((card) => card.id === '5-Copas-0'));
});

test('Chinchon mode: non-closers lay melds; no lay-offs onto anyone', () => {
  const closer = chinchonHand();
  const layer = [
    c(2, 'Copas'), c(3, 'Copas'), c(4, 'Copas'),
    c(10, 'Oros'), c(11, 'Oros'), c(12, 'Oros'),
    c(7, 'Espadas'),
  ];
  const holder = [
    c(5, 'Copas'),
    c(6, 'Bastos'), c(7, 'Bastos'), c(10, 'Bastos'),
    c(12, 'Espadas'), c(11, 'Espadas'), c(1, 'Espadas'),
  ];
  const resolved = resolveRound([closer, layer, holder], 0, [0, 1, 2], [closer], 'chinchon');
  assert.ok(resolved.valid);
  assert.strictEqual(resolved.scores[0], 0);
  assert.strictEqual(resolved.laidOff[2].shed.length, 0, 'no leftover was laid off');
  assert.ok(resolved.laidOff[2].stuck.some((card) => card.id === '5-Copas-0'));

  const lo = beginLayoff([closer, layer, holder], 0, [0, 1, 2], {
    ok: true, kind: 'chinchon', melds: [closer], leftovers: [],
  }, 'chinchon');
  assert.strictEqual(lo.allowLayoffs, false);
  openPastCloser(lo, { manualCloser: true });
  assert.ok(layMeld(lo, layer.slice(0, 3)).ok);
  declareReady(lo);
  if (currentPlayer(lo) === 1) declareReady(lo);
  assert.strictEqual(currentPlayer(lo), 2);
  assert.ok(!attachCard(lo, holder[0], 0).ok, 'no lay-off onto the closer');
  assert.ok(!attachCard(lo, holder[0], lo.table.length - 1).ok, 'no lay-off onto another non-closer');
  assert.ok(lo.remaining[2].some((card) => card.id === '5-Copas-0'));
});

test('Chinchon mode: one lay-off turn counts you; Classic and Minus 10 still take two with 3 players', () => {
  const chinCloser = chinchonHand();
  const other = meldHand();
  const chin = beginLayoff([chinCloser, other], 0, [0, 1], {
    ok: true, kind: 'chinchon', melds: [chinCloser], leftovers: [],
  }, 'chinchon');
  assert.strictEqual(chin.layoffTurns, 1);
  openPastCloser(chin, { manualCloser: true });
  assert.strictEqual(currentPlayer(chin), 1);
  assert.ok(layMeld(chin, other.slice(0, 3)).ok);
  const first = declareReady(chin);
  assert.strictEqual(first.scoredPlayer, 1, 'Chinchon counts on the first Ready');
  assert.strictEqual(chin.scores[1], 7 + 10 + 10 + 10);
  assert.notStrictEqual(currentPlayer(chin), 1, 'no second Chinchon lay-off round');

  const classicCloser = cleanHand();
  const third = meldHand();
  const classic = beginLayoff([classicCloser, other, third], 0, [0, 1, 2], {
    ok: true, kind: 'clean', melds: [classicCloser.slice(0, 4), classicCloser.slice(4)], leftovers: [],
  }, 'classic');
  assert.strictEqual(classic.layoffTurns, 2);
  openPastCloser(classic, { manualCloser: true });
  const classicFirst = declareReady(classic);
  assert.ok(classicFirst.passed === 1, 'Classic first Ready waits for the second round');
  assert.strictEqual(classic.scores[1], null);

  const minus = beginLayoff([classicCloser, other, third], 0, [0, 1, 2], {
    ok: true, kind: 'clean', melds: [classicCloser.slice(0, 4), classicCloser.slice(4)], leftovers: [],
  }, 'minus10');
  assert.strictEqual(minus.layoffTurns, 2);
  openPastCloser(minus, { manualCloser: true });
  const minusFirst = declareReady(minus);
  assert.ok(minusFirst.passed === 1, 'Minus 10 first Ready waits for the second round');
});

test('Classic still allows a lay-off onto another player meld after a leftover close', () => {
  const layer = [
    c(2, 'Copas'), c(3, 'Copas'), c(4, 'Copas'),
    c(10, 'Oros'), c(11, 'Oros'), c(12, 'Oros'),
    c(7, 'Espadas'),
  ];
  const holder = [
    c(5, 'Copas'),
    c(6, 'Bastos'), c(7, 'Bastos'), c(10, 'Bastos'),
    c(12, 'Espadas'), c(11, 'Espadas'), c(1, 'Espadas'),
  ];
  const classic = resolveRound([
    [
      c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
      c(11, 'Oros'), c(11, 'Espadas'), c(11, 'Bastos'),
      c(2, 'Bastos'),
    ],
    layer,
    holder,
  ], 0);
  assert.ok(classic.valid);
  assert.ok(classic.laidOff[2].shed.some((card) => card.id === '5-Copas-0'), 'Classic still lays off onto an open meld');
});

test('Chinchon mode: only a 7-card Chinchon closes; a -10 hand is not a close', () => {
  assert.ok(canClose(chinchonHand(), null, 'chinchon').ok);
  assert.strictEqual(canClose(chinchonHand(), null, 'chinchon').reason, 'chinchon');
  assert.strictEqual(canClose(chinchonHand(), null, 'chinchon').score, 0);
  assert.ok(!canClose(cleanHand(), null, 'chinchon').ok);
  assert.strictEqual(allCloseSplits(cleanHand(), null, 'chinchon').length, 0);
  const declaredChin = validateDeclaredClose(chinchonHand(), [chinchonHand()], null, 'chinchon');
  assert.ok(declaredChin.ok);
  assert.strictEqual(declaredChin.score, 0);
  const declaredClean = validateDeclaredClose(cleanHand(), [cleanHand().slice(0, 4), cleanHand().slice(4)], null, 'chinchon');
  assert.ok(!declaredClean.ok);
});

test('Chinchon mode: a wild Chinchon and a 12-to-1 wrap close for 0', () => {
  const wildRun = [
    c(1, 'Oros'), c(2, 'Bastos'), c(3, 'Bastos'), c(4, 'Bastos'),
    c(5, 'Bastos'), c(6, 'Bastos'), c(7, 'Bastos'),
  ];
  assert.ok(isChinchon(wildRun));
  assert.ok(canClose(wildRun, null, 'chinchon').ok);
  assert.strictEqual(canClose(wildRun, null, 'chinchon').score, 0);

  const wrap = [
    c(7, 'Copas'), c(10, 'Copas'), c(11, 'Copas'), c(12, 'Copas'),
    c(1, 'Copas'), c(5, 'Copas'), c(6, 'Copas'),
  ];
  // 5-6-7-10-11-12-1 is a wrap run (R37); the 1 ends it (R43).
  assert.ok(isChinchon(wrap), 'wrap 12 to 1 is a Chinchon');
  assert.ok(canClose(wrap, null, 'chinchon').ok);
});

test('Chinchon mode: closing scores 0, opponents pay deadwood, match continues, out at 76', () => {
  const closer = chinchonHand();
  const other = meldHand();
  const resolved = resolveRound([closer, other], 0, [0, 1], [closer], 'chinchon');
  assert.ok(resolved.valid);
  assert.strictEqual(resolved.chinchon, false, 'does not win the match on the spot');
  assert.strictEqual(resolved.gameOver, false);
  assert.strictEqual(resolved.scores[0], 0);
  assert.ok(resolved.laidOff[1].melds.length >= 2);
  assert.strictEqual(resolved.scores[1], 7);

  const lo = beginLayoff([closer, other], 0, [0, 1], {
    ok: true, kind: 'chinchon', melds: [closer], leftovers: [],
  }, 'chinchon');
  assert.ok(lo.valid);
  assert.strictEqual(lo.phase, 'layoff');
  assert.strictEqual(lo.gameOver, false);
  openPastCloser(lo, { manualCloser: true });
  assert.strictEqual(lo.scores[0], 0);
  assert.strictEqual(currentPlayer(lo), 1);
  assert.ok(layMeld(lo, other.slice(0, 3)).ok);
  assert.ok(layMeld(lo, other.slice(3, 6)).ok);
  declareReady(lo);
  if (currentPlayer(lo) === 1) declareReady(lo);
  assert.strictEqual(lo.scores[1], 7);

  const match = createMatch(['Ana', 'Beto'], 'chinchon');
  applyRound(match, { valid: true, chinchon: true, winner: 0, closerIndex: 0, scores: [0, 7] });
  assert.strictEqual(match.gameOver, false);
  assert.strictEqual(match.chinchonWinner, false);
  assert.strictEqual(match.players[0].total, 0);
  assert.strictEqual(match.players[1].total, 7);

  match.players[1].total = 75;
  applyRound(match, { valid: true, chinchon: false, closerIndex: 0, scores: [0, 1] });
  assert.strictEqual(match.players[1].total, 76);
  assert.strictEqual(match.players[1].out, true);
  assert.strictEqual(match.gameOver, true);
  assert.strictEqual(match.winner, 0);
  assert.ok(!isEliminated(75, 'chinchon'));
  assert.ok(isEliminated(76, 'chinchon'));
});

test('Chinchon mode: 75 stays in and 76 is out', () => {
  const stay = createMatch(['Ana', 'Beto'], 'chinchon');
  stay.players[1].total = 74;
  applyRound(stay, { valid: true, chinchon: false, closerIndex: 0, scores: [0, 1] });
  assert.strictEqual(stay.players[1].total, 75);
  assert.strictEqual(stay.players[1].out, false);
  assert.strictEqual(stay.gameOver, false);

  const out = createMatch(['Ana', 'Beto'], 'chinchon');
  out.players[1].total = 75;
  applyRound(out, { valid: true, chinchon: false, closerIndex: 0, scores: [0, 1] });
  assert.strictEqual(out.players[1].total, 76);
  assert.strictEqual(out.players[1].out, true);
  assert.strictEqual(out.gameOver, true);
  assert.strictEqual(out.winner, 0);
});

test('Chinchon mode: last two tied bust play one sudden-death round; winning it wins the match', () => {
  const match = createMatch(['Ana', 'Beto'], 'chinchon');
  match.players[0].total = 70;
  match.players[1].total = 70;
  applyRound(match, { valid: true, chinchon: true, winner: 0, closerIndex: 0, scores: [6, 6] });
  assert.strictEqual(match.players[0].total, 76);
  assert.strictEqual(match.players[1].total, 76);
  assert.strictEqual(match.gameOver, false, 'tied last-two bust does not end the match');
  assert.ok(match.tiebreak && match.tiebreak.pending);
  assert.deepStrictEqual(match.tiebreak.seats, [0, 1]);
  assert.strictEqual(match.players[0].out, false);
  assert.strictEqual(match.players[1].out, false);

  applyRound(match, { valid: true, chinchon: true, winner: 1, closerIndex: 1, scores: [0, 8] });
  assert.strictEqual(match.gameOver, true);
  assert.strictEqual(match.winner, 1, 'winning the tiebreaker round wins the match');
  assert.ok(match.tiebreak && match.tiebreak.pending === false);
});

test('Chinchon mode: last two of three tied bust still get the sudden-death round', () => {
  const match = createMatch(['Ana', 'Beto', 'Cami'], 'chinchon');
  match.players[2].total = 76;
  match.players[2].out = true;
  match.eliminatedOrder = [2];
  match.players[0].total = 70;
  match.players[1].total = 70;
  applyRound(match, { valid: true, chinchon: true, winner: 0, closerIndex: 0, scores: [6, 6, 0] });
  assert.strictEqual(match.gameOver, false);
  assert.ok(match.tiebreak && match.tiebreak.pending);
  assert.deepStrictEqual(match.tiebreak.seats, [0, 1]);
  assert.strictEqual(match.players[2].out, true);
});

test('Chinchon mode: last two bust with different totals, lower score wins, no tiebreak', () => {
  const match = createMatch(['Ana', 'Beto'], 'chinchon');
  match.players[0].total = 70;
  match.players[1].total = 72;
  applyRound(match, { valid: true, chinchon: false, closerIndex: 0, scores: [6, 6] });
  assert.strictEqual(match.players[0].total, 76);
  assert.strictEqual(match.players[1].total, 78);
  assert.strictEqual(match.gameOver, true);
  assert.strictEqual(match.winner, 0);
  assert.ok(!match.tiebreak || !match.tiebreak.pending);
});

test('Chinchon mode false close: a -10 hand exposes cards and the round continues', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = 'chinchon';
  state.phase = 'discard';
  state.turn = 0;
  const kept = cleanHand();
  const thrown = c(12, 'Copas');
  state.hands[0] = [...kept, thrown];
  const verdict = validateDeclaredClose(kept, [kept.slice(0, 4), kept.slice(4)], null, 'chinchon');
  const res = discardCard(state, thrown, true, verdict);
  assert.ok(res.falseClose);
  assert.strictEqual(state.discard[state.discard.length - 1].id, thrown.id);
  assert.strictEqual(state.phase, 'draw');
  assert.ok(state.falseClose && state.falseClose.untilRoundEnd);
});

test('Chinchon mode: empty stock reshuffles and the round continues', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = 'chinchon';
  state.discard = [...state.stock, ...state.discard];
  state.stock = [];
  const topId = topOfDiscard(state).id;
  state.phase = 'draw';
  const draw = drawFromStock(state, () => 0.2);
  assert.ok(draw.ok);
  assert.strictEqual(draw.reshuffled, true);
  assert.strictEqual(state.phase, 'discard');
  assert.strictEqual(topOfDiscard(state).id, topId);
});

test('bots in Chinchon mode close only on a valid Chinchon', () => {
  const state = startRound(2, () => 0.5);
  state.gameMode = 'chinchon';
  state.phase = 'discard';
  state.turn = 0;
  state.hands[0] = [...cleanHand(), c(12, 'Copas')];
  assert.strictEqual(closeOptions(state).length, 0);
  assert.strictEqual(bot.chooseTurn(state, 'aggressive').close, false);

  state.hands[0] = [...chinchonHand(), c(12, 'Copas')];
  assert.ok(closeOptions(state).length > 0);
  assert.strictEqual(bot.chooseTurn(state, 'cautious').close, true);
});
