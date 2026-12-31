'use strict';

// Dec 29, 2026: Card backs rows stay separate, the Have a code bar sits after
// tab content and Recent coin activity, and the store footnotes stay last.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

test('card-back shop rows use shop-kind-back so they do not inherit the 36px back button', () => {
  assert.match(APP, /shop-item shop-kind-\$\{it\.kind\}/);
  assert.doesNotMatch(APP, /shop-item shop-\$\{it\.kind\}/);
  assert.match(CSS, /button\.shop-back \{[^}]*width:\s*36px/);
  assert.match(CSS, /\.shop-item \{[^}]*width:\s*auto/);
  assert.match(CSS, /\.shop-item \{[^}]*height:\s*auto/);
  assert.match(CSS, /\.shop-list \{[^}]*display:\s*grid/);
});

test('Have a code bar sits after shop-body tab content and before the footnotes', () => {
  const body = HTML.indexOf('id="shop-body"');
  const promo = HTML.indexOf('id="shop-promo"');
  const rules = HTML.indexOf('id="shop-rules"');
  const support = HTML.indexOf('id="shop-support"');
  const billing = HTML.indexOf('id="shop-billing"');
  assert.ok(body >= 0 && promo > body, 'code bar follows tab content');
  assert.ok(rules > promo && support > rules && billing > support, 'footnotes follow the code bar');
  const render = APP.slice(APP.indexOf('function renderShop()'), APP.indexOf('function renderShopFootnotes()'));
  assert.ok(render.indexOf('shop-history') < render.indexOf('renderShopFootnotes()'));
  assert.match(HTML, /data-i18n="haveACode">Have a code\?</);
  assert.match(HTML, /id="shop-promo-input"/);
  assert.match(HTML, /id="btn-shop-promo"/);
});

test('store footnotes keep each coin fact once, in clear EN and ES', () => {
  assert.match(APP, /shopRules: 'Coins are only available to buy here\./);
  assert.match(APP, /shopRules: 'Las monedas solo se pueden comprar aquí\./);
  assert.doesNotMatch(APP, /shopRules: "Coins are bought only/);
  assert.match(HTML, /The Premier Pass is \$8\.99 · Lifetime access\./);
  assert.doesNotMatch(HTML.slice(HTML.indexOf('id="shop-billing"'), HTML.indexOf('id="shop-billing"') + 280), /never expire|14 days/);
});
