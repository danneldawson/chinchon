'use strict';

// Dec 20, 2026 (Dannel): Lesson 1 Spanish and English copy, the Tú hand
// label, and landing "Entrar a la sala". These requested strings keep their
// Spanish accents even though older UI copy omitted them.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { GUIDED_TEXT } = require('../public/guided-tutorial-text');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
const GT = fs.readFileSync(path.join(ROOT, 'public', 'guided-tutorial.js'), 'utf8');

test('Spanish Lesson 1 title and intro use the requested copy', () => {
  assert.strictEqual(GUIDED_TEXT.es['L1.title'], 'Lección 1 de 3: Gana con un Chinchón');
  assert.ok(
    GUIDED_TEXT.es['L1.intro'].startsWith(
      'Un Chinchón es formar una sola combinación con tus 7 cartas (una escalera del mismo palo).'
    ),
    'Spanish Lesson 1 intro starts with the requested sentence'
  );
});

test('English Lesson 1 copy accents Chinchón', () => {
  const lesson1 = Object.entries(GUIDED_TEXT.en).filter(
    ([k]) => k.startsWith('L1.') || k === 'wrongKind_chinchon' || k === 'resultChinchon'
  );
  assert.ok(lesson1.length > 0, 'Lesson 1 English keys present');
  for (const [k, s] of lesson1) {
    assert.doesNotMatch(s, /Chinchon/, k + ' still has unaccented Chinchon');
  }
  assert.match(GUIDED_TEXT.en['L1.title'], /Chinchón/);
  assert.match(GUIDED_TEXT.en['L1.intro'], /Chinchón/);
  assert.match(GUIDED_TEXT.en.wrongKind_chinchon, /Chinchón/);
  assert.strictEqual(GUIDED_TEXT.en.resultChinchon, 'Chinchón!');
});

test('Spanish player-hand label is Tú under the tutorial hand', () => {
  assert.strictEqual(GUIDED_TEXT.es.you, 'Tú');
  assert.strictEqual(GUIDED_TEXT.en.you, 'You');
  assert.match(GT, /gt-hand-label'\)\.textContent = shown\.length \? tr\('you'\)/);
});

test('landing Spanish join button is Entrar a la sala; tagline stays the Spanish browser-play pitch', () => {
  assert.match(APP, /joinLobby: 'Entrar a la sala'/);
  assert.doesNotMatch(APP, /joinLobby: 'Entrar al lobby'/);
  assert.match(APP, /tagline: 'El primo del Gin Rummy con baraja española: juega gratis en el navegador contra bots o con amigos, sin descargar nada\.'/);
});
