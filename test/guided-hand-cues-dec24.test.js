'use strict';

// Guided hand cues (Dec 24, 2026): meld / possible-play / deadwood roles,
// recommended draw-discard-close hints, API view fields, and mute-safe
// sound hooks that tolerate missing custom clips.

const fs = require('fs');
const path = require('path');
const http = require('http');
const test = require('node:test');
const assert = require('node:assert');

const hints = require('../src/guided-hints');
const g = require('../src/guided-tutorial');
const { cardValue } = require('../src/cards');
const GUIDED_TEXT = require('../public/guided-tutorial-text');
const GuidedSounds = require('../public/guided-sounds');

const card = (rank, suit, deckId = 0) => ({ rank, suit, deckId, id: rank + '-' + suit + '-' + deckId });
const key = g.keyOf;

test('classifyHand marks completed melds, near-melds, and deadwood with exact points', () => {
  const hand = [
    card(4, 'Bastos'), card(5, 'Bastos'), card(6, 'Bastos'),
    card(10, 'Espadas'), card(10, 'Bastos'),
    card(12, 'Oros'), card(2, 'Espadas'),
  ];
  const info = hints.classifyHand(hand);
  for (const c of hand.slice(0, 3)) {
    assert.strictEqual(info.roles[c.id].role, 'meld', key(c) + ' is in the Bastos run');
  }
  assert.strictEqual(info.roles[hand[3].id].role, 'possible');
  assert.strictEqual(info.roles[hand[4].id].role, 'possible');
  assert.strictEqual(info.roles[hand[5].id].role, 'deadwood');
  assert.strictEqual(info.roles[hand[5].id].points, 10);
  assert.strictEqual(info.roles[hand[6].id].role, 'deadwood');
  assert.strictEqual(info.roles[hand[6].id].points, 2);
  assert.strictEqual(info.deadwood, 10 + 10 + 10 + 2, 'two 10s plus 12 and 2 stay unmatched');
  assert.strictEqual(cardValue(hand[5]), 10);
});

test('near-melds include adjacent and one-gap same-suit pairs, not 12-2', () => {
  assert.strictEqual(hints.isNearRun(card(3, 'Espadas'), card(4, 'Espadas')), true);
  assert.strictEqual(hints.isNearRun(card(3, 'Espadas'), card(5, 'Espadas')), true);
  assert.strictEqual(hints.isNearRun(card(7, 'Copas'), card(10, 'Copas')), true, '7 and 10 are adjacent');
  assert.strictEqual(hints.isNearRun(card(12, 'Oros'), card(1, 'Copas')), false, 'different suits');
  assert.strictEqual(hints.isNearRun(card(12, 'Copas'), card(1, 'Copas')), true, '12-1 wrap');
  assert.strictEqual(hints.isNearRun(card(11, 'Copas'), card(1, 'Copas')), true, '11-12-1 one gap');
  assert.strictEqual(hints.isNearRun(card(12, 'Copas'), card(2, 'Copas')), false, '12-1-2 is not a run');
  assert.strictEqual(hints.isNearRun(card(3, 'Copas'), card(6, 'Copas')), false, 'two-gap is not a near-meld');

  const runHand = [card(3, 'Espadas'), card(4, 'Espadas'), card(12, 'Bastos'), card(11, 'Copas'), card(7, 'Oros'), card(7, 'Copas'), card(7, 'Bastos')];
  const info = hints.classifyHand(runHand);
  assert.strictEqual(info.roles[runHand[0].id].role, 'possible');
  assert.strictEqual(info.roles[runHand[1].id].role, 'possible');
  assert.strictEqual(info.roles[runHand[2].id].role, 'deadwood');
  assert.strictEqual(info.roles[runHand[2].id].points, 10);
  assert.strictEqual(info.roles[runHand[4].id].role, 'meld');
});

test('recommend draw takes the discard when it completes or extends a meld, else the stock', () => {
  const lesson2 = g.createLesson(1);
  const drawDiscard = hints.recommendDraw(lesson2.hand, lesson2.discard[0]);
  assert.strictEqual(drawDiscard.from, 'discard');
  assert.strictEqual(drawDiscard.reasonKey, 'hintDrawDiscard');

  const afterJunk = [
    card(4, 'Bastos'), card(5, 'Bastos'), card(6, 'Bastos'),
    card(10, 'Espadas'), card(10, 'Bastos'), card(10, 'Copas'),
    card(2, 'Espadas'),
  ];
  const stock = hints.recommendDraw(afterJunk, card(11, 'Oros'));
  assert.strictEqual(stock.from, 'stock');
  assert.strictEqual(stock.reasonKey, 'hintDrawStock');
});

test('recommend discard throws the highest deadwood card that is not in a meld or near-meld', () => {
  const hand = [
    card(3, 'Copas'), card(4, 'Copas'), card(5, 'Copas'), card(6, 'Copas'), card(7, 'Copas'),
    card(12, 'Espadas'), card(11, 'Bastos'), card(7, 'Espadas'),
  ];
  const rec = hints.recommendDiscard(hand);
  assert.strictEqual(rec.cardId, card(12, 'Espadas').id);
  assert.strictEqual(rec.reasonVars.points, 10);
  const info = hints.classifyHand(hand);
  assert.strictEqual(info.roles[rec.cardId].role, 'deadwood');
  assert.notStrictEqual(info.roles[card(5, 'Copas').id].role, 'deadwood');
});

test('close is recommended when the kept hand can close, including leftover and Chinchon', () => {
  const leftover = [
    card(7, 'Copas'), card(7, 'Espadas'), card(7, 'Bastos'),
    card(3, 'Espadas'), card(4, 'Espadas'), card(5, 'Espadas'),
    card(2, 'Copas'),
  ];
  assert.strictEqual(hints.closeReady(leftover), true);
  const close = hints.recommendClose(leftover);
  assert.strictEqual(close.kind, 'close');
  assert.strictEqual(close.reasonKey, 'hintCloseReady');

  const chinchon = [2, 3, 4, 5, 6, 7, 10].map((r) => card(r, 'Copas'));
  assert.strictEqual(hints.closeReady(chinchon), true);
  assert.strictEqual(hints.recommendClose(chinchon).reasonKey, 'hintCloseChinchon');

  const open = g.createLesson(0).hand;
  assert.strictEqual(hints.closeReady(open), false);
  assert.strictEqual(hints.recommendClose(open), null);
});

test('scripted lessons: engine recommend matches the coach on every guided draw, discard and close', () => {
  const quiz = g.createLesson(0);
  g.act(quiz, { type: 'begin' });
  const quizView = g.view(quiz);
  assert.strictEqual(quizView.phase, 'quiz');
  assert.strictEqual(quizView.coach.unguided, true);
  assert.strictEqual(quizView.recommend.kind, 'none');

  const lesson2 = g.createLesson(1);
  g.act(lesson2, { type: 'begin' });
  let v = g.view(lesson2);
  assert.strictEqual(v.phase, 'draw');
  assert.strictEqual(v.recommend.from, v.coach.target, 'lesson 2 guided draw');
  g.act(lesson2, { type: 'draw', from: v.coach.target });
  v = g.view(lesson2);
  assert.strictEqual(v.recommend.cardId, v.coach.target.cards[0], 'lesson 2 guided discard');
  g.act(lesson2, { type: 'discard', cardId: v.coach.target.cards[0] });
  v = g.view(lesson2);
  assert.strictEqual(v.coach.unguided, true);
  assert.strictEqual(v.recommend.kind, 'none', 'lesson 2 unguided turn has no forced recommend');

  for (const i of [2, 3, 4]) {
    const st = g.createLesson(i);
    g.act(st, { type: 'begin' });
    for (let guard = 0; guard < 8; guard++) {
      v = g.view(st);
      if (v.phase === 'draw') {
        assert.strictEqual(v.recommend.from, v.coach.target, 'lesson ' + i + ' draw');
        g.act(st, { type: 'draw', from: v.coach.target });
      } else if (v.phase === 'discard') {
        assert.strictEqual(v.recommend.cardId, v.coach.target.cards[0], 'lesson ' + i + ' discard');
        g.act(st, { type: 'discard', cardId: v.coach.target.cards[0] });
      } else if (v.phase === 'canClose') {
        assert.strictEqual(v.recommend.kind, 'close');
        assert.strictEqual(v.closeReady, true);
        break;
      } else break;
    }
  }
});

test('guided view exposes card roles, deadwood, closeReady and recommend without leaking the stock', () => {
  const st = g.createLesson(1);
  g.act(st, { type: 'begin' });
  const v = g.view(st);
  assert.ok(v.cardRoles);
  assert.strictEqual(Object.keys(v.cardRoles).length, v.hand.length);
  assert.strictEqual(typeof v.deadwood, 'number');
  assert.strictEqual(v.closeReady, false);
  assert.strictEqual(v.recommend.kind, 'draw');
  assert.strictEqual(v.recommend.from, 'discard');
  const roles = new Set(Object.values(v.cardRoles).map((r) => r.role));
  assert.ok(roles.has('meld') && roles.has('possible') && roles.has('deadwood'));
  const dumped = JSON.stringify(v);
  assert.ok(!('stock' in v) && !('botHand' in v));
  for (const c of st.botHand) assert.ok(!dumped.includes(c.id));
});

test('EN and ES guided cue strings exist and stay compact', () => {
  for (const k of ['leftoverSeven', 'leftoverAfterDiscard', 'leftoverAfterDiscardClose',
    'legendMeld', 'legendPossible', 'legendDeadwood']) {
    assert.ok(GUIDED_TEXT.en[k], 'EN ' + k);
    assert.ok(GUIDED_TEXT.es[k], 'ES ' + k);
  }
  assert.match(GUIDED_TEXT.en.leftoverSeven, /Leftover: \{n\} pts/);
  assert.match(GUIDED_TEXT.es.leftoverSeven, /Sobrante: \{n\} pts/);
  assert.match(GUIDED_TEXT.en.leftoverSeven, /\{max\}/);
  assert.match(GUIDED_TEXT.es.leftoverSeven, /\{max\}/);
  assert.match(GUIDED_TEXT.en.leftoverAfterDiscard, /\{max\}/);
  assert.match(GUIDED_TEXT.es.leftoverAfterDiscard, /\{max\}/);
});

test('client paints role highlights, wobble, deadwood counter, and reduced-motion fallback', () => {
  const js = fs.readFileSync(path.join(__dirname, '../public/guided-tutorial.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../public/guided-tutorial.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  assert.match(js, /gt-role-/);
  assert.match(js, /gt-wobble/);
  assert.match(js, /gt-deadwood/);
  assert.match(js, /playDraw/);
  assert.match(js, /playDiscard/);
  assert.match(js, /playClose/);
  assert.match(js, /playChinchon/);
  assert.match(css, /gt-wobble/);
  assert.match(css, /gt-role-meld/);
  assert.match(css, /gt-role-possible/);
  assert.match(css, /gt-role-deadwood/);
  assert.match(css, /gt-pts/);
  assert.match(html, /id="gt-deadwood"/);
  assert.match(html, /\/guided-sounds\.js/);
  const landing = html.slice(html.indexOf('id="lobby-enter"'), html.indexOf('id="lobby-main"'));
  assert.doesNotMatch(landing, /gt-deadwood|guided_hint/);
  assert.match(landing, /Play Now as a Guest/);
});

test('sound registry: missing files and muted state never throw', async () => {
  const misses = [];
  const mutedReg = GuidedSounds.createRegistry({
    isMuted: () => true,
    fetch: async (url) => { misses.push(url); return { ok: false }; },
    getCtx: () => { throw new Error('muted should not touch audio'); },
  });
  assert.strictEqual(await mutedReg.play('guided_hint'), false);
  assert.deepStrictEqual(misses, [], 'muted skips the network');

  const missingReg = GuidedSounds.createRegistry({
    isMuted: () => false,
    fetch: async () => { throw new Error('offline'); },
    getCtx: () => null,
  });
  assert.strictEqual(await missingReg.play('guided_meld'), false);
  assert.strictEqual(await missingReg.play('guided_close_ready'), false);
  assert.strictEqual(await missingReg.play('not_an_event'), false);

  const fallbackCalls = [];
  const fakeCtx = {
    currentTime: 0,
    state: 'running',
    destination: {},
    resume: async () => {},
    createOscillator() {
      fallbackCalls.push('osc');
      return {
        type: '',
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        start() {},
        stop() {},
      };
    },
    createGain() {
      return { gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
    },
  };
  const fallbackReg = GuidedSounds.createRegistry({
    isMuted: () => false,
    fetch: async () => ({ ok: false }),
    getCtx: () => fakeCtx,
  });
  assert.strictEqual(await fallbackReg.play('guided_win'), true);
  assert.ok(fallbackCalls.includes('osc'), 'missing file uses the Web Audio fallback');
  assert.deepStrictEqual(GuidedSounds.EVENTS, ['guided_hint', 'guided_meld', 'guided_close_ready', 'guided_win']);
  assert.deepStrictEqual(GuidedSounds.EXTS, ['.mp3', '.wav', '.ogg'], 'loader prefers mp3 first');
  const readme = fs.readFileSync(path.join(__dirname, '../public/sounds/guided/README.md'), 'utf8');
  assert.match(readme, /guided_hint/);
  assert.match(readme, /\.mp3/);
});

test('when the mp3 is present the loader never requests wav or ogg', async () => {
  const asked = [];
  const fakeBuf = new Uint8Array([1, 2, 3, 4]).buffer;
  const fakeCtx = {
    currentTime: 0,
    state: 'running',
    destination: {},
    resume: async () => {},
    decodeAudioData(buf, ok) { ok({ duration: 0.1 }); },
    createBufferSource() { return { connect() {}, start() {}, buffer: null }; },
    createGain() { return { gain: { value: 1 }, connect() {} }; },
  };
  const reg = GuidedSounds.createRegistry({
    isMuted: () => false,
    fetch: async (url) => {
      asked.push(url);
      if (String(url).endsWith('.mp3')) {
        return { ok: true, arrayBuffer: async () => fakeBuf };
      }
      return { ok: false };
    },
    getCtx: () => fakeCtx,
  });
  assert.strictEqual(await reg.play('guided_hint'), true);
  assert.deepStrictEqual(asked, ['/sounds/guided/guided_hint.mp3']);
});

const { createServer } = require('../server');
let server; let port;
function post(p, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body || {});
    const req = http.request({ method: 'POST', hostname: '127.0.0.1', port, path: p, headers: { 'Content-Type': 'application/json' } }, (res) => {
      let buf = ''; res.on('data', (c) => (buf += c)); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(buf || '{}') }));
    });
    req.on('error', reject); req.write(data); req.end();
  });
}
test.before(async () => { server = createServer(); await new Promise((r) => server.listen(0, r)); port = server.address().port; });
test.after(() => server && server.close());

test('HTTP: the four custom Guided hand MP3s exist and are served as audio/mpeg', async () => {
  const dir = path.join(__dirname, '../public/sounds/guided');
  for (const name of ['guided_hint', 'guided_meld', 'guided_close_ready', 'guided_win']) {
    const file = path.join(dir, name + '.mp3');
    assert.ok(fs.existsSync(file), file + ' exists');
    const disk = fs.readFileSync(file);
    assert.ok(disk.length > 1000, name + ' is a real clip');
    const res = await fetch('http://127.0.0.1:' + port + '/sounds/guided/' + name + '.mp3');
    assert.strictEqual(res.status, 200, name + ' HTTP 200');
    assert.strictEqual(res.headers.get('content-type'), 'audio/mpeg', name + ' MIME');
    const body = Buffer.from(await res.arrayBuffer());
    assert.strictEqual(body.length, disk.length, name + ' byte length');
    assert.ok(body.subarray(0, 3).toString('ascii') === 'ID3' || body[0] === 0xff, name + ' looks like MP3');
  }
});

test('HTTP: /api/guided/new and /act return card roles and the recommended move', async () => {
  const n = await post('/api/guided/new', { lesson: 1 });
  assert.strictEqual(n.status, 200);
  const id = n.json.id;
  let v = n.json.view;
  assert.ok(v.cardRoles);
  assert.strictEqual(v.recommend, null, 'intro has no play yet');
  const begun = await post('/api/guided/act', { id, action: { type: 'begin' } });
  v = begun.json.view;
  assert.strictEqual(v.phase, 'draw');
  assert.strictEqual(v.recommend.kind, 'draw');
  assert.strictEqual(v.recommend.from, 'discard');
  assert.ok(Object.values(v.cardRoles).some((r) => r.role === 'meld'));
  assert.ok(Object.values(v.cardRoles).some((r) => r.role === 'possible'));
  assert.ok(Object.values(v.cardRoles).some((r) => r.role === 'deadwood' && r.points === 10));
  const drew = await post('/api/guided/act', { id, action: { type: 'draw', from: 'discard' } });
  v = drew.json.view;
  assert.strictEqual(v.phase, 'discard');
  assert.strictEqual(v.recommend.kind, 'discard');
  const recCard = v.hand.find((c) => c.id === v.recommend.cardId);
  assert.ok(recCard);
  assert.strictEqual(v.cardRoles[recCard.id].role, 'deadwood');
});
