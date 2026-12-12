'use strict';

// Dec 12, 2026: Dannel opened the Rules and found the "Start tutorial match"
// button at the very bottom did nothing when tapped. The handler did create the
// tutorial room, but it never left the rules screen, so the waiting room opened
// underneath and the tap looked dead. He also asked for the button at the top of
// the rules, so players see straight away that they can play the tutorial.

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

test('tapping the tutorial button leaves the rules screen and opens the tutorial room', async () => {
  const calls = [];
  const btn = { disabled: false };
  const els = { 'btn-gameplay-tutorial': btn, lobby: { id: 'lobby' } };
  let release;
  const ctx = {
    $: (id) => els[id],
    clearInterval: () => calls.push('clearInterval'),
    lobbyTimer: 1,
    show: (panel) => calls.push('show:' + panel.id),
    createRoom: (...args) => { calls.push('createRoom:' + args.join(',')); return new Promise((r) => { release = r; }); },
  };
  new Function('ctx', 'with (ctx) { ' + handlerSource() + ' }')(ctx);
  const done = btn.onclick();
  await Promise.resolve();
  assert.ok(calls.includes('show:lobby'), 'rules screen is left for the room-setup screen');
  assert.ok(calls.indexOf('show:lobby') < calls.findIndex((c) => c.startsWith('createRoom')), 'screen switches before the room request');
  assert.ok(calls.includes('createRoom:private,2,true,true,multi'), 'starts the learning tutorial room');
  assert.strictEqual(btn.disabled, true, 'button locked while the room is made');
  // A second tap while the first is in flight must not make a second room.
  await btn.onclick();
  assert.strictEqual(calls.filter((c) => c.startsWith('createRoom')).length, 1);
  release();
  await done;
  assert.strictEqual(btn.disabled, false, 'button usable again afterwards');
});

test('the Spanish tutorial button label has no accent', () => {
  const m = APP.match(/startTutorialMatch: '([^']*)'/g);
  assert.ok(m && m.length === 2, 'EN and ES labels');
  for (const s of m) assert.doesNotMatch(s, /\\u00[0-9a-f]{2}|[\u00e1\u00e9\u00ed\u00f3\u00fa]/i, s);
  assert.match(APP, /startTutorialMatch: 'Empezar partida de practica'/);
});
