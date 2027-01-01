'use strict';

// Jan 1, 2027: Smoking Break's table countdown has to be readable on the felt.
// The clock was already ticking in the DOM; the 0.22 wash disappeared on a
// phone, so the print sits above the felt and under the piles, seats, and melds.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');

function overlayBlock() {
  const start = CSS.indexOf('#game > #table .table-turn-clock');
  assert.ok(start >= 0, 'table overlay CSS');
  return CSS.slice(start, CSS.indexOf('.mode-badge', start));
}

function alphaOf(css, re) {
  const m = css.match(re);
  assert.ok(m, String(re));
  return Number(m[1]);
}

test('table countdown sits on the felt and stays under piles, seats, and melds', () => {
  const css = overlayBlock();
  assert.match(css, /#game > #table \.table-turn-clock \{[\s\S]*z-index:\s*1/);
  assert.match(CSS, /#game > #table #felt-melds,[\s\S]*#game > #table #center \{ z-index: 2; \}/);
  assert.match(css, /pointer-events:\s*none/);
  const table = HTML.slice(HTML.indexOf('id="table"'), HTML.indexOf('id="reshuffle-note"'));
  assert.ok(table.indexOf('id="table-turn-clock"') < table.indexOf('id="center"'), 'clock is painted before the piles');
});

test('table countdown numerals and ring are strong enough to read while ticking', () => {
  const css = overlayBlock();
  const num = alphaOf(css, /\.table-turn-clock-num \{[\s\S]*?color:\s*rgba\(236,\s*236,\s*236,\s*(0\.\d+)\)/);
  const ring = alphaOf(css, /\.table-turn-clock-ring \{[\s\S]*?rgba\(236,\s*236,\s*236,\s*(0\.\d+)\)/);
  const hot = alphaOf(css, /\.table-turn-clock\.hot \.table-turn-clock-num \{[\s\S]*?color:\s*rgba\(244,\s*190,\s*55,\s*(0\.\d+)\)/);
  assert.ok(num >= 0.55, `numeral alpha ${num} must read on the blue felt`);
  assert.ok(ring >= 0.5, `ring alpha ${ring} must read on the blue felt`);
  assert.ok(hot >= 0.6, `hot numeral alpha ${hot} must read in the last seconds`);
  assert.doesNotMatch(css, /rgba\(200,\s*200,\s*200,\s*0\.22\)/);
  const oro = CSS.slice(CSS.indexOf('body.table-oro-felt .table-turn-clock-num'), CSS.indexOf('body.table-oro-felt .table-turn-clock.hot'));
  const oroNum = alphaOf(oro, /color:\s*rgba\(17,\s*19,\s*23,\s*(0\.\d+)\)/);
  assert.ok(oroNum >= 0.55, `oro numeral alpha ${oroNum} must read on the gold felt`);
});

test('table countdown still hides on hold, round end, game over, and busy deal, and stays on pause', () => {
  const start = APP.indexOf('window.__tableTurnClockShouldShow =');
  const from = APP.indexOf('=', start) + 1;
  let i = from;
  while (APP[i] === ' ' || APP[i] === '\n') i++;
  let depth = 0;
  let end = i;
  for (; end < APP.length; end++) {
    if (APP[end] === '{') depth++;
    else if (APP[end] === '}') {
      depth--;
      if (depth === 0) { end++; break; }
    }
  }
  const show = new Function(`return (${APP.slice(i, end)});`)();
  const live = {
    gameMode: 'smokingBreak', started: true, isYourTurn: true,
    phase: 'draw', turnDeadline: Date.now() + 12000, turnSeconds: 17,
  };
  assert.strictEqual(show(live, false), true, 'your playable turn');
  assert.strictEqual(show({ ...live, isYourTurn: false }, false), true, 'another human turn');
  assert.strictEqual(show({ ...live, turnDeadline: null }, false), false, 'hold / bot turn');
  assert.strictEqual(show({ ...live, roundEnd: true }, false), false);
  assert.strictEqual(show({ ...live, gameOver: true }, false), false);
  assert.strictEqual(show(live, true), false, 'deal / replay still busy');
  assert.strictEqual(show({ ...live, paused: true }, true), true, 'pause keeps the frozen overlay');
  assert.match(APP, /renderTableTurnClock\(live\)/);
  assert.match(APP, /function startTurnClockTicker[\s\S]*renderTurnClock\(state\.view\)/);
});
