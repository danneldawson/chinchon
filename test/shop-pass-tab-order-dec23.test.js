'use strict';

// Dec 23, 2026 (Dannel): on the Shop Pass tab, the Premier Pass heading,
// yearly price, and Get the pass button sit directly under the Pass / Decks /
// Card backs / Tables / Extras tabs, then Shuffled Play and What the pass includes.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public', 'style.css'), 'utf8');

function fnSrc(decl) {
  const start = APP.indexOf(decl);
  assert.ok(start >= 0, `${decl} missing`);
  let i = APP.indexOf('{', start);
  let depth = 0;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) break;
  }
  return APP.slice(start, i + 1);
}

test('Pass tab renders Premier Pass, price, and Get the pass before Shuffled Play and the includes card', () => {
  const render = fnSrc('function renderPassTab(');
  const title = render.indexOf("t('passTitle')");
  const price = render.indexOf("t('passPriceLine')");
  const get = render.indexOf("t('passGet')");
  const perk = render.indexOf("t('passShuffledPerk')");
  const compare = render.indexOf('renderPassCompare(c)');
  assert.ok(title >= 0 && price >= 0 && get >= 0 && perk >= 0 && compare >= 0);
  assert.ok(title < price && price < get, 'Premier Pass heading, then price, then Get the pass');
  assert.ok(get < perk && perk < compare, 'CTA, then Shuffled Play, then What the pass includes');
  assert.doesNotMatch(render, /passBlurb/);
  assert.doesNotMatch(APP, /passBlurb/);
  assert.doesNotMatch(APP, /Use every deck, card back and table/);
  assert.match(APP, /passTitle: 'Premier Pass'/);
  assert.match(APP, /passTitle: 'Pase Premier'/);
  assert.match(render, /passSignIn/);
  assert.match(render, /passManage/);
  assert.match(render, /passActiveLifetime/);
  assert.ok(render.indexOf("t('passSignIn')") < perk, 'signed-out note stays with the top CTA');
  assert.ok(render.indexOf("t('passManage')") < perk, 'manage action stays with the top CTA');
});

test('Pass tab CTA can wrap on a phone without overflowing the shop sheet', () => {
  assert.match(CSS, /\.shop-item\.pass-card \{[^}]*max-width:\s*100%/);
  assert.match(CSS, /\.shop-item\.pass-card \.pass-price \{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(CSS, /\.shop-item\.pass-card \.pass-price \{[^}]*color:\s*var\(--accent\)/);
  assert.match(APP, /shopEl\('span', 'pass-price'/);
  assert.doesNotMatch(APP, /shopEl\('span', 'dim pass-price'/);
  assert.match(CSS, /\.shop-tabs \{[^}]*flex-wrap:\s*wrap/);
});

test('What the pass includes no longer repeats the yearly price or savings line', () => {
  assert.doesNotMatch(APP, /passCompareSave/);
  assert.doesNotMatch(APP, /you save about/);
  assert.doesNotMatch(APP, /ahorras unos/);
  assert.doesNotMatch(APP, /pass-compare-save/);
  assert.doesNotMatch(CSS, /\.pass-compare-save/);
});

test('What the pass includes no longer shows the one-by-one coin cost line', () => {
  assert.doesNotMatch(APP, /passCompareItems/);
  assert.doesNotMatch(APP, /Buying those items one by one/);
  assert.doesNotMatch(APP, /Comprar esos art/);
  assert.doesNotMatch(APP, /pass-compare-total/);
  assert.doesNotMatch(CSS, /\.pass-compare-total/);
  const render = fnSrc('function renderPassCompare(');
  assert.match(render, /passCompareTitle/);
  assert.match(render, /passCompareIncludes/);
  assert.match(render, /pass-compare-list/);
});

test('What the pass includes bullets list items without coin amounts', () => {
  const render = fnSrc('function renderPassCompare(');
  assert.match(render, /passCompareDecks/);
  assert.match(render, /passCompareBacks/);
  assert.match(render, /passCompareFelts/);
  assert.match(render, /passCompareModes/);
  assert.match(render, /passCompareExtras/);
  assert.match(render, /passCompareBots/);
  assert.match(render, /passCompareRedHot/);
  assert.doesNotMatch(render, /shopTabCoins/);
  assert.doesNotMatch(render, /toLocaleString/);
  assert.doesNotMatch(render, /: \$\{/);
  assert.match(APP, /passCompareDecks: 'All Digital Decks Published'/);
  assert.match(APP, /passCompareDecks: 'Todas las barajas digitales publicadas'/);
  assert.match(APP, /passCompareBacks: 'All Cardbacks Published'/);
  assert.match(APP, /passCompareBacks: 'Todos los reversos publicados'/);
  assert.match(APP, /passCompareFelts: 'All Tables Available'/);
  assert.match(APP, /passCompareFelts: 'Todas las mesas disponibles'/);
  assert.match(APP, /passCompareModes: 'Access to Game Modes'/);
  assert.match(APP, /passCompareModes: 'Acceso a modos de juego'/);
  assert.match(APP, /passCompareExtras: 'Host Live Tables 5\+ players'/);
  assert.match(APP, /passCompareExtras: 'Crear mesas en vivo de 5\+ jugadores'/);
  assert.match(APP, /passCompareBots: 'Unlock The Unpredictable Family Advanced Bots'/);
  assert.match(APP, /passCompareBots: 'Desbloquea los bots avanzados de La Familia Impredecible'/);
  assert.match(APP, /passCompareRedHot: 'Host the Red Hot Table'/);
  assert.match(APP, /passCompareRedHot: 'Crear la mesa Al rojo vivo'/);
  assert.doesNotMatch(APP, /passCompareDecks: 'All decks'/);
  assert.doesNotMatch(APP, /passCompareDecks: 'Todas las barajas'/);
  assert.doesNotMatch(APP, /passCompareBacks: 'All card backs'/);
  assert.doesNotMatch(APP, /passCompareBacks: 'Todos los reversos'/);
  assert.doesNotMatch(APP, /passCompareFelts: 'All felt tables'/);
  assert.doesNotMatch(APP, /passCompareFelts: 'Todos los paños'/);
  assert.doesNotMatch(APP, /passCompareModes: 'Extra Game Modes'/);
  assert.doesNotMatch(APP, /passCompareModes: 'Modos de Juego'/);
  assert.doesNotMatch(APP, /passCompareExtras: 'Live Host and The Unpredictable Family'/);
  assert.doesNotMatch(APP, /passCompareExtras: 'Mesas en vivo y La Familia Impredecible'/);
});
