'use strict';

// Dec 29, 2026: Smoking Break turns are 17 seconds. Other modes keep no turn
// clock. Player-facing copy must not say 30 seconds for this mode or promise
// three-minute matches.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const modes = require('../src/game-modes');

const ROOT = path.join(__dirname, '..');

const PLAYER_FACING = [
  'public/app.js',
  'public/index.html',
  'public/sound.js',
  'src/game-modes.js',
  'src/public-pages.js',
  'src/rules-page.js',
];

const THREE_MINUTE_PROMISE = /3-minute|3 minutes|three[- ]minutes?|3 min\b|tres minutos|partidas r[aá]pidas de 3|fast 3-minute|[“"]3 minutes[”"]|[“"]3 minutos[”"]/i;
const THIRTY_SECOND_SMOKING = /30-second|30 seconds|30 segundos|30s turns|Fuera a 51 · 30s|Out at 51 · 30s/i;

test('Smoking Break turn limit is 17,000 ms and other modes stay untimed', () => {
  assert.strictEqual(modes.TURN_CLOCK_MS, 17000);
  assert.strictEqual(modes.TURN_SECONDS, 17);
  assert.strictEqual(modes.hasTurnClock('smokingBreak'), true);
  const smoking = modes.catalog().find((m) => m.id === 'smokingBreak');
  assert.strictEqual(smoking.turnSeconds, 17);

  for (const id of ['classic', 'minus10', 'chinchon', 'oneKillerRound']) {
    assert.strictEqual(modes.hasTurnClock(id), false, id + ' has no turn clock');
    const row = modes.catalog().find((m) => m.id === id);
    assert.strictEqual(row.turnSeconds, null, id + ' turnSeconds');
  }
});

test('player-facing copy shows 17-second Smoking Break turns and no three-minute match promise', () => {
  const blobs = PLAYER_FACING.map((rel) => ({
    rel,
    text: fs.readFileSync(path.join(ROOT, rel), 'utf8'),
  }));

  for (const { rel, text } of blobs) {
    assert.doesNotMatch(text, THREE_MINUTE_PROMISE, rel + ' still promises a three-minute match');
    assert.doesNotMatch(text, THIRTY_SECOND_SMOKING, rel + ' still says 30 seconds for Smoking Break');
  }

  const app = blobs.find((b) => b.rel === 'public/app.js').text;
  const html = blobs.find((b) => b.rel === 'public/index.html').text;
  const rules = blobs.find((b) => b.rel === 'src/rules-page.js').text;
  const pages = blobs.find((b) => b.rel === 'src/public-pages.js').text;
  const catalog = blobs.find((b) => b.rel === 'src/game-modes.js').text;

  assert.match(app, /17-second turn clock/);
  assert.match(app, /17s turns/);
  assert.match(app, /reloj de 17 segundos/);
  assert.match(html, /17-second turn clock/);
  assert.match(rules, /17 seconds per turn/);
  assert.match(rules, /17-second clock/);
  assert.match(rules, /17 segundos por turno/);
  assert.match(rules, /reloj de 17 segundos/);
  assert.match(pages, /17-second turn clock/);
  assert.match(pages, /reloj de 17 segundos/);
  assert.match(catalog, /17-second turn clock/);
  assert.match(modes.descriptions('smokingBreak').en, /17-second/);
  assert.match(modes.descriptions('smokingBreak').es, /17 segundos/);
  assert.match(modes.descriptions('smokingBreak').es, /clásicas/);
  assert.match(modes.descriptions('smokingBreak').es, /rápido/);
  assert.match(modes.descriptions('smokingBreak').es, /turnos de ritmo rápido/);
  assert.doesNotMatch(modes.descriptions('smokingBreak').es, /rapido|clasicas/);
  assert.match(app, /turnos de ritmo rápido/);
  assert.match(app, /Reglas clásicas · Fuera a 51 · 17s/);
  assert.match(pages, /turnos de ritmo rápido/);
  assert.doesNotMatch(app, /turnos de ritmo rapido/);
  assert.doesNotMatch(catalog, /turnos de ritmo rapido/);
  assert.doesNotMatch(pages, /turnos de ritmo rapido/);
  assert.doesNotMatch(modes.descriptions('smokingBreak').en, /3-minute|3 minutes/);
  assert.doesNotMatch(modes.descriptions('smokingBreak').es, /3 minutos/);
});
