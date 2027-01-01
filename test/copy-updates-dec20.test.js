'use strict';

// Dec 20, 2026 (Dannel): Lesson 1 Spanish and English copy, the Tú hand
// label, and landing "Entrar a la sala". These requested strings keep their
// Spanish accents even though older UI copy omitted them.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const GUIDED_TEXT = require('../public/guided-tutorial-text');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
const GT = fs.readFileSync(path.join(ROOT, 'public', 'guided-tutorial.js'), 'utf8');

test('Spanish Lesson 1 title and intro use the current 5-lesson copy', () => {
  assert.strictEqual(GUIDED_TEXT.es['L1.title'], 'Leccion 1 de 5: Objetivo, baraja y combinaciones');
  assert.ok(
    GUIDED_TEXT.es['L1.intro'].startsWith(
      'Manten tu puntaje bajo — con 100 sigues dentro y con 101 quedas fuera'
    ),
    'Spanish Lesson 1 intro starts with the current sentence'
  );
});

test('English Chinchón copy keeps the accent', () => {
  assert.match(GUIDED_TEXT.en.wrongKind_chinchon, /Chinchón/);
  assert.strictEqual(GUIDED_TEXT.en.resultChinchon, 'Chinchón!');
  assert.doesNotMatch(GUIDED_TEXT.en.wrongKind_chinchon, /Chinchon/);
  assert.doesNotMatch(GUIDED_TEXT.en.resultChinchon, /Chinchon/);
});

test('player-hand label is You / Tu under the tutorial hand', () => {
  assert.strictEqual(GUIDED_TEXT.es.you, 'Tu');
  assert.strictEqual(GUIDED_TEXT.en.you, 'You');
  assert.match(GT, /gt-hand-label'\)\.textContent = shown\.length \? tr\('you'\)/);
});

test('landing Spanish join button is Entrar a la sala; tagline stays the Spanish browser-play pitch', () => {
  assert.match(APP, /joinLobby: 'Entrar a la sala'/);
  assert.doesNotMatch(APP, /joinLobby: 'Entrar al lobby'/);
  assert.match(APP, /tagline: 'El primo del Gin Rummy con baraja española: juega gratis en el navegador contra bots o con amigos, sin descargar nada\.'/);
});
