'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../public/sound.js');

test('Morning Meditation take 2 is the hand background file (take 3 deleted Dec 31)', () => {
  assert.deepStrictEqual([...S.AMB_URLS], ['ambience.m4a']);
  assert.ok(!fs.existsSync(path.join(__dirname, '..', 'public', 'ambience-2.m4a')));
  for (const f of S.AMB_URLS) {
    const size = fs.statSync(path.join(__dirname, '..', 'public', f)).size;
    assert.ok(size > 100000 && size < 1500000, f + ' size ' + size);
  }
});

test('every round plays the same take, chosen when the intro beat starts', () => {
  assert.equal(S.ambNextRound(), 0);
  assert.equal(S.ambNextRound(), 0);
  assert.equal(S.ambNextRound(), 0);
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'sound.js'), 'utf8');
  assert.match(src, /if \(kind === 'chin'\) \{ ambNextRound\(\);/);
  assert.doesNotMatch(src, /onended[^}]*ambIdx = /);
});

test('a false close by anyone at the table plays its own beat, not the close beat', () => {
  assert.deepStrictEqual([...S.BEATS.falseClose], ['beats/false-close-01.m4a']);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'beats', 'false-close-01.m4a')));
  const prev = { code: 'T', started: true, phase: 'play', scoreboard: [], opponents: [], roundHistory: [] };
  const next = { ...prev, steps: [{ type: 'discard', seat: 1 }, { type: 'falseClose', seat: 1, hand: [] }] };
  assert.equal(S.beatForView(prev, next), 'falseClose');
  const legal = { ...prev, steps: [{ type: 'close', seat: 1 }] };
  assert.equal(S.beatForView(prev, legal), 'close');
});

test('the false-close hand stays face up for the length of the false-close beat', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(app, /const FALSE_CLOSE_SHOW_MS = 11500;/);
  assert.match(app, /const fc = falseCloseShown\(v\);/);
});

test('ordinary waiting rooms loop the general waiting-room track; Red Hot rooms keep their own', () => {
  assert.equal(S.AMB_WAIT_URL, 'wait-room.m4a');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'wait-room.m4a')));
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(app, /return v\.shuffledPlay \? false : 'wait';/);
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'sound.js'), 'utf8');
  assert.match(src, /myAmb\.mode === 'wait' \? 0 : AMB_GAP_MS/);
});

test('the close beat plays for everyone at the table except the closer (Dec 31)', () => {
  const base = { code: 'T', started: true, phase: 'play', scoreboard: [], roundHistory: [] };
  const withSeat = (seat) => ({ ...base, opponents: [{ seat, isYou: true }] });
  const closed = (seat) => ({ ...withSeat(seat), steps: [{ type: 'close', seat: 1 }] });
  assert.equal(S.beatForView(withSeat(1), closed(1)), null);
  assert.equal(S.beatForView(withSeat(0), closed(0)), 'close');
  const lay = (seat) => ({ ...withSeat(seat), phase: 'layoff', layoff: { phase: 'layoff', order: [2, 0, 1] } });
  assert.equal(S.beatForView(withSeat(2), lay(2)), null);
  assert.equal(S.beatForView(withSeat(0), lay(0)), 'close');
});

test('the close beats are decoded ahead as each hand starts, so they play at once', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'sound.js'), 'utf8');
  assert.match(src, /if \(kind === 'chin'\) \{ ambNextRound\(\); preloadCloseBeats\(\); \}/);
  assert.match(src, /kept \? beatBuffer\(url\)/);
});

test('after the intro beat the hand background fades in from silence (Dec 31)', () => {
  assert.equal(S.AMB_FADE_IN_S, 8);
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'sound.js'), 'utf8');
  assert.match(src, /if \(mode === 'hand' && !myAmb\.played\) \{[\s\S]*?setValueAtTime\(0\.0001, at\);[\s\S]*?exponentialRampToValueAtTime\(AMB_GAIN, at \+ AMB_FADE_IN_S\);/);
});
