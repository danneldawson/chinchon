'use strict';

// UI strings and selectors for One Killer Round / Ronda Mortal.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');

test('Solo and Create room offer One Killer Round with a Premier lock cue', () => {
  const create = HTML.slice(HTML.indexOf('id="create-pane"'), HTML.indexOf('id="create-status"'));
  const solo = HTML.slice(HTML.indexOf('id="solo-pane"'), HTML.indexOf('id="join-pane"'));
  assert.match(create, /value="oneKillerRound"/);
  assert.match(solo, /value="oneKillerRound"/);
  assert.match(create, /id="create-modes-shop"/);
  assert.match(solo, /id="solo-modes-shop"/);
  assert.doesNotMatch(HTML, /id="create-killer-shop"|id="solo-killer-shop"|id="create-smoking-lock"|id="solo-smoking-lock"/);
  assert.doesNotMatch(APP, /modeOneKillerRoundLocked/);
  assert.doesNotMatch(HTML, /One Killer Round \(Premier Pass\)/);
  assert.ok(HTML.includes('id="waiting-mode-badge"'));
  assert.ok(HTML.includes('id="mode-badge"'));
  assert.ok(HTML.includes('id="go-mode"'));
});

test('One Killer Round labels and 250 XP copy exist in English and Spanish', () => {
  const block = (lang) => APP.slice(APP.indexOf(`  ${lang}: {`), APP.indexOf('\n  },', APP.indexOf(`  ${lang}: {`)));
  for (const key of ['modeOneKillerRound', 'killerModeHint', 'feltRulesKiller', 'xpToWinKiller']) {
    assert.match(block('en'), new RegExp(`\\b${key}:`), `en.${key}`);
    assert.match(block('es'), new RegExp(`\\b${key}:`), `es.${key}`);
  }
  assert.match(block('en'), /modeOneKillerRound: 'One Killer Round'/);
  assert.match(block('es'), /modeOneKillerRound: 'Ronda Mortal'/);
  assert.match(block('en'), /xpToWinKiller: '250 XP to win'/);
  assert.match(block('es'), /xpToWinKiller: '250 XP para ganar'/);
  assert.match(block('en'), /killerModeHint: '1 round\. Only a 7-card Chinchon closes\. Winner takes 250 XP; everyone else gets 0\.'/);
  assert.match(block('es'), /killerModeHint: '1 ronda\. Solo cierra un Chinchon de 7 cartas\. Quien gana se lleva 250 XP; el resto 0\.'/);
  assert.doesNotMatch(block('es').match(/modeOneKillerRound: '([^']+)'/)[1], /[áéíóúÁÉÍÓÚüÜ]/);
  assert.doesNotMatch(block('es').match(/xpToWinKiller: '([^']+)'/)[1], /[áéíóúÁÉÍÓÚüÜ]/);
  assert.doesNotMatch(block('es').match(/killerModeHint: '([^']+)'/)[1], /[áéíóúÁÉÍÓÚüÜ]/);
});

test('client gates hosting on Premier Pass and keeps Close always available', () => {
  assert.match(APP, /function canHostKillerRound/);
  assert.match(APP, /value === 'oneKillerRound' && canHostKillerRound\(\)/);
  assert.match(APP, /v\.gameMode === 'oneKillerRound'/);
  assert.match(APP, /t\('xpToWinKiller'\)/);
  assert.match(APP, /modeLabelOf\(mode\) \+ ' · ' \+ t\('xpToWinKiller'\)/);
});
