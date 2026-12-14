'use strict';

// Dec 12, 2026: Dannel opened the Rules and found the "Start tutorial match"
// button at the very bottom did nothing when tapped, and asked for it at the
// top of the rules so players see it straight away.
// Dec 13, 2026: the button now opens the guided tutorial (three scripted
// lessons, public/guided-tutorial.js) instead of a whole practice game, and
// reads "Start tutorial" / "Empezar tutorial".

const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert');

const PUB = path.join(__dirname, '..', 'public');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');

function handlerSource() {
  const key = "$('btn-gameplay-tutorial').onclick";
  const start = APP.indexOf(key);
  assert.ok(start >= 0, 'tutorial button handler missing');
  assert.strictEqual(APP.indexOf(key, start + 1), -1, 'tutorial button handler assigned more than once');
  const end = APP.indexOf('\n};', start);
  return APP.slice(start, end + 3);
}

test('the tutorial button sits at the top of the rules, before the rules text, and only once', () => {
  const ids = [...HTML.matchAll(/id="btn-gameplay-tutorial"/g)];
  assert.strictEqual(ids.length, 1, 'exactly one tutorial button');
  const btn = ids[0].index;
  const section = HTML.indexOf('<section id="gameplay"');
  const sectionEnd = HTML.indexOf('</section>', section);
  const rules = HTML.indexOf('id="gameplay-rules"');
  const toggle = HTML.indexOf('id="btn-lang-es"', section);
  assert.ok(btn > section && btn < sectionEnd, 'button is inside the rules screen');
  assert.ok(btn < rules, 'button comes before the rules text');
  assert.ok(btn > toggle, 'button comes after the language toggle');
});

test('tapping the tutorial button opens the guided tutorial, not a room', () => {
  const calls = [];
  const btn = {};
  const ctx = {
    $: () => btn,
    clearInterval: () => calls.push('clearInterval'),
    lobbyTimer: 1,
    window: { GuidedTutorial: { start: () => calls.push('guided') } },
    createRoom: () => calls.push('createRoom'),
    show: (p) => calls.push('show:' + (p && p.id)),
  };
  new Function('ctx', 'with (ctx) { ' + handlerSource() + ' }')(ctx);
  btn.onclick();
  assert.deepStrictEqual(calls, ['clearInterval', 'guided'], 'stops the lobby poll and starts the guided tutorial');
  assert.ok(!calls.includes('createRoom'), 'no tutorial room is made');
});

test('the tutorial button labels: Start tutorial / Empezar tutorial, no accent', () => {
  const m = APP.match(/startTutorialMatch: '([^']*)'/g);
  assert.ok(m && m.length === 2, 'EN and ES labels');
  for (const s of m) assert.doesNotMatch(s, /\\u00[0-9a-f]{2}|[\u00e1\u00e9\u00ed\u00f3\u00fa]/i, s);
  assert.match(APP, /startTutorialMatch: 'Start tutorial'/);
  assert.match(APP, /startTutorialMatch: 'Empezar tutorial'/);
});
