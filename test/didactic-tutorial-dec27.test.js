'use strict';

// Dec 27, 2026: 5-lesson didactic tutorial, HUD fixes, guest Sign up links
// (lobby + shop top), and guest Multiplayer Create room grey-out.

const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert');

const g = require('../src/guided-tutorial');
const { validateDeclaredClose } = require('../src/scoring');
const GUIDED_TEXT = require('../public/guided-tutorial-text');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const gtJs = fs.readFileSync(path.join(root, 'public/guided-tutorial.js'), 'utf8');
const gtCss = fs.readFileSync(path.join(root, 'public/guided-tutorial.css'), 'utf8');
const appJs = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');

const allCards = (st) => [...st.hand, ...st.botHand, ...st.discard, ...st.stock];
function assert80(st) {
  const cards = allCards(st);
  assert.strictEqual(cards.length, 80, '80 cards in play');
  assert.strictEqual(new Set(cards.map((c) => c.id)).size, 80, 'every card once');
}

test('5 lessons in didactic order: basics quiz, turn choice, normal close, -10 clean, Chinchon + wild', () => {
  assert.deepStrictEqual(
    g.LESSONS.map((l) => l.goal),
    ['quiz', 'turnChoice', 'leftover', 'clean', 'chinchon']
  );
});

test('Lesson 1: interactive 6-7-10 check nudges on wrong card and passes on 10-Copas', () => {
  const st = g.createLesson(0);
  assert80(st);
  assert.strictEqual(g.act(st, { type: 'begin' }).ok, true);
  assert.strictEqual(st.phase, 'quiz');

  const wrong = st.hand.find((c) => g.keyOf(c) === '12-Espadas');
  const rWrong = g.act(st, { type: 'quizPick', cardId: wrong.id });
  assert.strictEqual(rWrong.ok, false);
  assert.strictEqual(rWrong.hint.key, 'quizWrongNo89');

  const right = st.hand.find((c) => g.keyOf(c) === '10-Copas');
  const rRight = g.act(st, { type: 'quizPick', cardId: right.id });
  assert.strictEqual(rRight.ok, true);
  assert.strictEqual(st.phase, 'won');
  assert80(st);
});

test('Lesson 2: Turn 1 guided, Turn 2 unguided real choice with gentle nudges and no glow', () => {
  const st = g.createLesson(1);
  assert.strictEqual(g.act(st, { type: 'begin' }).ok, true);

  // Turn 1: guided draw from discard (6-Oros), discard 12-Espadas
  assert.strictEqual(g.view(st).coach.unguided, false);
  assert.strictEqual(g.act(st, { type: 'draw', from: 'discard' }).ok, true);
  const c12 = st.hand.find((c) => g.keyOf(c) === '12-Espadas');
  assert.strictEqual(g.act(st, { type: 'discard', cardId: c12.id }).ok, true);

  // Turn 2: unguided real choice — NO glowing target!
  const v2 = g.view(st);
  assert.strictEqual(v2.coach.unguided, true);
  assert.strictEqual(v2.coach.target, null);

  // Wrong draw from useless 12-Copas discard gives gentle nudge
  const badDraw = g.act(st, { type: 'draw', from: 'discard' });
  assert.strictEqual(badDraw.ok, false);
  assert.strictEqual(badDraw.hint.key, 'nudgeUselessDiscard');

  // Good draw from stock (11-Bastos)
  assert.strictEqual(g.act(st, { type: 'draw', from: 'stock' }).ok, true);
  const v2d = g.view(st);
  assert.strictEqual(v2d.coach.unguided, true);
  assert.strictEqual(v2d.coach.target, null);
  assert.strictEqual(v2d.holdingEight, true);
  assert.strictEqual(v2d.deadwoodAfterDiscard, 2, 'holding 8 cards shows leftover after discard = 2, not 12');

  // Trying to throw the 2-Bastos gives gentle nudge
  const c2 = st.hand.find((c) => g.keyOf(c) === '2-Bastos');
  const badDisc = g.act(st, { type: 'discard', cardId: c2.id });
  assert.strictEqual(badDisc.ok, false);
  assert.strictEqual(badDisc.hint.key, 'nudgeThrowHigh');

  // Throwing 11-Bastos completes Lesson 2
  const c11 = st.hand.find((c) => g.keyOf(c) === '11-Bastos');
  assert.strictEqual(g.act(st, { type: 'discard', cardId: c11.id }).ok, true);
  assert.strictEqual(st.phase, 'won');
  assert80(st);
});

test('Lessons 3, 4, 5: deadwoodAfterDiscard accurate while holding 8 cards, real engine validates closes + wild Chinchon', () => {
  // Lesson 3: Normal close (+2) + layoffDemo
  const s3 = g.createLesson(2);
  assert.ok(g.act(s3, { type: 'begin' }).ok);
  assert.ok(g.act(s3, { type: 'draw', from: 'discard' }).ok);
  assert.ok(g.act(s3, { type: 'discard', cardId: s3.hand.find((c) => g.keyOf(c) === '12-Bastos').id }).ok);
  assert.ok(g.act(s3, { type: 'draw', from: 'stock' }).ok);
  const v3 = g.view(s3);
  assert.strictEqual(v3.phase, 'canClose');
  assert.strictEqual(v3.holdingEight, true);
  assert.strictEqual(v3.deadwoodAfterDiscard, 2, 'Leftover after discard is 2 pts (not 12!)');
  assert.ok(v3.layoffDemo && v3.layoffDemo.youPts === 2 && v3.layoffDemo.botPts === 14 && v3.layoffDemo.outAt === 101);
  assert.ok(g.act(s3, { type: 'closeStart' }).ok);
  // Arrange has optional hintCards, not forced auto-glow target
  const va3 = g.view(s3);
  assert.strictEqual(va3.coach.target, null);
  assert.strictEqual(va3.coach.hintCards.length, 3);
  assert.ok(g.act(s3, { type: 'meld', ids: va3.coach.hintCards }).ok);
  assert.ok(g.act(s3, { type: 'meld', ids: g.view(s3).coach.hintCards }).ok);
  assert.ok(g.act(s3, { type: 'close', discardId: s3.hand.find((c) => g.keyOf(c) === '11-Copas').id }).ok);
  assert.strictEqual(s3.phase, 'won');
  assert.strictEqual(s3.result.kind, 'leftover');
  assert.strictEqual(s3.result.score, 2);
  assert80(s3);

  // Lesson 4: Clean close (-10)
  const s4 = g.createLesson(3);
  assert.ok(g.act(s4, { type: 'begin' }).ok);
  assert.ok(g.act(s4, { type: 'draw', from: 'discard' }).ok);
  assert.strictEqual(g.view(s4).deadwoodAfterDiscard, 0);
  assert.ok(g.act(s4, { type: 'closeStart' }).ok);
  assert.ok(g.act(s4, { type: 'meld', ids: g.view(s4).coach.hintCards }).ok);
  assert.ok(g.act(s4, { type: 'meld', ids: g.view(s4).coach.hintCards }).ok);
  assert.ok(g.act(s4, { type: 'close', discardId: s4.hand.find((c) => g.keyOf(c) === '12-Oros').id }).ok);
  assert.strictEqual(s4.phase, 'won');
  assert.strictEqual(s4.result.kind, 'clean');
  assert.strictEqual(s4.result.score, -10);
  assert80(s4);

  // Lesson 5: Chinchon with 1 de Oros wild card
  const s5 = g.createLesson(4);
  assert.ok(g.act(s5, { type: 'begin' }).ok);
  assert.ok(g.act(s5, { type: 'draw', from: 'stock' }).ok);
  assert.ok(s5.hand.some((c) => c.rank === 1 && c.suit === 'Oros'), 'drew 1 de Oros wild');
  assert.strictEqual(g.view(s5).deadwoodAfterDiscard, 0);
  assert.ok(g.act(s5, { type: 'closeStart' }).ok);
  assert.ok(g.act(s5, { type: 'meld', ids: g.view(s5).coach.hintCards }).ok);
  assert.ok(g.act(s5, { type: 'close', discardId: s5.hand.find((c) => g.keyOf(c) === '12-Espadas').id }).ok);
  assert.strictEqual(s5.phase, 'won');
  assert.strictEqual(s5.result.kind, 'chinchon');
  const byId = new Map(s5.hand.map((c) => [c.id, c]));
  const verdict = validateDeclaredClose(s5.hand, s5.result.melds.map((m) => m.map((id) => byId.get(id))));
  assert.ok(verdict.ok && verdict.kind === 'chinchon');
  assert.ok(g.act(s5, { type: 'next' }).ok);
  assert.strictEqual(s5.phase, 'finished');
  assert80(s5);
});

test('Core UI fixes: no duplicate gt-reason line, immediate loading state, tinted Table melds tray, no auto-redirect on end screen', () => {
  assert.ok(!gtJs.includes('gt-reason'), 'duplicate second line removed');
  assert.ok(!gtJs.includes('exitTimer'), 'forced auto-redirect removed');
  assert.ok(!html.includes('gt-done-soon'), 'backSoon text removed');
  assert.ok(html.includes('id="gt-loading"'), 'immediate loading state present');
  assert.ok(html.includes('id="gt-melds-title"'), 'Table melds tray label present');
  assert.ok(html.includes('id="gt-done-practice"'), 'Play a practice round vs. Bot button present');
  assert.ok(html.includes('id="gt-done-replay"'), 'Replay a lesson link present');
  assert.ok(gtCss.includes('.gt-melds-wrap'), 'tinted Table melds tray styled');
});

test('Every tutorial text key exists in EN and ES, and Spanish tutorial text has zero accents', () => {
  for (const k of g.textKeys()) {
    assert.ok(GUIDED_TEXT.en[k], 'EN has ' + k);
    assert.ok(GUIDED_TEXT.es[k], 'ES has ' + k);
  }
  const badAccent = /[áéíóúüÁÉÍÓÚÜ¿¡]/;
  for (const [k, val] of Object.entries(GUIDED_TEXT.es)) {
    assert.ok(!badAccent.test(val), 'ES key ' + k + ' must have no accents: ' + val);
  }
});

test('Guest Sign up hyperlinks in lobby box, shop top page, and Multiplayer Create room grey-out', () => {
  assert.ok(html.includes('id="lobby-guest-signup"'), 'lobby guest Sign up link exists');
  assert.ok(html.includes('id="shop-guest-signup"'), 'shop top guest Sign up link exists');
  assert.ok(html.includes('id="create-guest-banner"'), 'Multiplayer Create room guest banner exists');
  assert.ok(appJs.includes('Sign up to host Live multiplayer tables'), 'EN guest Multiplayer message present');
  assert.ok(appJs.includes('applyCreateGuestState'), 'Create room grey-out logic present');
  assert.ok(appJs.includes('openGuestSignUp'), 'Guest Sign up click handler wired');
});

test('Guest solo hides XP to win badge', () => {
  assert.ok(appJs.includes('function isGuestSoloTable'));
  assert.ok(appJs.includes('isGuestSoloTable(v)'));
});
