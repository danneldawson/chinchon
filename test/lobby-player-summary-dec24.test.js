'use strict';
// Dec 24, 2026 (Dannel): the lobby coin button is a player summary. Name,
// level and coins sit together; tapping it opens the shop. The shop header
// shows the same level and coin balance, in English and Spanish.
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
const shop = HTML.slice(HTML.indexOf('id="shop-panel"'), HTML.indexOf('id="guided"'));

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

function fakeDom(ids) {
  const els = {};
  const el = (id) => (els[id] ||= {
    id, textContent: '', innerHTML: '', hidden: false, classes: new Set(), attrs: {},
    classList: {
      toggle(cls, force) { const on = force === undefined ? !els[id].classes.has(cls) : !!force; if (on) els[id].classes.add(cls); else els[id].classes.delete(cls); if (cls === 'hidden') els[id].hidden = on; },
      contains: (c) => els[id].classes.has(c),
      add(c) { els[id].classes.add(c); },
    },
    setAttribute(k, v) { els[id].attrs[k] = v; },
    getAttribute(k) { return els[id].attrs[k]; },
    removeAttribute(k) { delete els[id].attrs[k]; },
  });
  for (const id of ids) el(id);
  return { els, $: (id) => els[id] || null };
}

function runRender({ coins, account, lobbyName = 'Ana', lang = 'en' }) {
  const ids = ['coin-line', 'coin-balance', 'btn-lobby-coins', 'btn-lobby-coin-flip', 'lobby-coin-amount', 'lobby-player-name', 'lobby-player-level', 'lobby-player-handle', 'lobby-guest-signup'];
  const dom = fakeDom(ids);
  const dict = { en: strings('en'), es: strings('es') };
  const ctx = {
    state: { coins, account, lobbyName }, $: dom.$, lang,
    t: (k) => (dict[lang].has(k) ? dict[lang].get(k) : k),
    document: { querySelectorAll: () => [] },
    setShopOpen: () => {}, applyCardBack: () => {}, savedBack: () => null,
    applyTable: () => {}, savedTable: () => null, applyDeckChoice: () => {},
    currentDeckPref: () => null, shopIsOpen: () => false, renderShop: () => {},
    dn: (o) => (o && o.guest ? (lang === 'es' ? 'Invitado ' : 'Guest ') + o.name : String((o && o.name) || '')),
  };
  const badgeStart = APP.indexOf('function levelBadgeBand(level)');
  const badgeEnd = APP.indexOf('function renderFeltRules(v)');
  new Function('ctx', 'with (ctx) { ' + APP.slice(badgeStart, badgeEnd) + '; ' + fnSource('renderCoins') + '; return renderCoins; }')(ctx)();
  return dom.els;
}

function shopBalance({ coins, account, lang = 'en' }) {
  const dict = { en: strings('en'), es: strings('es') };
  const bal = { textContent: '', hidden: false, classList: { toggle(cls, force) { if (cls === 'hidden') bal.hidden = !!force; } } };
  const box = { textContent: '', appendChild() {} };
  const node = () => ({ setAttribute() {}, appendChild() {}, addEventListener() {} });
  const ctx = {
    state: { coins, account, shopTab: 'deck' },
    $: (id) => (id === 'shop-balance' ? bal : id === 'shop-body' ? box : null),
    lang,
    t: (k) => (dict[lang].has(k) ? dict[lang].get(k) : k),
    document: { activeElement: null, getElementById: () => null },
    renderShopCoins: () => {},
    renderShopPromo: () => {},
    shopTabsAvailable: () => [],
    shopDefaultTab: () => null,
    shopEl: node,
    SHOP_TABS: [],
    renderPassTab: () => {},
    shopItemCard: () => ({}),
    fillClassicThumbs: () => {},
  };
  new Function('ctx', 'with (ctx) { ' + fnSource('renderShop') + '; return renderShop; }')(ctx)();
  return bal;
}

test('the lobby header shows the flipping coin and a name and level card, above the lobby buttons', () => {
  assert.match(header, /id="btn-lobby-coin-flip"/);
  assert.match(header, /id="lobby-coin-amount"/);
  assert.match(header, /id="btn-lobby-coins"/);
  assert.match(header, /id="lobby-player-name"/);
  assert.match(header, /id="lobby-player-level"/);
  assert.doesNotMatch(header, /id="lobby-title"|id="lobby-coin-balance"/);
  assert.ok(header.indexOf('id="btn-lobby-coin-flip"') < header.indexOf('id="btn-lobby-coins"'));
  assert.ok(header.indexOf('id="lobby-player-name"') < header.indexOf('id="lobby-player-level"'));
  assert.ok(header.indexOf('id="btn-lobby-coins"') < lobbyMain.indexOf('class="lobby-mode-grid"'), 'summary sits above the lobby action buttons');
  assert.match(header, /data-open-shop/);
  assert.strictEqual((lobbyMain.match(/data-open-shop/g) || []).length, 2, 'the coin and the summary both open the shop');
  assert.doesNotMatch(lobbyMain, /id="account-name"|id="account-level"/, 'name and level are not repeated in a second lobby bar');
  assert.match(APP, /querySelectorAll\('\[data-open-shop\]'\)\.forEach\(\(b\) => \{\s*b\.addEventListener\('click', \(\) => setShopOpen\(true, null\)\)/);
  assert.match(HTML, /id="lobby-screen-label"[^>]*data-i18n="lobbyTitle">Lobby</);
  assert.strictEqual(strings('en').get('lobbyTitle'), 'Lobby');
  assert.strictEqual(strings('es').get('lobbyTitle'), 'Sala');
  assert.match(CSS, /#globby:has\(> #lobby-main:not\(\.hidden\)\) #tagline \{ display: none; \}/);
  assert.match(CSS, /\.shop-giant-coin:hover \.shop-coin-face/);
  assert.match(CSS, /#lobby-main \.lobby-header \.lobby-coin-flip \{ --coin-size:\s*48px; \}/);
  assert.match(CSS, /\.shop-giant-coin \{\s*--coin-size:\s*72px;/);
  assert.match(CSS, /\.shop-coin-mark \{[^}]*brand-mark-yellow\.svg/);
  assert.match(HTML, /shop-coin-back/);
  assert.match(HTML, /id="shop-coin-flip"[\s\S]*shop-coin-mark/);
});

test('signed in: the lobby card shows name and level, and the coin shows the balance', () => {
  const els = runRender({
    coins: { enabled: true, signedIn: true, balance: 1250 },
    account: { id: 'a1', name: 'Dannel', level: 20 },
  });
  assert.strictEqual(els['btn-lobby-coins'].hidden, false);
  assert.strictEqual(els['btn-lobby-coin-flip'].hidden, false);
  assert.strictEqual(els['lobby-player-name'].textContent, '@Dannel');
  assert.match(els['lobby-player-level'].innerHTML, /level-badge-svg/);
  assert.match(els['lobby-player-level'].innerHTML, />20<\/text>/);
  assert.strictEqual(els['lobby-player-level'].attrs['aria-label'], 'Level 20');
  assert.strictEqual(els['lobby-coin-amount'].textContent, '1,250');
  assert.strictEqual(els['btn-lobby-coins'].attrs['aria-label'], '@Dannel, Level 20, 1,250 coins, open shop');
});

test('zero coins still show a count; guests get a name and a Sign up link', () => {
  const zero = runRender({
    coins: { enabled: true, signedIn: true, balance: 0 },
    account: { id: 'a1', name: 'Dannel', level: 3 },
  });
  assert.strictEqual(zero['lobby-coin-amount'].textContent, '0');
  assert.match(zero['lobby-player-level'].innerHTML, /level-badge-svg/);
  assert.match(zero['lobby-player-level'].innerHTML, />3<\/text>/);

  const guest = runRender({ coins: { enabled: true, balance: 0 }, account: null, lobbyName: 'Ana' });
  assert.strictEqual(guest['btn-lobby-coins'].classList.contains('guest'), true);
  assert.strictEqual(guest['lobby-player-name'].textContent, 'Guest Ana');
  assert.strictEqual(guest['lobby-player-level'].hidden, true);
  assert.strictEqual(guest['lobby-guest-signup'].hidden, false);
  assert.strictEqual(guest['lobby-coin-amount'].textContent, '0');

  const guestEs = runRender({ coins: { enabled: true, balance: 0 }, account: null, lobbyName: 'Ana', lang: 'es' });
  assert.strictEqual(guestEs['lobby-player-name'].textContent, 'Invitado Ana');
  assert.strictEqual(guestEs['lobby-player-level'].hidden, true);
  assert.strictEqual(guestEs['lobby-guest-signup'].hidden, false);
  assert.strictEqual(guestEs['lobby-coin-amount'].textContent, '0');
});

test('the shop header keeps a live balance hook the lobby summary can refresh', () => {
  assert.match(shop, /id="shop-balance"/);
  assert.match(shop, /id="shop-coin-amount"/);
  assert.match(shop, /id="shop-account-link"/);
  assert.match(APP, /function renderShopHeader\(/);
  assert.match(fnSource('renderShop'), /renderShopHeader\(c\)/);
});

test('long names ellipsize and the summary stays usable on a phone', () => {
  assert.match(CSS, /#lobby-main \.lobby-header \.lobby-player-name \{[^}]*text-overflow:\s*ellipsis/);
  assert.match(CSS, /#lobby-main \.lobby-header \.lobby-player-name \{[^}]*overflow:\s*hidden/);
  assert.match(CSS, /#lobby-main \.lobby-header \.lobby-coin-btn \{[^}]*height:\s*auto;[^}]*padding:\s*6px 10px/);
  assert.match(CSS, /#lobby-main \.lobby-header \.header-actions \{[^}]*margin-left:\s*auto/);
  assert.match(CSS, /@media \(max-width: 640px\) \{[\s\S]*#lobby-main \.lobby-header \.lobby-coin-btn \{ width: auto; height: auto;/);
  assert.doesNotMatch(CSS, /#lobby-main \.lobby-header \.lobby-coin-btn \{[^}]*height:\s*108px/);
  assert.doesNotMatch(CSS, /#lobby-main \.lobby-header \.lobby-coin-btn \{ width: 100%; \}/);
  assert.match(CSS, /\.shop-account-link \{[^}]*text-decoration:\s*underline/);
});

test('summary labels exist in English and Spanish, and Spanish has no accents', () => {
  const EN = strings('en');
  const ES = strings('es');
  assert.strictEqual(EN.get('guestWord'), 'Guest');
  assert.strictEqual(ES.get('guestWord'), 'Invitado');
  assert.strictEqual(EN.get('lobbyPlayerOpenShop'), '{name}, {level}, {coins}, open shop');
  assert.strictEqual(ES.get('lobbyPlayerOpenShop'), '{name}, {level}, {coins}, abrir tienda');
  for (const k of ['guestWord', 'lobbyPlayerOpenShop']) {
    assert.doesNotMatch(ES.get(k), /[áéíóúÁÉÍÓÚ]/, k);
  }
});

test('buying, promo redeem and account refresh all re-render the live summary', () => {
  assert.match(fnSource('buyItem'), /state\.coins = res;[\s\S]*renderCoins\(\);/);
  assert.match(fnSource('applyPromoCode'), /await refreshCoins\(\);[\s\S]*renderCoins\(\);/);
  assert.match(fnSource('refreshCoins'), /renderCoins\(\);/);
  assert.match(fnSource('renderAccount'), /renderCoins\(\);/);
  assert.match(fnSource('renderCoins'), /if \(shopIsOpen\(\)\) renderShop\(\);/);
});
