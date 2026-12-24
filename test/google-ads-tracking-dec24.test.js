'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderPublicPage } = require('../src/public-pages');

const ROOT = path.resolve(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const SUCCESS = fs.readFileSync(path.join(ROOT, 'public/coins-success.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const ROUTES = fs.readFileSync(path.join(ROOT, 'src/coin-routes.js'), 'utf8');

test('Google tag AW-18651385490 is installed on index, checkout success, and public pages', () => {
  for (const html of [INDEX, SUCCESS, renderPublicPage('/rules', 'en'), renderPublicPage('/cookies', 'es')]) {
    assert.match(html, /googletagmanager\.com\/gtag\/js\?id=AW-18651385490/);
    assert.match(html, /gtag\('config',\s*'AW-18651385490'\)/);
  }
});

test('Sign-up conversion fires on new account confirmation only', () => {
  const start = APP.indexOf('async function authConfirmName()');
  const end = APP.indexOf("$('btn-signin').onclick", start);
  assert.ok(start > 0 && end > start);
  const block = APP.slice(start, end);
  assert.match(block, /reportAdsConversion\('AW-18651385490\/ABpvCJKK-dMdEJKd1r1F'\)/);
});

test('Shop purchase conversion fires on verified checkout success with value, currency, and session dedupe', () => {
  assert.match(SUCCESS, /send_to:\s*'AW-18651385490\/se_SCJWK-dMdEJKd1r1F'/);
  assert.match(SUCCESS, /currency:\s*'USD'/);
  assert.match(SUCCESS, /transaction_id:\s*sid/);
  assert.match(SUCCESS, /chinchonAdsConv:/);
  assert.match(ROUTES, /coins-success\.html\?session_id=\{CHECKOUT_SESSION_ID\}&v=\$\{\(pack\.cents \/ 100\)\.toFixed\(2\)\}/);
  assert.match(ROUTES, /coins-success\.html\?pass=1&session_id=\{CHECKOUT_SESSION_ID\}&v=\$\{\(passMod\.PASS\.cents \/ 100\)\.toFixed\(2\)\}/);
});

test('Privacy and Cookies pages disclose Google Ads conversion measurement in EN and ES', () => {
  assert.match(renderPublicPage('/cookies', 'en'), /Google Ads/i);
  assert.match(renderPublicPage('/cookies', 'es'), /Google Ads/i);
  assert.match(renderPublicPage('/privacy', 'en'), /Google Ads/i);
  assert.match(renderPublicPage('/privacy', 'es'), /Google Ads/i);
});
