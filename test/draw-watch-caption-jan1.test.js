'use strict';

// Jan 1, 2027: after a discard, the next player's draw has to be readable —
// discard vs stock, EN/ES caption, your card vs someone else's, reduced motion.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');

function loadWatchDraw() {
  const start = APP.indexOf('window.__watchDrawFrom');
  const end = APP.indexOf('const DRAW_CAPTION_MS');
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

test('captions name the public card in EN and ES, and never invent a stock face', () => {
  assert.strictEqual(W.__watchCardLabel(sieteOros), '7 de Oros');
  assert.strictEqual(
    W.__watchDrawCaption({ name: 'Lorena', from: 'discard', card: sieteOros, yours: true, lang: 'en' }),
    'Lorena took your 7 de Oros',
  );
  assert.strictEqual(
    W.__watchDrawCaption({ name: 'Lorena', from: 'discard', card: sieteOros, yours: true, lang: 'es' }),
    'Lorena cogió tu 7 de Oros',
  );
  assert.strictEqual(
    W.__watchDrawCaption({ name: 'Lorena', from: 'discard', card: sieteOros, yours: false, lang: 'en' }),
    'Lorena took the 7 de Oros',
  );
  assert.strictEqual(
    W.__watchDrawCaption({ name: 'Lorena', from: 'discard', card: sieteOros, yours: false, lang: 'es' }),
    'Lorena cogió el 7 de Oros',
  );
  assert.strictEqual(
    W.__watchDrawCaption({ name: 'Lorena', from: 'stock', card: sieteOros, yours: true, lang: 'en' }),
    'Lorena drew from the pile',
  );
  assert.strictEqual(
    W.__watchDrawCaption({ name: 'Lorena', from: 'stock', card: { rank: 1, suit: 'Oros' }, lang: 'es' }),
    'Lorena robó del mazo',
  );
});

test('your-card wording is only for the local player, never a spectator', () => {
  assert.strictEqual(W.__watchDrawYours({ lastDiscardSeat: 0, mySeat: 0, spectator: false }), true);
  assert.strictEqual(W.__watchDrawYours({ lastDiscardSeat: 1, mySeat: 0, spectator: false }), false);
  assert.strictEqual(W.__watchDrawYours({ lastDiscardSeat: 0, mySeat: 0, spectator: true }), false);
  assert.strictEqual(W.__watchDrawYours({ lastDiscardSeat: null, mySeat: 0, spectator: false }), false);
});

test('reduced motion skips travel and keeps an instant highlight plus caption', () => {
  const still = W.__watchDrawMotion(true, 800);
  assert.deepStrictEqual(still, { travelMs: 0, instant: true, travel: false, captionMs: 2000 });
  const fresh = W.__watchDrawMotion(false, 800);
  assert.strictEqual(fresh.travel, true);
  assert.ok(fresh.travelMs >= 600 && fresh.travelMs <= 900, 'fresh draw travel is 600-900ms');
  assert.strictEqual(fresh.captionMs, 2000);
  const catchup = W.__watchDrawMotion(false, 250);
  assert.ok(catchup.travelMs < 600, 'catch-up stays shorter than a watched draw');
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
  assert.match(pw, /window\.__watchDrawCaption\(/);
  assert.match(pw, /window\.__watchDrawMotion\(reducedMotion\(\), delay\)/);
  assert.match(pw, /faceDown \? null : taken/, 'stock flyer never receives a card face');
  assert.match(pw, /const spectator = !!\(state\.view && state\.view\.spectator\);/);
  assert.match(pw, /const mine = !spectator && mySeat\(\) === step\.seat;/);
  const canAct = tableCanAct();
  assert.strictEqual(canAct({ isYourTurn: true, spectator: false }), true, 'your live turn stays tappable');
  assert.strictEqual(canAct({ isYourTurn: false, spectator: false }), false);
  assert.strictEqual(canAct({ isYourTurn: true, spectator: true }), false, 'a spectator cannot tap');
  assert.doesNotMatch(pw, /canAct\s*=/, 'the replay itself never locks controls');
  assert.match(CSS, /\.fly-card \{[^}]*pointer-events: none/);
  assert.match(CSS, /\.draw-caption \{[^}]*pointer-events: none/);
  assert.ok(HTML.includes('id="draw-caption"'), 'caption lives on the table');
  assert.match(CSS, /\.fly-card\.gold-lift/);
  assert.match(CSS, /#discard-top\.draw-lifted/);
  assert.match(APP, /const STEP_MS = 800;/);
  assert.match(APP, /const CATCHUP_MS = 250;/);
  assert.match(APP, /void flyer\.getBoundingClientRect\(\);/, 'start pose is forced before the flight');
  const render = APP.slice(APP.indexOf('function render() {'), APP.indexOf('function renderReveal('));
  const classAt = render.indexOf("dt.className = `discard-top");
  const fxAt = render.indexOf('applyDrawFx();');
  assert.ok(classAt >= 0 && fxAt > classAt, 'lift class is reapplied after discard-top redraw');
});
