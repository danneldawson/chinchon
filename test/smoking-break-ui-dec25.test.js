'use strict';

// Smoking Break UI: picker explanation, countdown pill, Rules cards EN/ES.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const modes = require('../src/game-modes');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');
const PAGES = fs.readFileSync(path.join(ROOT, 'src/public-pages.js'), 'utf8');

test('mode picker keeps the selector in place and shows a live explanation for every mode', () => {
  const create = HTML.slice(HTML.indexOf('id="create-pane"'), HTML.indexOf('id="create-status"'));
  const solo = HTML.slice(HTML.indexOf('id="solo-pane"'), HTML.indexOf('id="join-pane"'));
  assert.match(create, /id="create-game-mode"/);
  assert.match(solo, /id="solo-game-mode"/);
  assert.ok(create.indexOf('id="create-game-mode"') < create.indexOf('id="create-mode-explain"'));
  assert.ok(solo.indexOf('id="solo-game-mode"') < solo.indexOf('id="solo-mode-explain"'));
  assert.match(APP, /function renderModeExplains/);
  assert.match(APP, /function modeExplainText/);
  assert.match(CSS, /\.game-mode-explain/);
  assert.match(CSS, /\.game-mode-row \{[^}]*flex-wrap:\s*wrap/);
  for (const id of modes.modeIds()) {
    const d = modes.descriptions(id);
    assert.match(APP, new RegExp(d.en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(APP, new RegExp(d.es.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test('Smoking Break table shows the mode banner and 17s countdown pill', () => {
  assert.ok(HTML.includes('id="turn-clock"'));
  assert.ok(HTML.includes('id="mode-banner"'));
  assert.match(APP, /smokingBreakBanner: 'Smoking Break · Out at 51 · 17s turns'/);
  assert.match(APP, /smokingBreakBanner: 'Pausa de Cigarro · Fuera a 51 · 17s'/);
  assert.match(APP, /⏱ /);
  assert.match(CSS, /\.turn-clock\.warn/);
  assert.match(CSS, /\.turn-clock\.hot/);
});

test('Rules keep Classic copy and add a Smoking Break card under the other modes', () => {
  const en = APP.slice(APP.indexOf('const RULES_EN'), APP.indexOf('const RULES_ES'));
  const es = APP.slice(APP.indexOf('const RULES_ES'), APP.indexOf('function rulesForLang'));
  assert.match(en, /mode: 'Classic Mode'/);
  assert.match(en, /You win a Classic match by closing with a Chinchon/);
  assert.match(en, /mode: 'One Killer Round'/);
  assert.match(en, /1 round\. Only a 7-card Chinchón closes/);
  assert.match(en, /mode: 'Smoking Break Mode'/);
  assert.match(en, /17-second turn clock that starts when it is your turn \(auto-plays on timeout\)/);
  assert.match(es, /mode: 'Modo Clasico:'/);
  assert.match(es, /mode: 'Modo Ronda Mortal:'/);
  assert.match(es, /mode: 'Modo Pausa de Cigarro:'/);
  const RULES_PAGE = fs.readFileSync(path.join(ROOT, 'src/rules-page.js'), 'utf8');
  assert.match(RULES_PAGE, /Classic Mode/);
  assert.match(RULES_PAGE, /Smoking Break/);
  assert.match(RULES_PAGE, /Modo Pausa de Cigarro/);
  assert.match(RULES_PAGE, /17-second/);
  assert.match(PAGES, /mode: 'Classic Mode'/);
  assert.match(PAGES, /You win a Classic match by closing with a Chinchón/);
  assert.match(PAGES, /mode: 'Smoking Break Mode'/);
  assert.match(PAGES, /Modo Pausa de Cigarro/);
  assert.match(APP, /function rulesForLang/);
  assert.match(PAGES, /renderRulesPage/);
});
