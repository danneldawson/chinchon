'use strict';

// UI strings and selectors for Classic / Minus 10 (Dec 19, 2026).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

test('Solo and Create room offer Classic / Minus 10 / Chinchon / Smoking Break; lobby tables do not', () => {
  const create = HTML.slice(HTML.indexOf('id="create-pane"'), HTML.indexOf('id="create-status"'));
  const solo = HTML.slice(HTML.indexOf('id="solo-pane"'), HTML.indexOf('id="join-pane"'));
  assert.match(create, /id="create-game-mode"/);
  assert.match(solo, /id="solo-game-mode"/);
  assert.match(create, /value="classic"/);
  assert.match(create, /value="minus10"/);
  assert.match(create, /value="chinchon"/);
  assert.match(create, /value="smokingBreak"/);
  assert.match(solo, /value="chinchon"/);
  assert.match(solo, /value="smokingBreak"/);
  assert.match(create, /id="create-mode-explain"/);
  assert.match(solo, /id="solo-mode-explain"/);
  assert.doesNotMatch(HTML.slice(HTML.indexOf('id="lt-grid"') === -1 ? 0 : HTML.indexOf('id="lobby"'), HTML.indexOf('id="create-pane"')), /game-mode/);
});

test('mode labels exist in English and Spanish with no accents', () => {
  const block = (lang) => APP.slice(APP.indexOf(`  ${lang}: {`), APP.indexOf('\n  },', APP.indexOf(`  ${lang}: {`)));
  for (const key of ['gameModeLabel', 'modeClassic', 'modeMinus10', 'modeChinchon', 'feltRulesMinus10', 'feltRulesChinchon', 'falseCloseToast']) {
    assert.match(block('en'), new RegExp(`\\b${key}:`), `en.${key}`);
    assert.match(block('es'), new RegExp(`\\b${key}:`), `es.${key}`);
  }
  assert.match(block('es'), /modeClassic: 'Clasico'/);
  assert.match(block('es'), /modeMinus10: 'Menos 10'/);
  assert.match(block('es'), /modeChinchon: 'Chinchon'/);
  assert.doesNotMatch(block('es').match(/modeChinchon: '([^']+)'/)[1], /[áéíóúÁÉÍÓÚüÜ]/);
  assert.doesNotMatch(block('es').match(/modeClassic: '([^']+)'/)[1], /[áéíóúÁÉÍÓÚüÜ]/);
  assert.doesNotMatch(block('es').match(/modeMinus10: '([^']+)'/)[1], /[áéíóúÁÉÍÓÚüÜ]/);
  assert.doesNotMatch(block('es').match(/gameModeLabel: '([^']+)'/)[1], /[áéíóúÁÉÍÓÚüÜ]/);
  assert.doesNotMatch(block('es').match(/falseCloseToast: '([^']+)'/)[1], /[áéíóúÁÉÍÓÚüÜ]/);
  assert.match(block('en'), /feltRulesMinus10: 'MINUS 10 · Close -10 only · Lay off on melds \(not -10\) · Win -50 · Out \+51 · False close exposes hand'/);
  assert.match(block('es'), /feltRulesMinus10: 'MENOS 10 · Solo cierra -10 · Pega en juegos \(no en -10\) · Gana -50 · Sale \+51 · Cierre falso muestra cartas'/);
  assert.match(block('en'), /feltRulesChinchon: 'CHINCHON · Close with Chinchon only \(0 pts\) · No lay-offs · Out \+76 · False close exposes hand'/);
  assert.match(block('es'), /feltRulesChinchon: 'CHINCHON · Solo cierra Chinchon \(0 pts\) · Sin pegar cartas · Sale \+76 · Cierre falso muestra cartas'/);
  assert.match(block('en'), /falseCloseToast: '\{name\}: false close'/);
  assert.match(block('es'), /falseCloseToast: '\{name\}: cierre falso'/);
  assert.doesNotMatch(block('es').match(/feltRulesMinus10: '([^']+)'/)[1], /[áéíóúÁÉÍÓÚüÜ]/);
  assert.doesNotMatch(block('es').match(/feltRulesChinchon: '([^']+)'/)[1], /[áéíóúÁÉÍÓÚüÜ]/);
});

test('every table shows XP to win from the server amounts, EN and ES, never coins', () => {
  assert.ok(HTML.includes('id="xp-to-win"'));
  const game = HTML.slice(HTML.indexOf('id="game"'), HTML.indexOf('id="table"'));
  assert.ok(game.includes('id="xp-to-win"'), 'XP to win sits in the table header');
  assert.doesNotMatch(game, /coin/i, 'coins never appear at the table');
  assert.match(APP, /function renderXpToWin/);
  assert.match(APP, /v\.xpToWin/);
  assert.match(APP, /xpToWin: '\{n\} XP to win'/);
  assert.match(APP, /xpToWin: '\{n\} XP por ganar'/);
  assert.doesNotMatch(APP.match(/xpToWin: '([^']+)'/g).join(' '), /[áéíóúÁÉÍÓÚüÜ]/);
  assert.match(CSS, /\.xp-to-win \{[^}]*white-space:\s*nowrap/);
  assert.match(CSS, /#game > #table \{[^}]*flex:\s*1 1 430px/, 'table still flexes; header XP must not change that rule');
  assert.ok(HTML.includes('id="btn-pause-match"'), 'solo Pause stays in the table header');
  assert.match(CSS, /#btn-pause-match \{[^}]*order:\s*2/);
});

test('Minus 10 and Chinchon print muted rules on the felt; Classic stays clean', () => {
  assert.ok(HTML.includes('id="felt-rules"'));
  assert.match(APP, /function renderFeltRules/);
  assert.match(APP, /mode === 'minus10' \? 'feltRulesMinus10'/);
  assert.match(CSS, /\.felt-rules \{[^}]*pointer-events:\s*none/);
  assert.match(CSS, /\.felt-rules \{[^}]*user-select:\s*none/);
  assert.match(CSS, /\.felt-rules \{[^}]*position:\s*absolute/);
});

test('Minus 10 and Chinchon keep Close available and show exposed hands without a new table overlay', () => {
  assert.match(APP, /v\.gameMode === 'minus10' \|\| v\.gameMode === 'chinchon'/);
  assert.match(APP, /o\.exposedHand/);
  assert.match(APP, /falseCloseToast/);
  assert.ok(HTML.includes('id="false-close"'));
  assert.match(CSS, /#false-close-toast\.back-toast \{[^}]*white-space:\s*normal/);
  assert.match(CSS, /#false-close-toast\.back-toast \{[^}]*overflow:\s*visible/);
  assert.match(APP, /lo\.yourLastTurn === false \? t\('doneRound'\) : t\('ready'\)/);
  assert.match(HTML, /id="solo-modes-shop"/);
  assert.match(HTML, /id="create-modes-shop"/);
  assert.match(APP, /function canExtraModes/);
  assert.match(APP, /modesLockedShop: 'Unlock Extra Game Modes in the lobby shop'/);
  assert.match(APP, /modesLockedShop: 'Desbloquea Modos de Juego en la tienda del lobby'/);
  assert.match(APP, /shopGameModesNote: 'One-time unlock: Minus 10 and Chinchon. Classic stays free.'/);
  assert.match(APP, /shopGameModesNote: 'Se desbloquea una vez: Menos 10 y Chinchon. Clasico sigue gratis.'/);
  assert.doesNotMatch(APP.match(/modesLockedShop: '([^']+)'/g).join(' '), /[áéíóúÁÉÍÓÚüÜ]/);
});
