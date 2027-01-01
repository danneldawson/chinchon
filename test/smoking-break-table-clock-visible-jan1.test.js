'use strict';

// Jan 1, 2027: Smoking Break's table countdown is a compact solid badge
// above the active player's seat. The giant numeral sat behind the stock
// and discard and was hard to read. Same show/hide/pause rules as before.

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

test('table countdown is a compact badge above the active seat and ignores taps', () => {
  const css = overlayBlock();
  assert.match(css, /#game > #table \.table-turn-clock \{[\s\S]*z-index:\s*3/);
  assert.match(css, /width:\s*48px;\s*height:\s*48px/);
  assert.match(css, /@media \(min-width: 800px\)[\s\S]*width:\s*56px;\s*height:\s*56px/);
  assert.match(CSS, /#game > #table #felt-melds,[\s\S]*#game > #table #center \{ z-index: 2; \}/);
  assert.match(css, /pointer-events:\s*none/);
  assert.match(css, /position:\s*absolute/);
  assert.doesNotMatch(css, /width:\s*100cqmin/);
  assert.doesNotMatch(css, /top:\s*calc\(50% - 8cqmin\)/);
  const table = HTML.slice(HTML.indexOf('id="table"'), HTML.indexOf('id="reshuffle-note"'));
  assert.ok(table.includes('id="table-turn-clock"'), 'badge stays inside #table');
  assert.match(APP, /function placeTableTurnClock/);
  assert.match(APP, /tableTurnClockSeatEl/);
  assert.match(APP, /seatEl\(live\.turnSeat\)/);
  assert.match(APP, /sr\.top - gap - size \/ 2/);
  assert.match(APP, /placeTableTurnClock\(state\.view\)/);
});

test('badge uses a draining Oros gold ring and a dark high-contrast number', () => {
  const css = overlayBlock();
  assert.match(css, /\.table-turn-clock-ring \{[\s\S]*#F4BE37/);
  assert.match(css, /\.table-turn-clock-num \{[\s\S]*color:\s*#111317/);
  assert.match(css, /background:\s*#f4efe2/);
  assert.match(css, /\.table-turn-clock\.hot \.table-turn-clock-num \{ color:\s*#b42318/);
  assert.match(css, /\.table-turn-clock\.hot \{[\s\S]*animation:\s*tableClockPulse/);
  assert.match(CSS, /@keyframes tableClockPulse/);
  assert.doesNotMatch(css, /rgba\(200,\s*200,\s*200,\s*0\.22\)/);
  assert.doesNotMatch(css, /font-size:\s*min\(82cqh/);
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
  assert.match(APP, /el\.classList\.toggle\('hot', left != null && left <= 5\)/);
});
