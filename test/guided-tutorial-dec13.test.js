'use strict';

// Guided tutorial (Dec 13, 2026, Dannel): "a tutorial hand ... that shows how
// to win the game and then put those cards together as they come ... how to
// do a minus ten and then ... two melds and then one card lower than five ...
// and then after that it just closes and it goes to the lobby."
// Three scripted lessons judged by the real engine: Chinchon, -10, and two
// melds of 3 plus one leftover worth 5 or less (house rule R19,
// MAX_LEFTOVER_TO_CLOSE). Solo and private: no room, no lobby, no XP or coins.

const fs = require('fs');
const path = require('path');
const http = require('http');
const test = require('node:test');
const assert = require('node:assert');

const g = require('../src/guided-tutorial');
const { validateDeclaredClose, MAX_LEFTOVER_TO_CLOSE, allMelds, isChinchon, canClose } = require('../src/scoring');
const { cardValue } = require('../src/cards');
const { GUIDED_TEXT } = require('../public/guided-tutorial-text');

const key = g.keyOf;
const allCards = (st) => [...st.hand, ...st.botHand, ...st.discard, ...st.stock];

function assert80(st) {
  const cards = allCards(st);
  assert.strictEqual(cards.length, 80, '80 cards in play');
  assert.strictEqual(new Set(cards.map((c) => c.id)).size, 80, 'every card once');
}

// Play a lesson the way the coach says, checking the 80 cards on every move.
function playByCoach(st, onStep) {
  for (let guard = 0; guard < 40; guard++) {
    const v = g.view(st);
    const c = v.coach;
    if (onStep) onStep(v);
    let r;
    if (v.phase === 'intro') r = g.act(st, { type: 'begin' });
    else if (v.phase === 'draw') r = g.act(st, { type: 'draw', from: c.target });
    else if (v.phase === 'discard') r = g.act(st, { type: 'discard', cardId: c.target.cards[0] });
    else if (v.phase === 'canClose') r = g.act(st, { type: 'closeStart' });
    else if (v.phase === 'arrange') r = /arrange/.test(c.key) ? g.act(st, { type: 'meld', ids: c.target.cards }) : g.act(st, { type: 'close', discardId: c.target.cards[0] });
    else return v;
    assert.ok(r.ok, 'coach step accepted at ' + c.key + ': ' + JSON.stringify(r.hint));
    if (v.phase !== 'won') assert80(st);
  }
  throw new Error('lesson did not finish');
}

test('three lessons, in order: Chinchon, -10, then two melds and one low card', () => {
  assert.deepStrictEqual(g.LESSONS.map((l) => l.goal), ['chinchon', 'clean', 'leftover']);
});

test('scripted deals: exact hands, 80 real cards, a fixed order, and no head start', () => {
  g.LESSONS.forEach((spec, i) => {
    const a = g.createLesson(i);
    const b = g.createLesson(i);
    assert80(a);
    assert.deepStrictEqual(a.hand.map(key), spec.hand, 'hand as scripted');
    assert.strictEqual(key(a.discard[0]), spec.discardTop);
    assert.deepStrictEqual(a.stock.slice(0, spec.stock.length).map(key), spec.stock, 'stock top as scripted');
    assert.deepStrictEqual(allCards(a).map((c) => c.id), allCards(b).map((c) => c.id), 'deterministic: same deal every time');
    assert.ok(!isChinchon(a.hand) && !canClose(a.hand).ok, 'the starting hand cannot already close');
    assert.strictEqual(allMelds(a.botHand).length, 0, 'Grisel holds no meld, so she can never close');
    assert.ok(!a.hand.concat(a.botHand).some((c) => c.rank === 1 && c.suit === 'Oros'), 'no wild in play');
  });
});

test('each lesson is reachable and its close is judged by the real engine', () => {
  const expected = { chinchon: { score: 0 }, clean: { score: -10 }, leftover: { score: 2 } };
  const st = g.createLesson(0);
  for (let i = 0; i < g.LESSONS.length; i++) {
    assert.strictEqual(st.lesson, i);
    const v = playByCoach(st);
    assert.strictEqual(v.phase, 'won');
    assert.strictEqual(v.result.kind, g.LESSONS[i].goal);
    assert.strictEqual(v.result.score, expected[v.result.kind].score);
    // Re-judge independently with the engine the real game uses.
    const byId = new Map(st.hand.map((c) => [c.id, c]));
    const verdict = validateDeclaredClose(st.hand, v.result.melds.map((m) => m.map((id) => byId.get(id))));
    assert.ok(verdict.ok);
    assert.strictEqual(verdict.kind, g.LESSONS[i].goal);
    assert.strictEqual(verdict.score, v.result.score);
    assert80(st);
    const r = g.act(st, { type: 'next' });
    assert.ok(r.ok);
  }
  assert.strictEqual(st.phase, 'finished', 'after lesson 3 the tutorial is finished');
  assert.strictEqual(g.coach(st).target, 'lobby', 'and it points back to the lobby');
});

test('lesson 1 builds the run as the cards come: each new Copas slides in next to the run', () => {
  const st = g.createLesson(0);
  const runs = [];
  playByCoach(st, (v) => {
    if (v.phase === 'discard' || v.phase === 'canClose') runs.push(v.hand.filter((c) => c.suit === 'Copas').map((c) => c.rank));
  });
  assert.deepStrictEqual(runs, [[3, 4, 5, 6, 7], [3, 4, 5, 6, 7, 10], [2, 3, 4, 5, 6, 7, 10]]);
});

test('lesson 3 uses the house threshold: a leftover worth 5 or less', () => {
  assert.strictEqual(MAX_LEFTOVER_TO_CLOSE, 5, 'house rule R19: leftover worth 5 or less');
  const spec = g.LESSONS[2];
  const leftover = spec.leftover.split('-');
  assert.ok(cardValue({ rank: Number(leftover[0]), suit: leftover[1] }) <= MAX_LEFTOVER_TO_CLOSE);
  assert.match(GUIDED_TEXT.en['L3.intro'], /worth 5 points or less/);
  assert.match(GUIDED_TEXT.es['L3.intro'], /5 puntos o menos/);
  assert.match(GUIDED_TEXT.en.leftoverTooHigh, /\{max\} or less/);
});

function toClose(lesson) {
  const st = g.createLesson(lesson);
  g.act(st, { type: 'begin' });
  for (;;) {
    const v = g.view(st);
    if (v.phase === 'canClose') break;
    if (v.phase === 'draw') g.act(st, { type: 'draw', from: v.coach.target });
    else g.act(st, { type: 'discard', cardId: v.coach.target.cards[0] });
  }
  g.act(st, { type: 'closeStart' });
  return st;
}
const idOf = (st, k) => st.hand.find((c) => key(c) === k).id;

test('wrong moves are gently corrected and change nothing', () => {
  const st = g.createLesson(0);
  g.act(st, { type: 'begin' });
  const before = JSON.stringify(st);
  assert.deepStrictEqual(g.act(st, { type: 'draw', from: 'stock' }).hint.key, 'useDiscard');
  assert.strictEqual(g.act(st, { type: 'discard', cardId: st.hand[0].id }).hint.key, 'drawFirst');
  assert.strictEqual(JSON.stringify({ ...st, lastBotMove: null }), JSON.stringify({ ...JSON.parse(before), lastBotMove: null }), 'state unchanged');
  g.act(st, { type: 'draw', from: 'discard' });
  const r = g.act(st, { type: 'discard', cardId: idOf(st, '5-Copas') });
  assert.strictEqual(r.hint.key, 'keepIt');
  assert.strictEqual(r.hint.vars.card, '5-Copas');
  assert.strictEqual(r.hint.vars.suggest, '12-Espadas', 'suggests the highest card that does not fit');
  assert.strictEqual(st.hand.length, 8, 'nothing thrown');
});

test('lesson 1: a legal 4 + 3 close is real but not the lesson, so it asks for one 7-card meld', () => {
  const st = toClose(0);
  assert.strictEqual(g.act(st, { type: 'meld', ids: ['2-Copas', '3-Copas', '4-Copas', '5-Copas'].map((k) => idOf(st, k)) }).ok, true);
  assert.strictEqual(g.act(st, { type: 'meld', ids: ['6-Copas', '7-Copas', '10-Copas'].map((k) => idOf(st, k)) }).ok, true);
  const r = g.act(st, { type: 'close', discardId: idOf(st, '7-Espadas') });
  assert.strictEqual(r.hint.key, 'wrongKind_chinchon');
  assert.strictEqual(r.hint.vars.kind, 'clean');
  assert.strictEqual(st.phase, 'arrange');
  assert.deepStrictEqual(st.groups, [], 'melds picked up to try again');
});

test('a group that is not a meld is refused by the engine', () => {
  const st = toClose(1);
  const r = g.act(st, { type: 'meld', ids: ['4-Bastos', '10-Espadas', '2-Espadas'].map((k) => idOf(st, k)) });
  assert.strictEqual(r.hint.key, 'notMeld');
  assert.strictEqual(g.act(st, { type: 'meld', ids: [idOf(st, '4-Bastos')] }).hint.key, 'needThree');
});

test('lesson 2: leaving the 4 out is a legal leftover close, but the lesson wants all 7 for -10', () => {
  const st = toClose(1);
  g.act(st, { type: 'meld', ids: ['5-Bastos', '6-Bastos', '7-Bastos'].map((k) => idOf(st, k)) });
  g.act(st, { type: 'meld', ids: ['10-Espadas', '10-Bastos', '10-Copas'].map((k) => idOf(st, k)) });
  const r = g.act(st, { type: 'close', discardId: idOf(st, '2-Espadas') });
  assert.strictEqual(r.hint.key, 'wrongKind_clean');
  assert.strictEqual(r.hint.vars.score, 4);
});

test('lesson 3: keeping the 11 (worth 10) cannot close; keeping the 2 can, and scores 2', () => {
  const st = toClose(2);
  g.act(st, { type: 'meld', ids: ['7-Copas', '7-Espadas', '7-Bastos'].map((k) => idOf(st, k)) });
  g.act(st, { type: 'meld', ids: ['3-Espadas', '4-Espadas', '5-Espadas'].map((k) => idOf(st, k)) });
  const bad = g.act(st, { type: 'close', discardId: idOf(st, '2-Copas') });
  assert.strictEqual(bad.hint.key, 'leftoverTooHigh');
  assert.deepStrictEqual(bad.hint.vars, { card: '11-Copas', value: 10, max: 5 });
  assert.strictEqual(g.act(st, { type: 'close', discardId: idOf(st, '7-Copas') }).hint.key, 'throwInMeld');
  const ok = g.act(st, { type: 'close', discardId: idOf(st, '11-Copas') });
  assert.ok(ok.ok);
  assert.deepStrictEqual([ok.result.kind, ok.result.score], ['leftover', 2]);
});

test('Grisel plays harmless scripted moves: she draws the stock top and throws it', () => {
  const st = g.createLesson(0);
  g.act(st, { type: 'begin' });
  g.act(st, { type: 'draw', from: 'discard' });
  const botBefore = st.botHand.map((c) => c.id);
  const r = g.act(st, { type: 'discard', cardId: idOf(st, '12-Espadas') });
  assert.strictEqual(key(r.botMove.discarded), '12-Oros');
  assert.deepStrictEqual(st.botHand.map((c) => c.id), botBefore, 'her hand never changes');
});

test('the view never shows Grisel\'s cards or the stock order', () => {
  const v = g.view(g.createLesson(0));
  const s = JSON.stringify(v);
  assert.ok(!('botHand' in v) && !('stock' in v));
  assert.strictEqual(v.bot.cardCount, 7);
  for (const c of g.createLesson(0).botHand) assert.ok(!s.includes(c.id), 'bot card hidden: ' + c.id);
});

test('every coach and hint line exists in English and Spanish; Spanish has no accents', () => {
  for (const k of g.textKeys()) {
    assert.ok(GUIDED_TEXT.en[k], 'EN text for ' + k);
    assert.ok(GUIDED_TEXT.es[k], 'ES text for ' + k);
  }
  assert.deepStrictEqual(Object.keys(GUIDED_TEXT.es).sort(), Object.keys(GUIDED_TEXT.en).sort(), 'same keys');
  const accentedEs = new Set(['you', 'L1.title', 'L1.intro']);
  for (const [k, s] of Object.entries(GUIDED_TEXT.es)) {
    if (!accentedEs.has(k)) assert.doesNotMatch(s, /[áéíóúüÁÉÍÓÚÜ¿¡]/, 'no accents in ES ' + k);
    const ph = (x) => (x.match(/\{\w+\}/g) || []).sort().join();
    assert.strictEqual(ph(s), ph(GUIDED_TEXT.en[k]), 'same placeholders in ' + k);
  }
});

test('the tutorial engine never touches accounts, XP or coins', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/guided-tutorial.js'), 'utf8');
  assert.doesNotMatch(src, /require\(['"]\.\/(xp|accounts|coins|lobby-room|lobby-table)/);
});

test('the screen returns to the lobby when finished or skipped', () => {
  const js = fs.readFileSync(path.join(__dirname, '../public/guided-tutorial.js'), 'utf8');
  const exitFn = js.slice(js.indexOf('function exit()'), js.indexOf('async function act('));
  assert.match(exitFn, /goToLobby\(\)/, 'exit goes to the lobby');
  assert.match(js, /phase === 'finished'[\s\S]{0,120}setTimeout\(exit,/, 'finishing returns to the lobby by itself');
  assert.match(js, /leave\.onclick = exit/, 'Skip tutorial exits at any time');
  assert.match(js, /b\.onclick = exit/, 'Back to lobby button on the last screen');
});

// ---- server: /api/guided/* ----
const { createServer, rooms, _internals } = require('../server');
let server; let port;
function post(p, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body || {});
    const req = http.request({ method: 'POST', hostname: '127.0.0.1', port, path: p, headers: { 'Content-Type': 'application/json' } }, (res) => {
      let buf = ''; res.on('data', (c) => (buf += c)); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(buf || '{}'), raw: buf }));
    });
    req.on('error', reject); req.write(data); req.end();
  });
}
test.before(async () => { server = createServer(); await new Promise((r) => server.listen(0, r)); port = server.address().port; });
test.after(() => server && server.close());

test('HTTP: the whole tutorial plays through solo: no room, no lobby entry, no XP or coins', async () => {
  const roomsBefore = rooms.size;
  const lobbyBefore = _internals.lobbyRef.members.size;
  const accountsBefore = JSON.stringify(_internals.accounts._data());
  const n = await post('/api/guided/new', { lesson: 0 });
  assert.strictEqual(n.status, 200);
  const id = n.json.id;
  let v = n.json.view;
  const kinds = [];
  for (let guard = 0; guard < 60 && v.phase !== 'finished'; guard++) {
    const c = v.coach;
    let action;
    if (v.phase === 'intro') action = { type: 'begin' };
    else if (v.phase === 'draw') action = { type: 'draw', from: c.target };
    else if (v.phase === 'discard') action = { type: 'discard', cardId: c.target.cards[0] };
    else if (v.phase === 'canClose') action = { type: 'closeStart' };
    else if (v.phase === 'arrange') action = /arrange/.test(c.key) ? { type: 'meld', ids: c.target.cards } : { type: 'close', discardId: c.target.cards[0] };
    else if (v.phase === 'won') { kinds.push(v.result.kind); action = { type: 'next' }; }
    const r = await post('/api/guided/act', { id, action });
    assert.strictEqual(r.status, 200);
    assert.ok(r.json.ok, JSON.stringify(r.json.hint));
    assert.doesNotMatch(r.raw, /"(xp|xpGained|coins|awards)"/i, 'no XP or coins in a tutorial answer');
    v = r.json.view;
  }
  assert.deepStrictEqual(kinds, ['chinchon', 'clean', 'leftover']);
  assert.strictEqual(v.phase, 'finished');
  assert.strictEqual(rooms.size, roomsBefore, 'no room was made');
  assert.strictEqual(_internals.lobbyRef.members.size, lobbyBefore, 'nobody joined the lobby');
  assert.strictEqual(JSON.stringify(_internals.accounts._data()), accountsBefore, 'accounts untouched');
  assert.ok(!_internals.guidedSessions.has(id), 'a finished tutorial is forgotten');
  const gone = await post('/api/guided/act', { id, action: { type: 'begin' } });
  assert.strictEqual(gone.status, 404);
  assert.strictEqual(gone.json.gone, true);
});

test('HTTP: a wrong tap answers a hint, and old sessions are swept', async () => {
  const n = await post('/api/guided/new', { lesson: 2 });
  assert.strictEqual(n.json.view.lesson, 2);
  const r = await post('/api/guided/act', { id: n.json.id, action: { type: 'draw', from: 'stock' } });
  assert.deepStrictEqual([r.json.ok, r.json.hint.key], [false, 'notNow']);
  _internals.guidedSessions.get(n.json.id).at -= _internals.GUIDED_TTL_MS + 1;
  _internals.guidedSweep();
  assert.ok(!_internals.guidedSessions.has(n.json.id));
});
