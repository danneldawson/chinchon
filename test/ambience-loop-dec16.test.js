'use strict';
// Dec 16, 2026 (Dannel): his GarageBand loop is the card-room background,
// with its own on/off button next to the sound button.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const pub = (f) => path.join(__dirname, '..', 'public', f);

test('the background is one small looped file', () => {
  const S = require('../public/sound.js');
  assert.strictEqual(S.AMB_URL, 'ambience.m4a');
  const size = fs.statSync(pub('ambience.m4a')).size;
  assert.ok(size > 100000 && size < 700000, String(size));
  assert.ok(!fs.existsSync(pub('ambience.json')), 'old sprite map is gone');
  assert.strictEqual(S.isAmbiencePlaying(), false);
});

test('the on/off button sits beside the sound button, labelled in EN and ES', () => {
  const html = fs.readFileSync(pub('index.html'), 'utf8');
  assert.ok(/id="btn-sound"[^\n]*\n\s*<button id="btn-ambience"/.test(html));
  const app = fs.readFileSync(pub('app.js'), 'utf8');
  assert.ok(app.includes("ambienceOn: 'Ambiente activado (toca para quitarlo)'"));
  assert.ok(app.includes("ambienceOn: 'Background on (tap to turn off)'"));
  assert.ok(/setAmbienceWanted\(\(\) => !!\(state\.view && state\.view\.started && !state\.view\.gameOver/.test(app));
});

test('the background waits for the intro chin', () => {
  const src = fs.readFileSync(pub('sound.js'), 'utf8');
  assert.ok(/if \(amb\.src \|\| !ambBuf \|\| beatBusy\(\)\) return;/.test(src));
});

test('the background pauses 20 seconds of silence between repeats (Dec 18, 2026)', () => {
  const S = require('../public/sound.js');
  assert.strictEqual(S.AMB_GAP_MS, 20000);
  const src = fs.readFileSync(pub('sound.js'), 'utf8');
  assert.ok(!src.includes('src.loop = true'), 'does not loop back-to-back without silence');
  assert.ok(src.includes('src.onended = () =>'), 'schedules gap after each pass ends');
  assert.ok(src.includes('clearTimeout(a.gapTimer)'), 'clears pending gap timer on stop');
});

test('the background stops when a hand ends so it never clashes with the next hand' + 's intro beat (Dec 18, 2026)', () => {
  const app = fs.readFileSync(pub('app.js'), 'utf8');
  assert.ok(
    /setAmbienceWanted\(\(\) => !!\(state\.view && state\.view\.started && !state\.view\.gameOver && !state\.view\.roundEnd && state\.code\)\)/.test(app),
    'ambience wanted predicate must turn off on roundEnd'
  );
  const src = fs.readFileSync(pub('sound.js'), 'utf8');
  const playBeatBlock = src.slice(src.indexOf('function playBeat(kind)'));
  assert.ok(playBeatBlock.includes('ambStop();'), 'playBeat stops any running ambience before playing a beat');
});
