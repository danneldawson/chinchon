'use strict';

// Room UPON (Dec 28, 2026): Minus 10 Close discarded 4-Bastos-0 and the kept
// seven were a clean -10, but Confirm reached /api/close-confirm with
// melds: [] and the table recorded a false close ("no combinations declared").
// An empty declaration with a legal close now lays the engine split. A hand
// that cannot close still false-closes. A wrong grouping the player laid
// still false-closes. Classic still 400s an empty confirm.

process.env.CHINCHON_COINS = 'off';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createServer, rooms } = require('../server');
const { canClose, validateDeclaredClose } = require('../src/scoring');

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

const c = (id) => {
  const [rank, suit, deckId] = id.split('-');
  return { id, rank: Number(rank), suit, deckId: Number(deckId) };
};

// Seat 0 kept these after drawing 1-Oros-0 and closing with 4-Bastos-0.
const UPON_KEPT = ['5-Copas-1', '12-Oros-1', '5-Espadas-0', '1-Oros-1', '12-Bastos-1', '12-Copas-0', '1-Oros-0'];
const UPON8 = [...UPON_KEPT, '4-Bastos-0'];
const JUNK8 = ['2-Copas-0', '5-Espadas-0', '7-Bastos-0', '10-Oros-0', '12-Copas-0', '11-Bastos-0', '4-Espadas-0', '12-Espadas-0'];
const WRONG_UPON = [['5-Copas-1', '5-Espadas-0', '1-Oros-1']];

async function finishLayoff(code, me, other) {
  for (let i = 0; i < 8; i++) {
    const a = await state(code, me);
    const b = await state(code, other);
    if (a.phase !== 'layoff' && b.phase !== 'layoff') return a.phase === 'layoff' ? b : a;
    if (a.isYourTurn) await api('POST', '/api/layoff/ready', { code, seat: me });
    else if (b.isYourTurn) await api('POST', '/api/layoff/ready', { code, seat: other });
    else break;
  }
  return state(code, me);
}

test('UPON kept hand is a legal Minus 10 -10; empty groups are "no combinations declared"', () => {
  const kept = UPON_KEPT.map(c);
  const close = canClose(kept, 0, 'minus10');
  assert.strictEqual(close.ok, true);
  assert.strictEqual(close.score, -10);
  assert.strictEqual(close.reason, 'closed clean');
  const empty = validateDeclaredClose(kept, [], 0, 'minus10');
  assert.strictEqual(empty.ok, false);
  assert.strictEqual(empty.reason, 'no combinations declared');
});

test('Minus 10 close-confirm with melds: [] on the UPON hand scores -10', async () => {
  const { code, me, other } = await twoHumans('minus10');
  await rig(code, me, UPON8);
  const start = await api('POST', '/api/discard', { code, seat: me, cardId: '4-Bastos-0', close: true });
  assert.strictEqual(start.status, 200);
  assert.strictEqual(start.json.phase, 'arrange');
  assert.deepStrictEqual(start.json.yourHand.map((x) => x.id).sort(), [...UPON_KEPT].sort());

  const conf = await api('POST', '/api/close-confirm', { code, seat: me, melds: [] });
  assert.strictEqual(conf.status, 200, conf.json && conf.json.error);
  const after = await state(code, other);
  assert.strictEqual(after.falseClose, null, 'a legal -10 is not a false close');
  assert.ok(after.layoff || after.phase === 'layoff' || after.roundEnd, after.phase);
  const room = rooms.get(code);
  assert.ok(!room.state.falseClose, 'server did not record a false close');

  const done = await finishLayoff(code, me, other);
  const closer = done.scoreboard.find((p) => p.id === me);
  assert.strictEqual(closer.total, -10);
});

test('Minus 10 empty confirm on a hand that cannot close still false-closes', async () => {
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
  const room = rooms.get(code);
  assert.strictEqual(room.state.falseClose.reason, 'no combinations declared');
});

test('Minus 10 wrong grouping of the UPON hand stays a false close', async () => {
  const { code, me, other } = await twoHumans('minus10');
  await rig(code, me, UPON8);
  await api('POST', '/api/discard', { code, seat: me, cardId: '4-Bastos-0', close: true });
  const conf = await api('POST', '/api/close-confirm', { code, seat: me, melds: WRONG_UPON });
  assert.strictEqual(conf.status, 200);
  const o = await state(code, other);
  assert.ok(o.falseClose, 'a laid-out miss is still a false close');
  assert.strictEqual(o.phase, 'draw');
});

test('Classic empty close-confirm is still refused', async () => {
  const { code, me } = await twoHumans('classic');
  const closer8 = ['5-Copas-0', '6-Copas-0', '7-Copas-0', '11-Oros-0', '11-Espadas-0', '11-Bastos-0', '2-Bastos-0', '12-Espadas-0'];
  await rig(code, me, closer8);
  const start = await api('POST', '/api/discard', { code, seat: me, cardId: '12-Espadas-0', close: true });
  assert.strictEqual(start.status, 200);
  assert.strictEqual(start.json.phase, 'arrange');
  const conf = await api('POST', '/api/close-confirm', { code, seat: me, melds: [] });
  assert.strictEqual(conf.status, 400);
  assert.strictEqual((await state(code, me)).phase, 'arrange');
});

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
function body(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  const next = APP.indexOf('\nfunction ', start + 1);
  return APP.slice(start - (APP.slice(start - 6, start) === 'async ' ? 6 : 0), next);
}

test('client: Confirm posts the groups captured before Discard & close', async () => {
  const seven = UPON_KEPT.map(c);
  const throwCard = c('4-Bastos-0');
  const groups = [
    ['5-Copas-1', '5-Espadas-0', '1-Oros-1'],
    ['12-Oros-1', '12-Bastos-1', '12-Copas-0', '1-Oros-0'],
  ];
  const posted = [];
  const ctx = {
    state: {
      view: { phase: 'discard', gameMode: 'minus10', yourHand: [...seven, throwCard] },
      closeMode: { arrange: true, groups, sel: new Set(), pendingDiscard: '4-Bastos-0' },
    },
    t: (k) => k, render() {}, window: {},
    async doDiscard() {
      ctx.state.pendingCloseMelds = [];
      ctx.state.view = { phase: 'arrange', gameMode: 'minus10', yourHand: seven };
      ctx.state.closeMode = { arrange: true, groups: [], sel: new Set() };
    },
    async apiPost(p, payload) { posted.push({ p, payload }); ctx.state.view = { phase: 'layoff', yourHand: seven }; },
  };
  vm.createContext(ctx);
  vm.runInContext(['looseCards', 'arrangeComplete', 'closeCardValue', 'confirmArrange', 'confirmArrangeInner'].map(body).join('\n'), ctx);
  await ctx.confirmArrange();
  assert.strictEqual(posted.length, 1);
  assert.strictEqual(posted[0].p, '/api/close-confirm');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(posted[0].payload.melds)), groups);
});

test('client: arrange rebuild keeps laid groups when the closing throw leaves the hand', () => {
  assert.match(APP, /survivingGroups\(state\.closeMode && state\.closeMode\.arrange \? state\.closeMode\.groups : \[\]\)/);
  assert.match(APP, /await apiPost\('\/api\/close-confirm', \{ melds \}\)/);
});

test('client: Minus 10 still offers Confirm with nothing laid so a miss can false-close', () => {
  const ctx = {
    state: { view: { gameMode: 'minus10' }, closeCommitting: false },
  };
  vm.createContext(ctx);
  vm.runInContext(['looseCards', 'arrangeComplete', 'closeCardValue'].map(body).join('\n'), ctx);
  const cm = { groups: [], sel: new Set(), pendingDiscard: '4-Bastos-0' };
  assert.strictEqual(ctx.arrangeComplete(cm, UPON_KEPT.map(c)), true);
});
