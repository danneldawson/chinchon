'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../public/sound.js');

test('two Morning Meditation takes are the hand background files', () => {
  assert.deepStrictEqual([...S.AMB_URLS], ['ambience.m4a', 'ambience-2.m4a']);
  for (const f of S.AMB_URLS) {
    const size = fs.statSync(path.join(__dirname, '..', 'public', f)).size;
    assert.ok(size > 100000 && size < 1500000, f + ' size ' + size);
  }
});

test('the take alternates each round and repeats within a round', () => {
  assert.equal(S.ambNextRound(), 0);
  assert.equal(S.ambNextRound(), 1);
  assert.equal(S.ambNextRound(), 0);
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'sound.js'), 'utf8');
  assert.match(src, /if \(kind === 'chin'\) ambNextRound\(\);/);
  assert.doesNotMatch(src, /onended[^}]*ambIdx = /);
});
