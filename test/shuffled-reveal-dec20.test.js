'use strict';

// Dec 20, 2026: Shuffled Play waiting room locks in deck, back, bots,
// live players, outing point, then winning XP, one slot at a time.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createReveal, ORDER, STEP_MS } = require('../public/shuffled-reveal');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

const FINALS = {
  deck: 'hispania',
  mode: 'minus10',
  back: 'rosa',
  bots: 3,
  difficulty: 'hard',
  humans: 2,
  out: 87,
  xp: 1250,
};

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('reveal order is deck, back, bots, live players, outing point, then winning XP', async () => {
  assert.deepStrictEqual([...ORDER], ['deck', 'back', 'bots', 'live', 'out', 'xp']);
  assert.ok(STEP_MS >= 800 && STEP_MS <= 1100);
  const seen = [];
  const reveal = createReveal({
    stepMs: 30,
    tickMs: 8,
    lockMs: 8,
    onUpdate(snap) {
      if (snap.lockedOrder.length && seen[seen.length - 1] !== snap.lockedOrder[snap.lockedOrder.length - 1]) {
        seen.push(snap.lockedOrder[snap.lockedOrder.length - 1]);
      }
    },
  });
  reveal.start(FINALS);
  await wait(30 * 6 + 8 * 6 + 80);
  const snap = reveal.snapshot();
  assert.deepStrictEqual(seen, ['deck', 'back', 'bots', 'live', 'out', 'xp']);
  assert.deepStrictEqual(snap.lockedOrder, ['deck', 'back', 'bots', 'live', 'out', 'xp']);
  assert.strictEqual(snap.display.deck, 'hispania');
  assert.strictEqual(snap.display.mode, 'minus10');
  assert.strictEqual(snap.display.back, 'rosa');
  assert.strictEqual(snap.display.bots, 3);
  assert.strictEqual(snap.display.difficulty, 'hard');
  assert.strictEqual(snap.display.humans, 2);
  assert.strictEqual(snap.display.out, 87);
  assert.strictEqual(snap.display.xp, 1250);
  assert.strictEqual(snap.done, true);
  reveal.stop();
});

test('live joiners update the live-player slot while the reveal is still running', async () => {
  const reveal = createReveal({ stepMs: 40, tickMs: 8, lockMs: 8 });
  reveal.start({ ...FINALS, humans: 1 });
  await wait(40 * 4 + 8 * 4 + 20);
  assert.ok(reveal.snapshot().settled.live, 'live slot locked');
  reveal.updateLive(3);
  assert.strictEqual(reveal.snapshot().display.humans, 3);
  reveal.stop();
});

test('starting the match mid-reveal snaps every slot and clears timers', async () => {
  let updates = 0;
  const reveal = createReveal({
    stepMs: 80,
    tickMs: 10,
    lockMs: 10,
    onUpdate() { updates += 1; },
  });
  reveal.start(FINALS);
  await wait(25);
  const mid = reveal.snapshot();
  assert.ok(mid.lockedOrder.length < ORDER.length, 'reveal still in progress');
  const before = updates;
  reveal.snap();
  const snapped = reveal.snapshot();
  assert.deepStrictEqual(snapped.lockedOrder, ['deck', 'back', 'bots', 'live', 'out', 'xp']);
  assert.strictEqual(snapped.display.xp, 1250);
  assert.strictEqual(snapped.running, false);
  await wait(120);
  assert.strictEqual(updates, before + 1, 'no late timer updates after snap');
  reveal.stop();
});

test('prefers-reduced-motion settles every slot immediately', () => {
  const reveal = createReveal({ reducedMotion: true });
  const snap = reveal.start(FINALS);
  assert.deepStrictEqual(snap.lockedOrder, ['deck', 'back', 'bots', 'live', 'out', 'xp']);
  assert.strictEqual(snap.display.deck, 'hispania');
  assert.strictEqual(snap.display.xp, 1250);
  assert.strictEqual(snap.running, false);
  reveal.stop();
});

test('waiting room markup and client wire the sequential reveal', () => {
  const room = HTML.slice(HTML.indexOf('id="room-info"'), HTML.indexOf('<!-- GAME -->'));
  assert.match(room, /id="shuffled-reveal"/);
  assert.ok(room.indexOf('data-slot="deck"') < room.indexOf('data-slot="back"'));
  assert.ok(room.indexOf('data-slot="back"') < room.indexOf('data-slot="bots"'));
  assert.ok(room.indexOf('data-slot="bots"') < room.indexOf('data-slot="live"'));
  assert.ok(room.indexOf('data-slot="live"') < room.indexOf('data-slot="out"'));
  assert.ok(room.indexOf('data-slot="out"') < room.indexOf('data-slot="xp"'));
  assert.match(HTML, /\/shuffled-reveal\.js/);
  assert.match(APP, /function renderShuffledReveal/);
  assert.match(APP, /function snapShuffledReveal/);
  assert.match(APP, /reducedMotion\(\)/);
  assert.match(APP, /shuffleRevealDeck: 'Card deck'/);
  assert.match(APP, /shuffleRevealDeck: 'Baraja'/);
  assert.match(APP, /shuffleRevealOut: 'Puntos para salir'/);
  assert.match(APP, /shuffleRevealXp: 'XP al ganar'/);
  assert.match(CSS, /\.shuffled-reveal \.sr-row\.locked/);
  assert.match(CSS, /prefers-reduced-motion: reduce/);
  assert.match(APP, /enterGame\(\) \{\s*stopRedHotWaitShow\(true\);/);
  assert.match(APP, /lockTimesMs: cues/);
  assert.match(APP, /redHotWaitNowMs/);
});
