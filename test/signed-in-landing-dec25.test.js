'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

test('Signed-in landing skips You will appear as dialogue and disables handle editing', () => {
  assert.match(APP, /goToLobby: 'Go to Lobby'/);
  assert.match(APP, /goToLobby: 'Ir a la sala'/);
  assert.match(APP, /nameInput\.disabled = true;/);
  assert.match(APP, /classList\.toggle\('is-signed-in', !!a\)/);
  assert.match(APP, /async function finishSignedInAuth\(/);
  assert.doesNotMatch(APP, /await refreshAccount\(\);\s*showExistingAppear\(\);/);
});

test('Signed-in landing shows only the Classic wild card and uniform yellow/red buttons in order', () => {
  assert.match(APP, /if \(state\.account\) \{\s*box\.innerHTML = `<span class="landing-card card oros has-wild">\$\{marcaFaceHtml\(\)\}<\/span>`/);
  assert.match(CSS, /#lobby-enter\.is-signed-in \.landing-buttons \{ order: 3;/);
  assert.match(CSS, /#lobby-enter\.is-signed-in \.landing-tutorial \{ order: 4;/);
  assert.match(CSS, /#lobby-enter\.is-signed-in #btn-shop \{ order: 5; \}/);
  // Dec 31, 2026 (Dannel): the card picture is gone from the signed-in Home (it overlapped Shop).
  assert.match(CSS, /#lobby-enter\.is-signed-in #landing-preview \{ display: none; \}/);
  assert.match(CSS, /#lobby-enter\.is-signed-in #btn-signout \{\s*order: 8;\s*background: #c0392b;/);
  assert.match(CSS, /#lobby-enter\.is-signed-in #account-in \.xp-bar/);
});

test('Dec 31 Home review: no guest button when signed in, 7-card hand picture, no extra Espanol link', () => {
  assert.match(APP, /\$\('btn-guide-guest'\)\.classList\.toggle\('hidden', !!a\)/);
  const HTML = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const fig = HTML.slice(HTML.indexOf('<figure class="guide-hand"'), HTML.indexOf('</figure>'));
  assert.strictEqual((fig.match(/class="card [a-z]+[^"]*guide-card"/g) || []).length, 7);
  assert.doesNotMatch(HTML, /<p class="home-lang-crawl">\s*<a href="\/es\/">/);
});
