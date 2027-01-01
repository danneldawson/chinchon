'use strict';

// Jan 1, 2027: after a discard, the next player's draw has to be readable —
// discard vs stock, gold lift, face-down stock flight, reduced motion.
// Dannel shipped this without caption text.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');

function loadWatchDraw() {
  const start = APP.indexOf('window.__watchDrawFrom');
  const end = APP.indexOf('const DRAW_HIGHLIGHT_MS');
  assert.ok(start >= 0 && end > start, 'draw-watch helpers are in app.js');
  const window = {};
  new Function('window', APP.slice(start, end))(window);
  return window;
}

const W = loadWatchDraw();
const sieteOros = { id: '7-Oros-0', rank: 7, suit: 'Oros' };

test('draw source is discard only when the step says discard', () => {
  assert.strictEqual(W.__watchDrawFrom({ type: 'draw', from: 'discard', card: sieteOros }), 'discard');
  assert.strictEqual(W.__watchDrawFrom({ type: 'draw', from: 'stock', card: null }), 'stock');
  assert.strictEqual(W.__watchDrawFrom({ type: 'draw', from: 'stock', card: sieteOros }), 'stock');
  assert.strictEqual(W.__watchDrawFrom({ type: 'discard', from: 'discard' }), null);
  assert.strictEqual(W.__watchDrawFaceDown({ type: 'draw', from: 'stock', card: sieteOros }), true, 'stock stays face down even if a card leaked');
  assert.strictEqual(W.__watchDrawFaceDown({ type: 'draw', from: 'discard', card: sieteOros }), false);
});

test('no caption or legend text is rendered for a watched draw', () => {
  assert.ok(!HTML.includes('id="draw-caption"'), 'caption element is gone');
  assert.ok(!HTML.includes('draw-caption'), 'no caption class in the table markup');
  assert.ok(!CSS.includes('draw-caption'), 'caption styles are gone');
  assert.ok(!APP.includes('draw-caption'), 'client never looks up a caption node');
  assert.ok(!APP.includes('__watchDrawCaption'), 'caption builder is gone');
  assert.ok(!APP.includes('took your'), 'no took-your legend');
  assert.ok(!APP.includes('drew from the pile'), 'no stock-draw legend');
  assert.ok(!APP.includes('cogió tu'), 'no Spanish took-your legend');
  assert.ok(!APP.includes('robó del mazo'), 'no Spanish stock-draw legend');
  assert.ok(!APP.includes('drawTookYours') && !APP.includes('drawFromPile'));
});

test('reduced motion skips travel and keeps an instant highlight', () => {
  const still = W.__watchDrawMotion(true, 800);
  assert.deepStrictEqual(still, { travelMs: 0, instant: true, travel: false, liftMs: 0 });
  const fresh = W.__watchDrawMotion(false, 800);
  assert.strictEqual(fresh.travel, true);
  assert.ok(fresh.travelMs >= 900, 'fresh draw travel is at least 900ms so a phone can read it');
  const catchup = W.__watchDrawMotion(false, 250);
  assert.ok(catchup.travelMs >= 900, 'catch-up draws stay at least 900ms, including a taken discard');
  assert.match(APP, /prefers-reduced-motion: reduce/);
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\) \{\s*\.fly-card \{ transition: none !important; \}/);
});

function tableCanAct() {
  const render = APP.slice(APP.indexOf('function render() {'), APP.indexOf('function renderReveal('));
  const m = render.match(/const canAct = ([^;]+);/);
  assert.ok(m, 'render computes whether the local player can act');
  return new Function('live', `return (${m[1]});`);
}

test('playWatch uses the draw helpers, keeps stock faces hidden, and does not block taps', () => {
  const pw = APP.slice(APP.indexOf('async function playWatch()'), APP.indexOf('function ingestSteps('));
  assert.match(pw, /window\.__watchDrawFrom\(step\)/);
  assert.match(pw, /window\.__watchDrawMotion\(reducedMotion\(\), delay\)/);
  assert.match(pw, /beginDrawFx\(fromKind, step\.seat, fromKind === 'discard' && drawMotion\.travel\)/);
  assert.match(pw, /if \(fromKind === 'discard'\) \{\s*armDiscardTakeFailsafe[\s\S]*render\(\);/, 'a take uncovers the card underneath before the flight');
  assert.match(pw, /faceDown \? null : taken/, 'stock flyer never receives a card face');
  assert.match(pw, /gold: fromKind === 'discard'/, 'a taken discard flies with the gold highlight');
  assert.match(pw, /const spectator = !!\(state\.view && state\.view\.spectator\);/);
  assert.match(pw, /const mine = !spectator && mySeat\(\) === step\.seat;/);
  assert.doesNotMatch(pw, /showDrawCaption|__watchDrawCaption|draw-caption/);
  const canAct = tableCanAct();
  assert.strictEqual(canAct({ isYourTurn: true, spectator: false }), true, 'your live turn stays tappable');
  assert.strictEqual(canAct({ isYourTurn: false, spectator: false }), false);
  assert.strictEqual(canAct({ isYourTurn: true, spectator: true }), false, 'a spectator cannot tap');
  assert.doesNotMatch(pw, /canAct\s*=/, 'the replay itself never locks controls');
  assert.match(CSS, /\.fly-card \{[^}]*pointer-events: none/);
  assert.match(CSS, /\.fly-card\.gold-lift/);
  assert.match(CSS, /#discard-top\.draw-lifted \{ opacity: 1; \}/);
  assert.doesNotMatch(CSS, /#discard-top\.draw-lifted \{ opacity: 0; \}/);
  assert.match(APP, /const STEP_MS = 800;/);
  assert.match(APP, /const CATCHUP_MS = 250;/);
  assert.match(APP, /void flyer\.getBoundingClientRect\(\);/, 'start pose is forced before the flight');
  const render = APP.slice(APP.indexOf('function render() {'), APP.indexOf('function renderReveal('));
  const classAt = render.indexOf("dt.className = `discard-top");
  const fxAt = render.indexOf('applyDrawFx();');
  assert.ok(classAt >= 0 && fxAt > classAt, 'lift class is reapplied after discard-top redraw');
});
