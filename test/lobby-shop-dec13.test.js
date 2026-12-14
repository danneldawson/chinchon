'use strict';
// Dec 13, 2026 (Dannel): "The shop should be in the lobby." The lobby screen
// gets its own compact coin line: balance + Shop when signed in, Open shop for
// guests. The landing-page line stays. Both balances are written together.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

const lobbyMain = HTML.slice(HTML.indexOf('<div id="lobby-main"'), HTML.indexOf('<!-- GAMEPLAY RULES'));
const playersPanel = lobbyMain.slice(lobbyMain.indexOf('id="lobby-players-panel"'), lobbyMain.indexOf('id="lobby-table"'));

function fnSource(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} missing`);
  let i = APP.indexOf('{', start);
  let depth = 0;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) break;
  }
  return APP.slice(start, i + 1);
}

// A tiny fake DOM: just the elements renderCoins touches, each with a hidden flag.
function fakeDom() {
  const els = {};
  const el = (id) => (els[id] ||= { id, textContent: '', hidden: false, classList: { toggle(cls, force) { if (cls === 'hidden') els[id].hidden = !!force; } } });
  for (const id of ['coin-line', 'coin-balance', 'btn-shop-guest', 'lobby-coin-line', 'lobby-coin-balance', 'lobby-coin-guest']) el(id);
  return { els, $: (id) => els[id] || null };
}

function runRender({ coins, account, lang = 'en' }) {
  const dom = fakeDom();
  const dict = { en: { coinsBalance: '{n} coins' }, es: { coinsBalance: '{n} monedas' } };
  const ctx = {
    state: { coins, account }, $: dom.$, lang,
    t: (k) => dict[lang][k],
    document: { querySelectorAll: () => [] },
    setShopOpen: () => {}, applyCardBack: () => {}, savedBack: () => null,
    applyTable: () => {}, savedTable: () => null, applyDeckChoice: () => {},
    currentDeckPref: () => null, shopIsOpen: () => false, renderShop: () => {},
  };
  new Function('ctx', `with (ctx) { ${fnSource('renderCoins')}; return renderCoins; }`)(ctx)();
  return dom.els;
}

test('the lobby has a coin line inside the Players here panel, under the room buttons', () => {
  assert.match(playersPanel, /id="lobby-coin-line" class="coin-line lobby-coin-line hidden"/);
  assert.match(playersPanel, /id="lobby-coin-guest" class="coin-line lobby-coin-line hidden"/);
  assert.ok(playersPanel.indexOf('id="lobby-coin-line"') > playersPanel.indexOf('class="lobby-actions"'), 'after the Multiplayer / Join room / Play solo row');
  // Both open the same shop dialog.
  assert.match(playersPanel, /id="btn-lobby-shop"[^>]*data-open-shop[^>]*data-i18n="shopOpen"/);
  assert.match(playersPanel, /id="btn-lobby-shop-guest"[^>]*data-open-shop[^>]*data-i18n="openShop"/);
  assert.match(APP, /querySelectorAll\('\[data-open-shop\]'\)\.forEach\(\(b\) => \{\s*if \(b\.id !== 'btn-back'\) b\.addEventListener\('click', \(\) => setShopOpen\(true, b\.id === 'btn-more-coins' \? 'coins' : null\)\)/);
  // The landing-page line and guest button are kept.
  assert.match(HTML, /id="coin-line"/);
  assert.match(HTML, /id="btn-shop-guest"/);
  // Existing labels reused in both languages (no new keys needed).
  assert.match(APP, /shopOpen: 'Shop'/);
  assert.match(APP, /shopOpen: 'Tienda'/);
  assert.match(CSS, /\.lobby-coin-line \{/);
});

test('signed in: the lobby shows the balance and Shop; guests see Open shop', () => {
  const signed = runRender({ coins: { enabled: true, balance: 200 }, account: { id: 'a1' } });
  assert.strictEqual(signed['lobby-coin-line'].hidden, false);
  assert.strictEqual(signed['lobby-coin-guest'].hidden, true);
  assert.strictEqual(signed['lobby-coin-balance'].textContent, '200 coins');

  const guest = runRender({ coins: { enabled: true, balance: 0 }, account: null });
  assert.strictEqual(guest['lobby-coin-line'].hidden, true);
  assert.strictEqual(guest['lobby-coin-guest'].hidden, false);
  // Landing page keeps the same behaviour.
  assert.strictEqual(guest['coin-line'].hidden, true);
  assert.strictEqual(guest['btn-shop-guest'].hidden, false);
});

test('coins off (kill switch): the lobby coin line is hidden for everyone', () => {
  for (const account of [{ id: 'a1' }, null]) {
    for (const coins of [{ enabled: false }, null]) {
      const els = runRender({ coins, account });
      assert.strictEqual(els['lobby-coin-line'].hidden, true);
      assert.strictEqual(els['lobby-coin-guest'].hidden, true);
    }
  }
  // Starts hidden in the HTML, so nothing flashes before /api/coins answers.
  assert.match(HTML, /id="lobby-coin-line" class="coin-line lobby-coin-line hidden"/);
  assert.match(HTML, /id="lobby-coin-guest" class="coin-line lobby-coin-line hidden"/);
});

test('the balance stays in sync: one render writes the landing and lobby balances', () => {
  let els = runRender({ coins: { enabled: true, balance: 200 }, account: { id: 'a1' } });
  assert.strictEqual(els['coin-balance'].textContent, '200 coins');
  assert.strictEqual(els['lobby-coin-balance'].textContent, '200 coins');
  // After spending (or a refund) the new balance reaches both.
  els = runRender({ coins: { enabled: true, balance: 0 }, account: { id: 'a1' } });
  assert.strictEqual(els['coin-balance'].textContent, els['lobby-coin-balance'].textContent);
  assert.strictEqual(els['lobby-coin-balance'].textContent, '0 coins');
  els = runRender({ coins: { enabled: true, balance: 1500 }, account: { id: 'a1' }, lang: 'es' });
  assert.strictEqual(els['coin-balance'].textContent, '1,500 monedas');
  assert.strictEqual(els['lobby-coin-balance'].textContent, '1,500 monedas');
  // Every balance change goes through renderCoins (refresh, spend, sign-out).
  assert.match(APP, /for \(const id of \['coin-balance', 'lobby-coin-balance'\]\)/);
});
