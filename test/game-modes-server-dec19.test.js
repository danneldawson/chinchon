'use strict';

// Server/state coverage for Classic + Minus 10 (Dec 19, 2026).
// Coins off: these tests cover rules, not the shop gate (see game-modes-shop).
process.env.CHINCHON_COINS = 'off';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer, rooms, _internals } = require('../server');

let server;
let base;

function api(method, p, body) {
  return fetch(base + p, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
}
const state = (code, seat) => api('GET', `/api/state?code=${code}&seat=${seat}`).then((r) => r.json);

test.before(async () => {
  process.env.CHINCHON_TEST_HOOKS = '1';
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { delete process.env.CHINCHON_TEST_HOOKS; if (server) server.close(); });

async function twoHumans(gameMode) {
  const { json: a } = await api('POST', '/api/room/new', { mode: 'multi', name: 'Dan', gameMode });
  const { json: b } = await api('POST', '/api/room/join', { code: a.code, name: 'Ana' });
  await api('POST', '/api/room/start', { code: a.code, seat: a.seatId });
  const seats = [a.seatId, b.seatId];
  for (const s of seats) {
    const v = await state(a.code, s);
    if (v.isYourTurn && v.phase === 'draw') {
      await api('POST', '/api/draw', { code: a.code, seat: s, from: 'stock' });
      return { code: a.code, me: s, other: seats.find((x) => x !== s) };
    }
  }
  throw new Error('nobody on turn');
}
const rig = (code, seat, cardIds) => api('POST', '/api/test/rig', { code, seat, cardIds });

const CLEAN8 = ['4-Copas-0', '5-Copas-0', '6-Copas-0', '7-Copas-0', '11-Oros-0', '11-Espadas-0', '11-Bastos-0', '12-Copas-0'];
const CLEAN_MELDS = [['4-Copas-0', '5-Copas-0', '6-Copas-0', '7-Copas-0'], ['11-Oros-0', '11-Espadas-0', '11-Bastos-0']];
const JUNK8 = ['2-Copas-0', '5-Espadas-0', '7-Bastos-0', '10-Oros-0', '12-Copas-0', '11-Bastos-0', '4-Espadas-0', '12-Espadas-0'];
const LEFTOVER8 = ['5-Copas-0', '6-Copas-0', '7-Copas-0', '11-Oros-0', '11-Espadas-0', '11-Bastos-0', '2-Bastos-0', '12-Espadas-0'];

test('rooms without a gameMode, and public lobby tables, stay Classic', async () => {
  const solo = await api('POST', '/api/room/new', { mode: 'solo', name: 'Soloist' });
  const v = await state(solo.json.code, solo.json.seatId);
  assert.strictEqual(v.gameMode, 'classic');
  assert.strictEqual(v.mode, 'solo');
  assert.strictEqual(v.xpToWin, 500);
  assert.strictEqual(v.xpChinchonWin, 1000);

  const created = await api('POST', '/api/room/new', { mode: 'multi', name: 'Hosty' });
  const waiting = await state(created.json.code, created.json.seatId);
  assert.strictEqual(waiting.gameMode, 'classic');
  assert.strictEqual(waiting.xpToWin, 500);
  assert.strictEqual(waiting.xpChinchonWin, 1000);
});

test('Solo and Create room accept Minus 10 and Chinchon; unknown modes fall back to Classic', async () => {
  const solo = await api('POST', '/api/room/new', { mode: 'solo', name: 'MinusSolo', gameMode: 'minus10' });
  const minus = await state(solo.json.code, solo.json.seatId);
  assert.strictEqual(minus.gameMode, 'minus10');
  assert.strictEqual(minus.xpToWin, 750);
  assert.strictEqual(minus.xpChinchonWin, null);
  const chin = await api('POST', '/api/room/new', { mode: 'solo', name: 'ChinSolo', gameMode: 'chinchon' });
  const chinView = await state(chin.json.code, chin.json.seatId);
  assert.strictEqual(chinView.gameMode, 'chinchon');
  assert.strictEqual(chinView.xpToWin, 750);
  assert.strictEqual(chinView.xpChinchonWin, null);
  const junk = await api('POST', '/api/room/new', { mode: 'solo', name: 'JunkMode', gameMode: 'wild' });
  const junkView = await state(junk.json.code, junk.json.seatId);
  assert.strictEqual(junkView.gameMode, 'classic');
  assert.strictEqual(junkView.xpToWin, 500);
  assert.strictEqual(junkView.xpChinchonWin, 1000);
});

test('Classic table header XP-to-win is 500; Minus 10 and Chinchon stay 750', async () => {
  const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const labels = [...APP.matchAll(/xpToWin: '([^']+)'/g)].map((m) => m[1]);
  assert.deepStrictEqual(labels, ['{n} XP to win', '{n} XP por ganar']);

  const classic = await api('POST', '/api/room/new', { mode: 'solo', name: 'ClassicXpHdr' });
  const classicView = await state(classic.json.code, classic.json.seatId);
  assert.strictEqual(classicView.xpToWin, 500);
  assert.strictEqual(labels[0].replace('{n}', String(classicView.xpToWin)), '500 XP to win');
  assert.strictEqual(labels[1].replace('{n}', String(classicView.xpToWin)), '500 XP por ganar');

  const minus = await api('POST', '/api/room/new', { mode: 'solo', name: 'MinusXpHdr', gameMode: 'minus10' });
  const minusView = await state(minus.json.code, minus.json.seatId);
  assert.strictEqual(minusView.xpToWin, 750);
  assert.strictEqual(labels[0].replace('{n}', String(minusView.xpToWin)), '750 XP to win');
  assert.strictEqual(labels[1].replace('{n}', String(minusView.xpToWin)), '750 XP por ganar');

  const chin = await api('POST', '/api/room/new', { mode: 'solo', name: 'ChinXpHdr', gameMode: 'chinchon' });
  const chinView = await state(chin.json.code, chin.json.seatId);
  assert.strictEqual(chinView.xpToWin, 750);
  assert.strictEqual(labels[0].replace('{n}', String(chinView.xpToWin)), '750 XP to win');
  assert.strictEqual(labels[1].replace('{n}', String(chinView.xpToWin)), '750 XP por ganar');
  assert.doesNotMatch(labels[1], /[áéíóúÁÉÍÓÚüÜ]/);
});

test('Minus 10: Close stays available on a junk discard turn; Classic still gates it', async () => {
  const classic = await twoHumans('classic');
  await rig(classic.code, classic.me, JUNK8);
  const cv = await state(classic.code, classic.me);
  assert.strictEqual(cv.canClose, false);
  assert.ok((cv.closeCards || []).every((c) => c.ok === false));

  const m10 = await twoHumans('minus10');
  await rig(m10.code, m10.me, JUNK8);
  const mv = await state(m10.code, m10.me);
  assert.strictEqual(mv.gameMode, 'minus10');
  assert.strictEqual(mv.canClose, true, 'Minus 10 never pre-checks Close');
  assert.ok((mv.closeCards || []).every((c) => c.ok === true));
});

test('Minus 10 valid -10 close scores -10 and starts the lay-off', async () => {
  const { code, me, other } = await twoHumans('minus10');
  await rig(code, me, CLEAN8);
  const r = await api('POST', '/api/discard', { code, seat: me, cardId: '12-Copas-0', close: true, melds: CLEAN_MELDS });
  assert.strictEqual(r.status, 200);
  const v = await state(code, other);
  assert.strictEqual(v.phase, 'layoff');
  assert.ok(v.layoff);
  assert.strictEqual(v.falseClose, null);
});

test('Minus 10 HTTP: non-closers lay formed melds and score only unmatched deadwood', async () => {
  const { code, me, other } = await twoHumans('minus10');
  await rig(code, me, CLEAN8);
  const otherHand = ['1-Bastos-0', '2-Bastos-0', '3-Bastos-0', '12-Oros-0', '12-Espadas-0', '12-Bastos-0', '7-Espadas-0'];
  await rig(code, other, otherHand);
  const closed = await api('POST', '/api/discard', { code, seat: me, cardId: '12-Copas-0', close: true, melds: CLEAN_MELDS });
  assert.strictEqual(closed.status, 200);
  let v = await state(code, other);
  assert.strictEqual(v.phase, 'layoff');
  assert.strictEqual(v.isYourTurn, true, 'the non-closer lays off first');
  assert.strictEqual((await api('POST', '/api/layoff/lay', { code, seat: other, cardIds: ['1-Bastos-0', '2-Bastos-0', '3-Bastos-0'] })).status, 200);
  assert.strictEqual((await api('POST', '/api/layoff/lay', { code, seat: other, cardIds: ['12-Oros-0', '12-Espadas-0', '12-Bastos-0'] })).status, 200);
  // Two lay-off rounds (Dec 15). Ready twice unless the hand is already empty.
  await api('POST', '/api/layoff/ready', { code, seat: other });
  v = await state(code, other);
  if (v.phase === 'layoff' && v.isYourTurn) await api('POST', '/api/layoff/ready', { code, seat: other });
  // Finish anyone still to act so the round can score.
  for (let i = 0; i < 6; i++) {
    const a = await state(code, me);
    const b = await state(code, other);
    if (a.phase !== 'layoff' && b.phase !== 'layoff') break;
    if (a.isYourTurn) await api('POST', '/api/layoff/ready', { code, seat: me });
    else if (b.isYourTurn) await api('POST', '/api/layoff/ready', { code, seat: other });
  }
  const done = await state(code, other);
  const otherScore = done.scoreboard.find((p) => p.id === other);
  const closerScore = done.scoreboard.find((p) => p.id === me);
  assert.strictEqual(closerScore.total, -10);
  assert.strictEqual(otherScore.total, 7, 'non-closer pays the unmatched 7, not the whole hand (43)');
});

test('Minus 10 leftover close is a false close: discard lands, hand exposed, round continues', async () => {
  const { code, me, other } = await twoHumans('minus10');
  await rig(code, me, LEFTOVER8);
  const r = await api('POST', '/api/discard', {
    code, seat: me, cardId: '12-Espadas-0', close: true,
    melds: [['5-Copas-0', '6-Copas-0', '7-Copas-0'], ['11-Oros-0', '11-Espadas-0', '11-Bastos-0']],
  });
  assert.strictEqual(r.status, 200);
  const o = await state(code, other);
  assert.ok(o.falseClose, 'the other player sees the false close');
  assert.strictEqual(o.falseClose.untilRoundEnd, true);
  assert.deepStrictEqual(o.falseClose.hand.map((c) => c.id).sort(), LEFTOVER8.filter((id) => id !== '12-Espadas-0').sort());
  const exposed = (o.opponents || []).find((p) => p.seat === o.falseClose.seat);
  assert.ok(exposed && exposed.exposed);
  assert.deepStrictEqual((exposed.exposedHand || []).map((c) => c.id).sort(), o.falseClose.hand.map((c) => c.id).sort());
  assert.strictEqual(o.phase, 'draw');
  assert.strictEqual(o.isYourTurn, true);
  assert.deepStrictEqual(o.scoreboard.map((p) => p.total), [0, 0]);
  const mine = await state(code, me);
  const meOpp = (mine.opponents || []).find((p) => !p.isYou);
  assert.ok(!meOpp.exposedHand, 'the other hidden hand stays hidden');

  await api('POST', '/api/draw', { code, seat: other, from: 'stock' });
  const ov = await state(code, other);
  await api('POST', '/api/discard', { code, seat: other, cardId: ov.yourHand[0].id });
  await api('POST', '/api/draw', { code, seat: me, from: 'stock' });
  const mv = await state(code, me);
  await api('POST', '/api/discard', { code, seat: me, cardId: mv.yourHand[0].id });
  assert.ok((await state(code, other)).falseClose, 'Minus 10 exposure lasts the rest of the round');
});

test('Minus 10 two-step Close without a -10 becomes a false close at confirm', async () => {
  const { code, me, other } = await twoHumans('minus10');
  await rig(code, me, JUNK8);
  const start = await api('POST', '/api/discard', { code, seat: me, cardId: '12-Espadas-0', close: true });
  assert.strictEqual(start.status, 200);
  assert.strictEqual(start.json.phase, 'arrange');
  const conf = await api('POST', '/api/close-confirm', { code, seat: me, melds: [] });
  assert.strictEqual(conf.status, 200);
  const o = await state(code, other);
  assert.ok(o.falseClose);
  assert.strictEqual(o.phase, 'draw');
});

test('snapshots without gameMode restore as Classic; Minus 10 and exposure persist', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-mode-')), 'rooms.json');
  const solo = await api('POST', '/api/room/new', { mode: 'solo', name: 'Snap10', gameMode: 'minus10' });
  const room = rooms.get(solo.json.code);
  room.state.falseClose = { seat: 0, hand: room.state.hands[0].slice(), reason: 'test', untilRoundEnd: true };
  assert.ok(_internals.saveRooms(file));
  const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete snap.rooms[0].gameMode;
  fs.writeFileSync(file, JSON.stringify(snap));
  rooms.clear();
  assert.ok(_internals.loadRooms(file) >= 1);
  const restoredClassic = [...rooms.values()][0];
  assert.strictEqual(restoredClassic.gameMode, 'classic');

  const solo2 = await api('POST', '/api/room/new', { mode: 'solo', name: 'SnapKeep', gameMode: 'minus10' });
  const room2 = rooms.get(solo2.json.code);
  room2.state.falseClose = { seat: 0, hand: room2.state.hands[0].slice(), reason: 'test', untilRoundEnd: true };
  assert.ok(_internals.saveRooms(file));
  rooms.clear();
  assert.ok(_internals.loadRooms(file) >= 1);
  const kept = rooms.get(solo2.json.code);
  assert.strictEqual(kept.gameMode, 'minus10');
  assert.ok(kept.state.falseClose && kept.state.falseClose.untilRoundEnd);
});

test('Chinchon mode HTTP: a Chinchon scores 0, others lay off, match continues', async () => {
  const { code, me, other } = await twoHumans('chinchon');
  const chin8 = ['1-Bastos-0', '2-Bastos-0', '3-Bastos-0', '4-Bastos-0', '5-Bastos-0', '6-Bastos-0', '7-Bastos-0', '12-Copas-0'];
  await rig(code, me, chin8);
  await rig(code, other, ['1-Copas-0', '2-Copas-0', '3-Copas-0', '12-Oros-0', '12-Espadas-0', '11-Oros-0', '7-Espadas-0']);
  const closed = await api('POST', '/api/discard', {
    code, seat: me, cardId: '12-Copas-0', close: true,
    melds: [['1-Bastos-0', '2-Bastos-0', '3-Bastos-0', '4-Bastos-0', '5-Bastos-0', '6-Bastos-0', '7-Bastos-0']],
  });
  assert.strictEqual(closed.status, 200);
  assert.strictEqual(closed.json.gameOver, false, 'Chinchon mode does not end the match');
  assert.strictEqual(closed.json.chinchonWin, false);
  let v = await state(code, other);
  assert.strictEqual(v.phase, 'layoff');
  assert.strictEqual(v.layoff.yourLastTurn, true, 'Chinchon has no second lay-off round');
  assert.strictEqual(v.layoff.allowLayoffs, false);
  if (v.isYourTurn) {
    await api('POST', '/api/layoff/lay', { code, seat: other, cardIds: ['1-Copas-0', '2-Copas-0', '3-Copas-0'] });
    await api('POST', '/api/layoff/ready', { code, seat: other });
    v = await state(code, other);
    assert.ok(!v.isYourTurn || v.phase !== 'layoff', 'one Ready counts the Chinchon hand');
  }
  for (let i = 0; i < 6; i++) {
    const a = await state(code, me);
    const b = await state(code, other);
    if (a.phase !== 'layoff' && b.phase !== 'layoff') break;
    if (a.isYourTurn) await api('POST', '/api/layoff/ready', { code, seat: me });
    else if (b.isYourTurn) await api('POST', '/api/layoff/ready', { code, seat: other });
  }
  const done = await state(code, other);
  assert.strictEqual(done.gameOver, false);
  assert.strictEqual(done.scoreboard.find((p) => p.id === me).total, 0);
  assert.ok(done.scoreboard.find((p) => p.id === other).total < 1 + 2 + 3 + 10 + 10 + 10 + 7, 'opponent is not charged the whole hand');
});

test('Chinchon mode HTTP: a -10 hand is a false close and exposes cards', async () => {
  const { code, me, other } = await twoHumans('chinchon');
  await rig(code, me, CLEAN8);
  const r = await api('POST', '/api/discard', { code, seat: me, cardId: '12-Copas-0', close: true, melds: CLEAN_MELDS });
  assert.strictEqual(r.status, 200);
  const o = await state(code, other);
  assert.ok(o.falseClose);
  assert.strictEqual(o.falseClose.untilRoundEnd, true);
  assert.strictEqual(o.phase, 'draw');
  assert.strictEqual(o.gameOver, false);
});

test('Minus 10 empty stock reshuffles over HTTP and the round continues', async () => {
  const solo = await api('POST', '/api/room/new', { mode: 'solo', name: 'Reshuf', gameMode: 'minus10', bots: 1 });
  const room = rooms.get(solo.json.code);
  const st = room.state;
  st.discard = [...st.stock, ...st.discard];
  st.stock = [];
  const topId = st.discard[st.discard.length - 1].id;
  // Force the human to draw if it is their turn; otherwise the next draw still reshuffles.
  if (st.phase === 'draw' && !room.players[st.turn].isBot) {
    const r = await api('POST', '/api/draw', { code: solo.json.code, seat: solo.json.seatId, from: 'stock' });
    assert.strictEqual(r.status, 200);
  } else {
    const turn = require('../src/turn');
    const drawn = turn.drawFromStock(st);
    assert.ok(drawn.ok);
    assert.strictEqual(drawn.reshuffled, true);
  }
  const after = rooms.get(solo.json.code).state;
  assert.notStrictEqual(after.phase, 'over');
  assert.ok(after.stock.length + after.discard.length > 0);
  assert.ok(after.discard.some((c) => c.id === topId) || after.hands.flat().some((c) => c.id === topId) || after.stock.some((c) => c.id === topId));
});
