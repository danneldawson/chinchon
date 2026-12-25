'use strict';

// Dec 23, 2026 (Dannel): coin-priced shop items no longer show an "about $2.00"
// / "unos $2.00" line under the Buy button. Cash items keep their real USD
// prices: coin packs and the $8.99 one-time Premier Pass.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public', 'style.css'), 'utf8');

test('coin-priced shop items do not render an about-$ equivalent under Buy', () => {
  const render = APP.slice(APP.indexOf('function renderShop()'), APP.indexOf('function renderPassCompare'));
  assert.match(render, /t\('buyForCoins'\)/);
  assert.doesNotMatch(render, /shopAbout/);
  assert.doesNotMatch(render, /shop-dollars/);
  assert.doesNotMatch(APP, /shopAbout:/);
  assert.doesNotMatch(CSS, /\.shop-dollars/);
});

test('cash coin packs and the Premier Pass still show real USD prices', () => {
  assert.match(APP, /shopPackLine: '\{coins\} coins · \{price\}'/);
  assert.match(APP, /shopPackLine: '\{coins\} monedas · \{price\}'/);
  assert.match(APP, /passPriceLine: '\{price\} one-time · Lifetime access'/);
  assert.match(APP, /passPriceLine: '\{price\} pago único · Acceso de por vida'/);
  assert.match(APP, /t\('shopPackLine'\)\.replace\('\{coins\}'/);
  assert.match(APP, /t\('passPriceLine'\)\.replace\('\{price\}'/);
  assert.match(APP, /\$8\.99/);
});
