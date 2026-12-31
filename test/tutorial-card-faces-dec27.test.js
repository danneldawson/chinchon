'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const gt = fs.readFileSync(path.join(__dirname, '..', 'public', 'guided-tutorial.js'), 'utf8');

test('app.js exposes window.renderCard and window.renderCardBack for the guided tutorial', () => {
  assert.match(app, /window\.renderCard\s*=\s*renderCardEl;/);
  assert.match(app, /window\.renderCardBack\s*=\s*function renderCardBack/);
  assert.match(gt, /typeof window\.renderCard === 'function'/);
});

test('guided tutorial hides all other section.panel views so it renders as its own separate page', () => {
  assert.doesNotMatch(gt, /main > section\.panel/);
  assert.match(gt, /document\.querySelectorAll\('section\.panel'\)\.forEach\(\(p\) => p\.classList\.add\('hidden'\)\)/);
  assert.match(app, /if \(\$\('guided'\)\) \$\('guided'\)\.classList\.add\('hidden'\);/);
});

test('tutorial end screen shows Back to start page when not signed in/guest, and Take me to Lobby when signed in or guest', () => {
  const txt = fs.readFileSync(path.join(__dirname, '..', 'public', 'guided-tutorial-text.js'), 'utf8');
  assert.match(app, /window\.ChinchonTutorialNav\s*=\s*\{/);
  assert.match(gt, /inLobbyOrSignedIn\s*\?\s*tr\('toLobby'\)\s*:\s*tr\('backToStart'\)/);
  assert.match(gt, /practiceBtn\.classList\.toggle\('hidden',\s*!inLobbyOrSignedIn\)/);
  assert.match(txt, /toLobby:\s*'Take me to Lobby'/);
  assert.match(txt, /backToStart:\s*'Back'/);
  assert.match(txt, /toLobby:\s*'Llevame al lobby'/);
  assert.match(txt, /backToStart:\s*'Volver'/);
});

test('guided-tutorial.css scales classic card faces with --face-w and styles card backs', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'guided-tutorial.css'), 'utf8');
  assert.doesNotMatch(css, /--card-w:/);
  assert.match(css, /\.gt-l1-mini-cards \.card \{ --face-w: 52px; width: 52px; height: 75px;/);
  assert.match(css, /\.gt-meld \.card \{ --face-w: 58px; width: 58px; height: 84px;/);
  assert.match(css, /\.gt-layoff-row \.card \{ --face-w: 54px; width: 54px; height: 78px;/);
  assert.match(css, /\.gt-hand \.card \{ --face-w: 62px; width: 62px; height: 90px;/);
  assert.match(css, /#guided \.card\.back \{[^}]*var\(--card-back\)/);
});
