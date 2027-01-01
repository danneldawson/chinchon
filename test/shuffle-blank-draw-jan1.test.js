'use strict';

// Jan 1, 2027: first-deal shuffle, no blank card frames, and a phone-readable
// draw watch (discard take vs stock) without caption text.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../public/sound');

const APP = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8');

function loadWatchDraw() {
  const start = APP.indexOf('window.__watchDrawFrom');
  const end = APP.indexOf('const DRAW_HIGHLIGHT_MS');
  const window = {};
  new Function('window', APP.slice(start, end))(window);
  return window;
}

test('first deal and round transitions shuffle; reconnect does not', () => {
  const v = (o) => ({ started: true, code: 'LUNA', phase: 'draw', roundEnd: false, gameOver: false, ...o });
  assert.strictEqual(S.shouldShuffle(null, v({}), { firstDeal: true }), true);
  assert.strictEqual(S.shouldShuffle(v({ started: false }), v({})), true);
  assert.strictEqual(S.shouldShuffle(v({ phase: 'roundEnd', roundEnd: true }), v({})), true);
  assert.strictEqual(S.shouldShuffle(v({ gameOver: true }), v({})), true);
  assert.strictEqual(S.shouldShuffle(null, v({})), false, 'refresh / reconnect');
  assert.strictEqual(S.shouldShuffle(v({}), v({})), false);
  assert.match(APP, /state\.freshDeal = stepCursor\(\) == null/);
  assert.match(APP, /if \(state\.freshDeal\) saveStepCursor\(0\)/);
  assert.match(CSS, /#game\.dealing #hand \.card/);
});

test('draw watch stays readable on catch-up and never blanks the discard pile', () => {
  const W = loadWatchDraw();
  assert.ok(W.__watchDrawMotion(false, 800).travelMs >= 900);
  assert.ok(W.__watchDrawMotion(false, 250).travelMs >= 900);
  assert.deepStrictEqual(W.__watchDrawMotion(true, 800), { travelMs: 0, instant: true, travel: false, liftMs: 0 });
  assert.match(APP, /showUnder = from === 'discard'/);
  assert.match(APP, /function discardUnderTop/);
  assert.match(APP, /takeActive/);
  assert.match(APP, /function clearDiscardTakeFx/);
  assert.match(APP, /function armDiscardTakeFailsafe/);
  assert.match(CSS, /#discard-top\.draw-lifted \{ opacity: 1; \}/);
  assert.match(APP, /liftMs: drawMotion\.liftMs/);
  assert.match(CSS, /\.seat\.drew-card/);
  assert.match(CSS, /@keyframes drew-pulse/);
  assert.doesNotMatch(APP, /draw-caption/);
});

test('flyers and discard redraws reuse painted faces instead of blank images', () => {
  assert.match(APP, /function paintFlyerFace/);
  assert.match(APP, /reuseFaceImg\(flyer\)/);
  assert.match(APP, /reuseFaceImg\(dt\)/);
  assert.match(APP, /function facePaintKey/);
  assert.match(APP, /img\.decode/);
  const pw = APP.slice(APP.indexOf('async function playWatch()'), APP.indexOf('function ingestSteps('));
  assert.match(pw, /faceDown \? null : taken/);
  assert.doesNotMatch(pw, /took your|drew from the pile/);
});

test('your own discard stays visible and a take cannot leave the pile hidden', () => {
  const pw = APP.slice(APP.indexOf('async function playWatch()'), APP.indexOf('function ingestSteps('));
  assert.match(pw, /if \(step\.type === 'discard' \|\| step\.type === 'draw'\) clearDiscardTakeFx\(\);/);
  assert.match(pw, /step\.type === 'discard' && !reducedMotion\(\)/);
  assert.match(pw, /finally \{\s*endDrawFx\(\);/);
  assert.match(APP, /if \(!state\.watchPlaying\) clearDiscardTakeFx\(\);/);
  assert.match(APP, /top\.classList\.remove\('draw-lifted'\)/);
  assert.doesNotMatch(APP, /classList\.toggle\('draw-lifted'/);
  const render = APP.slice(APP.indexOf('function render() {'), APP.indexOf('function renderReveal('));
  assert.match(render, /const takeActive = !!\(state\.drawFx && state\.drawFx\.takeActive && state\.drawFx\.showUnder\);/);
  assert.match(render, /const shownTop = takeActive \? \(state\.drawFx\.under \|\| null\) : v\.discardTop;/);
  assert.match(APP, /armDiscardTakeFailsafe\(\(drawMotion\.travelMs \|\| 0\) \+ \(drawMotion\.liftMs \|\| 0\) \+ 100\)/);
});
