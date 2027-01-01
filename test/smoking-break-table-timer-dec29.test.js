'use strict';

// Smoking Break table timer (Dec 29, 2026; compact badge Jan 1, 2027):
// remaining seconds sit on the felt as a solid countdown badge. Client-only;
// turn length comes from turnDeadline / turnSeconds, never a hardcoded 30 or 17.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');

function clientFn(name) {
  const start = APP.indexOf(`window.${name} =`);
  assert.ok(start >= 0, `expected window.${name}`);
  const from = APP.indexOf('=', start) + 1;
  let i = from;
  while (APP[i] === ' ' || APP[i] === '\n') i++;
  assert.strictEqual(APP[i], '(', `window.${name} should be a function`);
  let depth = 0;
  let end = i;
  for (; end < APP.length; end++) {
    if (APP[end] === '{') depth++;
    else if (APP[end] === '}') {
      depth--;
      if (depth === 0) { end++; break; }
    }
  }
  return new Function(`return (${APP.slice(i, end)});`)();
}

function overlayCss() {
  const start = CSS.indexOf('#game > #table .table-turn-clock');
  assert.ok(start >= 0, 'table overlay CSS');
  return CSS.slice(start, CSS.indexOf('@media (prefers-reduced-motion: reduce)', start) + 180);
}

test('table overlay markup sits on the felt inside #table and stays inert', () => {
  const table = HTML.slice(HTML.indexOf('id="table"'), HTML.indexOf('id="reshuffle-note"'));
  assert.ok(table.includes('id="table-turn-clock"'), 'overlay is inside #table');
  assert.ok(table.indexOf('id="table-turn-clock"') < table.indexOf('id="felt-rules"'), 'overlay is the first felt layer');
  assert.match(table, /id="table-turn-clock"[^>]*aria-hidden="true"/);
  assert.match(HTML, /id="turn-clock"/, 'existing small header timer stays');
  const css = overlayCss();
  assert.match(css, /pointer-events:\s*none/);
  assert.match(css, /font-family:\s*"Baloo 2"/);
  assert.match(css, /z-index:\s*3/);
  assert.match(css, /#F4BE37/);
  assert.match(css, /color:\s*#111317/);
  assert.match(CSS, /#game > #table #center \{ z-index: 2; \}|#game > #table #center \{ z-index: 2/);
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.table-turn-clock/);
});

test('overlay renders only in Smoking Break with an active deadline', () => {
  const show = clientFn('__tableTurnClockShouldShow');
  const live = {
    gameMode: 'smokingBreak', started: true, isYourTurn: true,
    phase: 'draw', turnDeadline: Date.now() + 12000, turnSeconds: 12,
  };
  assert.strictEqual(show(live, false), true);
  assert.strictEqual(show({ ...live, isYourTurn: false }, false), true, 'every seat sees the running clock');
  assert.strictEqual(show({ ...live, gameMode: 'classic' }, false), false);
  assert.strictEqual(show({ ...live, gameMode: 'minus10' }, false), false);
  assert.strictEqual(show({ ...live, gameMode: 'chinchon' }, false), false);
  assert.strictEqual(show({ ...live, gameMode: 'oneKillerRound' }, false), false);
  assert.strictEqual(show({ ...live, turnDeadline: null }, false), false, 'hold / no deadline');
  assert.strictEqual(show({ ...live, roundEnd: true }, false), false);
  assert.strictEqual(show({ ...live, gameOver: true }, false), false);
  assert.strictEqual(show(live, true), false, 'hidden while deal/replay is busy');
  assert.strictEqual(show({ ...live, paused: true }, true), true, 'paused keeps the frozen overlay');
});

test('overlay seconds come from turnDeadline, and the ring uses turnSeconds', () => {
  const seconds = clientFn('__tableTurnClockSeconds');
  const frac = clientFn('__tableTurnClockFrac');
  const now = 1_000_000;
  assert.strictEqual(seconds({ turnDeadline: now + 8500 }, now), 9);
  assert.strictEqual(seconds({ turnDeadline: now + 1000 }, now), 1);
  assert.strictEqual(seconds({ turnDeadline: now - 10 }, now), 0);
  assert.strictEqual(seconds({ turnDeadline: null }, now), null);
  assert.strictEqual(frac({ turnDeadline: now + 6000, turnSeconds: 12 }, now), 0.5);
  assert.strictEqual(frac({ turnDeadline: now + 12000, turnSeconds: 12 }, now), 1);
  const helpers = APP.slice(APP.indexOf('window.__tableTurnClockSeconds'), APP.indexOf('// Dec 15, 2026'));
  const render = APP.slice(APP.indexOf('function renderTableTurnClock'), APP.indexOf('function maybeArmTurnClock'));
  assert.doesNotMatch(helpers + render, /\b(30|17)\b/, 'overlay must not hardcode 30 or 17');
  assert.match(render, /turnClockSecondsLeft/);
  assert.match(APP, /renderTableTurnClock\(live\)/);
  assert.match(APP, /function startTurnClockTicker[\s\S]*renderTurnClock\(state\.view\)/);
});

test('paused overlay uses the frozen remaining time, and other modes stay clear', () => {
  const show = clientFn('__tableTurnClockShouldShow');
  const seconds = clientFn('__tableTurnClockSeconds');
  const now = 5_000_000;
  const paused = {
    gameMode: 'smokingBreak', paused: true, phase: 'discard',
    turnDeadline: now + 4000, turnSeconds: 11,
  };
  assert.strictEqual(show(paused, false), true);
  assert.strictEqual(seconds(paused, now), 4);
  assert.strictEqual(show({ ...paused, gameMode: 'classic', paused: false }, false), false);
  assert.match(CSS, /\.table-turn-clock\.paused/);
  assert.match(CSS, /\.table-turn-clock\.hot/);
  assert.match(APP, /playSound\('timeup'\)/);
});
