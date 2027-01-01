'use strict';
// Dec 11, 2026 (Dannel): the shop is THE place players choose what they use.
// Every deck / card back / table choice goes through it, so players see what
// they own and what they could buy each time they change something. The host
// still chooses the deck for the table.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

test('no deck, back or table picker is left outside the shop', () => {
  assert.doesNotMatch(HTML, /<fieldset[^>]*deck-picker/);
  assert.doesNotMatch(HTML, /type="radio"[^>]*deck/);
  assert.doesNotMatch(HTML, /data-unlock-deck/);
  assert.doesNotMatch(APP, /input\[data-deck-choice\]|input\[data-room-deck-choice\]|function chosenCardDeck/);
  // Dec 15, 2026 (Dannel): only the landing page (guests and signed in) and the lobby open the shop.
  for (const id of ['btn-shop', 'btn-lobby-coins']) {
    assert.match(HTML, new RegExp(`id="${id}"[^>]*data-open-shop`), id);
  }
  const setup = HTML.slice(HTML.indexOf('<section id="lobby"'), HTML.indexOf('<div id="shop-panel"'));
  assert.doesNotMatch(setup, /data-open-shop/, 'no shop button in solo, join, waiting room or game');
  assert.match(APP, /openShop: 'Open shop'/);
  assert.match(APP, /openShop: 'Abrir tienda'/);
});

test('the shop is one dialog reachable from the lobby, a room and the table', () => {
  assert.match(HTML, /<div id="shop-panel" class="shop-modal hidden" role="dialog" aria-modal="true"/);
  assert.ok(HTML.indexOf('id="shop-panel"') > HTML.indexOf('id="game"'), 'outside the lobby panel, so the game can open it too');
  assert.match(CSS, /\.shop-modal \{ position: fixed; inset: 0;/);
  assert.match(APP, /function setShopOpen\(open(?:, want)?\)/);
  assert.match(APP, /e\.key === 'Escape' && shopIsOpen\(\)/);
  assert.match(APP, /querySelectorAll\('\[data-open-shop\]'\)/);
});

test('every item shows Use / In use when owned or free, and the price with a Buy button when not', () => {
  const shop = APP.slice(APP.indexOf('function renderShop'), APP.indexOf('async function buyPack'));
  assert.match(shop, /t\('shopInUse'\)/);
  assert.match(shop, /t\('shopUse'\)/);
  assert.match(shop, /t\('buyForCoins'\)/);
  assert.doesNotMatch(shop, /t\('shopAbout'\)/, 'coin-priced items do not show an about-$ equivalent');
  assert.doesNotMatch(shop, /shop-dollars/);
  assert.match(shop, /t\('shopNeedMore'\)/, 'a quiet "you need N more coins" when short');
  for (const line of ["shopUse: 'Use'", "shopInUse: 'In use'", "shopUse: 'Usar'", "shopInUse: 'En uso'", "getMoreCoins: 'Get more coins'", "getMoreCoins: 'Conseguir mas monedas'"]) {
    assert.ok(APP.includes(line), line);
  }
  // Deck art loads only when the shop is open.
  assert.match(shop, /\/decks\/\$\{it\.id\}\/preview\.webp/);
});

test('the host still chooses the deck for the table: using a deck while hosting a waiting room picks it for the room', () => {
  const use = APP.slice(APP.indexOf('async function useItem'), APP.indexOf('function shopIsOpen'));
  assert.match(use, /state\.hostPicksDeck/);
  assert.match(use, /postJson\('\/api\/room\/deck'/);
  assert.match(APP, /state\.hostPicksDeck = isHost/);
  assert.match(APP, /state\.hostPicksDeck = false; \/\/ the deck is locked once the game starts/);
  assert.match(APP, /eq\.deck = state\.roomDeckShown/, '"In use" shows the table\'s deck while hosting');
});

test('no pushy pop-ups: the shop opens only when the player asks, and the coin nudge is a small link', () => {
  const opens = APP.match(/setShopOpen\(true[,)]/g) || [];
  // Only the generic data-open-shop click handler and a locked Shuffled Play
  // tap that opens the Pass tab. The table's back button is gone (Dec 14).
  assert.strictEqual(opens.length, 2);
  assert.match(HTML, /id="btn-shop" class="outline small home-shop-btn"/);
  assert.doesNotMatch(APP, /setTimeout\([^)]*setShopOpen/);
});

test('the table has no card-back button (Dec 14, 2026): backs are chosen in the shop', () => {
  assert.doesNotMatch(HTML, /id="btn-back"/);
  assert.doesNotMatch(APP, /\$\('btn-back'\)/);
});

test('Spanish shop text has no accents (n with tilde is kept)', () => {
  const es = APP.slice(APP.indexOf("openShop: 'Abrir tienda'"), APP.indexOf("shopPackIncludes: 'Incluye"))
    .replace(/^\s*(promo\w+|shopType_promo|haveACode|dobUnderage|accountMember|accountItems|accountNoItems|accountItemCount|accountItemCountOne|accountEmailExists|countryLabel|birthYearLabel|usernameNextChange|usernameChangeWait|passPriceLine|passTrial\w+|shopRules|shopDesc_oro_felt|passCompare\w+):.*$/gm, '');
  assert.doesNotMatch(es, /[áéíóúÁÉÍÓÚüÜ¿¡]/);
  assert.match(es, /Conseguir mas monedas/);
});
