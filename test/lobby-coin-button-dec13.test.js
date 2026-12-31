'use strict';
// Dec 13, 2026 (Dannel): lobby coin button. "the leave and rules button to be
// moved to the corner edge above and make the coin balance live on a button where
// the rules button used to be no need to add additional shop button".
// Rules and Leave become small buttons in the top right corner of the lobby
// panel. Where Rules was, a coin button: coin icon + live balance when signed
// in, "Shop" / "Tienda" for guests. It opens the shop on its default tab. The
// earlier lobby coin line (balance + Shop / Open shop) is gone. The landing
// page coin line is unchanged. Replaces the lobby-shop-dec13 coin line tests.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

const globby = HTML.slice(HTML.indexOf('<section id="globby"'), HTML.indexOf('<!-- GAMEPLAY RULES'));
const lobbyMain = globby.slice(globby.indexOf('<div id="lobby-main"'));
const header = lobbyMain.slice(lobbyMain.indexOf('class="lobby-header"'), lobbyMain.indexOf('id="lobby-players-panel"'));

function fnSource(name) {
  const start = APP.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'function ' + name + ' missing');
  let i = APP.indexOf('{', start);
  let depth = 0;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) break;
  }
  return APP.slice(start, i + 1);
}
function strings(lang) {
  const start = APP.indexOf('  ' + lang + ': {');
  const body = APP.slice(start, APP.indexOf('\n  },', start));
  return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
}

function fakeDom() {
  const els = {};
  const el = (id) => (els[id] ||= {
    id, textContent: '', innerHTML: '', hidden: false, classes: new Set(), attrs: {},
    classList: {
      toggle(cls, force) { const on = force === undefined ? !els[id].classes.has(cls) : !!force; if (on) els[id].classes.add(cls); else els[id].classes.delete(cls); if (cls === 'hidden') els[id].hidden = on; },
      contains: (c) => els[id].classes.has(c),
    },
    setAttribute(k, v) { els[id].attrs[k] = v; },
    removeAttribute(k) { delete els[id].attrs[k]; },
  });
  for (const id of ['coin-line', 'coin-balance', 'btn-lobby-coins', 'btn-lobby-coin-flip', 'lobby-coin-amount', 'lobby-player-name', 'lobby-player-level', 'lobby-player-handle', 'lobby-guest-signup']) el(id);
  els['lobby-player-level'].classList.add = (c) => { els['lobby-player-level'].classes.add(c); if (c === 'hidden') els['lobby-player-level'].hidden = true; };
  els['lobby-player-handle'].classList.add = (c) => { els['lobby-player-handle'].classes.add(c); if (c === 'hidden') els['lobby-player-handle'].hidden = true; };
  els['lobby-guest-signup'].classList.add = (c) => { els['lobby-guest-signup'].classes.add(c); if (c === 'hidden') els['lobby-guest-signup'].hidden = true; };
  return { els, $: (id) => els[id] || null };
}
function runRender({ coins, account, lang = 'en' }) {
  const dom = fakeDom();
  const dict = { en: strings('en'), es: strings('es') };
  const ctx = {
    state: { coins, account }, $: dom.$, lang,
    t: (k) => (dict[lang].has(k) ? dict[lang].get(k) : k),
    document: { querySelectorAll: () => [] },
    setShopOpen: () => {}, applyCardBack: () => {}, savedBack: () => null,
    applyTable: () => {}, savedTable: () => null, applyDeckChoice: () => {},
    currentDeckPref: () => null, shopIsOpen: () => false, renderShop: () => {},
  };
  const badgeStart = APP.indexOf('function levelBadgeBand(level)');
  const badgeEnd = APP.indexOf('function renderFeltRules(v)');
  new Function('ctx', 'with (ctx) { ' + APP.slice(badgeStart, badgeEnd) + '; ' + fnSource('renderCoins') + '; return renderCoins; }')(ctx)();
  return dom.els;
}

test('Rules (circular i) sits next to Exit (circular X) in the top-right lobby corner, and header aligns with inner mode buttons', () => {
  assert.strictEqual(globby.indexOf('id="lobby-rules-corner"'), -1, 'no separate top-left rules corner');
  const corner = globby.indexOf('id="lobby-corner"');
  assert.ok(corner > 0 && corner < globby.indexOf('<div id="lobby-main"'), 'lobby corner sits before the lobby body');
  const block = globby.slice(corner, globby.indexOf('<div id="lobby-main"'));
  assert.match(block, /id="btn-rules-top"/);
  assert.match(block, /aria-label="Rules"/);
  assert.match(block, /class="lobby-rules-icon" aria-hidden="true">i</);
  assert.match(block, /class="lobby-rules-label" data-i18n="rules">Rules</);
  assert.match(block, /id="btn-leave-lobby"/);
  assert.ok(block.indexOf('id="btn-rules-top"') < block.indexOf('id="btn-leave-lobby"'), 'i sits immediately left of X');
  assert.match(block, /aria-label="Exit"/);
  assert.match(block, /class="lobby-exit-icon" aria-hidden="true">✕</);
  assert.match(block, /class="lobby-exit-label" data-i18n="lobbyExit">Exit</);
  assert.doesNotMatch(block, />Leave</);
  assert.strictEqual((HTML.match(/id="btn-rules-top"/g) || []).length, 1);
  assert.strictEqual((HTML.match(/id="btn-leave-lobby"/g) || []).length, 1);
  assert.doesNotMatch(header, /btn-rules-top|btn-leave-lobby/);
  assert.match(CSS, /#globby > \.lobby-corner \{[^}]*position: absolute; top: \d+px; right: \d+px;/);
  assert.doesNotMatch(CSS, /\.lobby-rules-corner/);
  assert.match(CSS, /#btn-rules-top\.lobby-rules-btn \{[^}]*width: 32px;/);
  assert.match(CSS, /#btn-rules-top\.lobby-rules-btn:hover/);
  assert.match(CSS, /#btn-rules-top\.lobby-rules-btn:focus-visible/);
  assert.match(CSS, /#btn-leave-lobby\.lobby-exit-btn \{[^}]*width: 32px;/);
  assert.match(CSS, /#btn-leave-lobby\.lobby-exit-btn \{[^}]*#ff5a5a/);
  assert.match(CSS, /#btn-leave-lobby\.lobby-exit-btn:hover/);
  assert.match(CSS, /#btn-leave-lobby\.lobby-exit-btn:focus-visible/);
  assert.match(APP, /getElementById\('btn-rules-top'\)/);
  assert.match(APP, /lobbyRules\.setAttribute\('aria-label', t\('rules'\)\)/);
  assert.match(APP, /lobbyExit\.setAttribute\('aria-label', t\('lobbyExit'\)\)/);
  assert.match(APP, /rules: 'Rules'/);
  assert.match(APP, /rules: 'Reglas'/);
  assert.match(APP, /lobbyExit: 'Exit'/);
  assert.match(APP, /lobbyExit: 'Salir'/);
  // Shown only while the lobby is shown.
  assert.match(CSS, /#globby:has\(> #lobby-main:not\(\.hidden\)\) > \.lobby-corner \{ display: flex; \}/);
  // Header coin & user box inset matches the 1px panel border + 14px horizontal card padding of the inner mode buttons.
  assert.match(CSS, /#lobby-main \.lobby-header \{[^}]*padding: 0 15px;[^}]*box-sizing: border-box;/);
  // Small corner pills.
  assert.match(CSS, /\.corner-pill \{[^}]*height: 26px;/);
});

test('the flipping coin stands where the Lobby heading used to be, in the lobby header', () => {
  assert.match(header, /<button id="btn-lobby-coin-flip" class="shop-giant-coin lobby-coin-flip hidden" type="button" data-open-shop/);
  assert.match(header, /id="lobby-coin-amount"/);
  assert.match(header, /<div id="btn-lobby-coins" class="lobby-coin-btn hidden" role="button" tabindex="0" data-open-shop/);
  assert.match(header, /id="lobby-player-name"/);
  assert.match(header, /id="lobby-player-level"/);
  assert.doesNotMatch(header, /id="lobby-title"/);
  assert.ok(header.indexOf('id="btn-lobby-coin-flip"') < header.indexOf('id="btn-lobby-coins"'), 'coin on the left, player card on the right');
  // Opens the same shop on its default tab (Dec 16: no Coins tab; packs sit at the top).
  assert.match(APP, /querySelectorAll\('\[data-open-shop\]'\)\.forEach\(\(b\) => \{\s*b\.addEventListener\('click', \(\) => setShopOpen\(true, null\)\)/);
});

test('the old lobby coin line and its Shop buttons are gone; no Get more coins in the lobby', () => {
  for (const id of ['lobby-coin-line', 'lobby-coin-guest', 'btn-lobby-shop', 'btn-lobby-shop-guest']) {
    assert.doesNotMatch(HTML, new RegExp('id="' + id + '"'), id);
    assert.doesNotMatch(APP, new RegExp("\\$\\('" + id + "'\\)"), id);
  }
  assert.doesNotMatch(CSS, /\.lobby-coin-line/);
  assert.doesNotMatch(lobbyMain, /btn-more-coins/);
  // The lobby shop openers are the flipping coin and the player card.
  assert.strictEqual((lobbyMain.match(/data-open-shop/g) || []).length, 2);
  // Landing page keeps its coin line, Shop, Get more coins and guest Open shop.
  for (const id of ['coin-line', 'coin-balance', 'btn-shop']) assert.match(HTML, new RegExp('id="' + id + '"'), id);
});

test('signed in: coin icon and the live balance; guests: Shop / Tienda; both open the shop', () => {
  const signed = runRender({ coins: { enabled: true, balance: 500 }, account: { id: 'a1', name: 'Dannel', level: 20 } });
  assert.strictEqual(signed['btn-lobby-coins'].hidden, false);
  assert.strictEqual(signed['btn-lobby-coins'].classList.contains('guest'), false);
  assert.strictEqual(signed['lobby-coin-amount'].textContent, '500');
  assert.strictEqual(signed['lobby-player-name'].textContent, '@Dannel');
  assert.match(signed['lobby-player-level'].innerHTML, /level-badge-svg/);
  assert.match(signed['lobby-player-level'].innerHTML, />20<\/text>/);
  assert.strictEqual(signed['btn-lobby-coins'].attrs['aria-label'], '@Dannel, Level 20, 500 coins, open shop');

  const guest = runRender({ coins: { enabled: true, balance: 0 }, account: null });
  assert.strictEqual(guest['btn-lobby-coins'].hidden, false);
  assert.strictEqual(guest['btn-lobby-coins'].classList.contains('guest'), true, 'no coin icon for guests');
  assert.strictEqual(guest['lobby-coin-amount'].textContent, '0');
  assert.strictEqual(guest['lobby-player-level'].hidden, true);
  assert.strictEqual(guest['lobby-guest-signup'].hidden, false);
  assert.match(guest['btn-lobby-coins'].attrs['aria-label'], /Guest/);
  const guestEs = runRender({ coins: { enabled: true, balance: 0 }, account: null, lang: 'es' });
  assert.strictEqual(guestEs['lobby-coin-amount'].textContent, '0');
  assert.match(guestEs['btn-lobby-coins'].attrs['aria-label'], /Invitado/);

  // Landing page keeps the signed-in coin line; guests no longer get Open shop.
  assert.strictEqual(guest['coin-line'].hidden, true);
  assert.strictEqual(signed['coin-line'].hidden, false);
});

test('coins off (kill switch): the coin button is hidden for everyone', () => {
  for (const account of [{ id: 'a1' }, null]) {
    for (const coins of [{ enabled: false }, null]) {
      const hidden = runRender({ coins, account });
      assert.strictEqual(hidden['btn-lobby-coins'].hidden, true);
      assert.strictEqual(hidden['btn-lobby-coin-flip'].hidden, true);
    }
  }
  assert.match(HTML, /id="btn-lobby-coins" class="lobby-coin-btn hidden"/, 'starts hidden before /api/coins answers');
});

test('the balance updates live: every balance change goes through renderCoins, which writes the button', () => {
  let els = runRender({ coins: { enabled: true, balance: 500 }, account: { id: 'a1', name: 'Dannel', level: 20 } });
  assert.strictEqual(els['coin-balance'].textContent, '500 coins');
  els = runRender({ coins: { enabled: true, balance: 0 }, account: { id: 'a1', name: 'Dannel', level: 20 } });
  assert.strictEqual(els['lobby-coin-amount'].textContent, '0');
  assert.strictEqual(els['coin-balance'].textContent, '0 coins');
  els = runRender({ coins: { enabled: true, balance: 1500 }, account: { id: 'a1', name: 'Dannel', level: 20 }, lang: 'es' });
  assert.strictEqual(els['lobby-coin-amount'].textContent, '1,500');
  assert.match(els['lobby-player-level'].innerHTML, /level-badge-svg/);
  assert.match(els['lobby-player-level'].innerHTML, />20<\/text>/);
  assert.strictEqual(els['btn-lobby-coins'].attrs['aria-label'], '@Dannel, Nivel 20, 1,500 monedas, abrir tienda');
  // Buying and spending refresh the coins state, which renders again.
  assert.match(fnSource('buyItem'), /state\.coins = res;[\s\S]*renderCoins\(\);/);
  assert.match(fnSource('refreshCoins'), /renderCoins\(\);/);
});

test('labels exist in English and Spanish, and Spanish has no accents', () => {
  const EN = strings('en');
  const ES = strings('es');
  assert.strictEqual(EN.get('coinsOpenShop'), 'Coins: {n}, open shop');
  assert.strictEqual(ES.get('coinsOpenShop'), 'Monedas: {n}, abrir tienda');
  assert.strictEqual(ES.get('shopOpen'), 'Tienda');
  for (const k of ['coinsOpenShop', 'shopOpen']) assert.doesNotMatch(ES.get(k), /[áéíóúÁÉÍÓÚ]/, k);
});
