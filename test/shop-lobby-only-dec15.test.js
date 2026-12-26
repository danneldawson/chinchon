'use strict';
// Dec 15, 2026 (Dannel): the shop opens only from the landing page and the
// lobby, and the landing page invites guests to sign in for 200 free coins.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('shop buttons live only on the landing page and in the lobby', () => {
  const landingAndLobby = HTML.slice(HTML.indexOf('<section id="globby"'), HTML.indexOf('<section id="gameplay"'));
  const rest = HTML.slice(HTML.indexOf('<section id="gameplay"'), HTML.indexOf('<div id="shop-panel"'));
  assert.match(landingAndLobby, /data-open-shop/);
  assert.doesNotMatch(rest, /data-open-shop/);
});

test('landing sign-in offers 200 free coins and XP, in EN and ES without accents', () => {
  assert.match(HTML, /id="btn-signin"[^>]*data-i18n="signInForXp">Sign up and get 200 free coins, then earn XP as you play</);
  assert.match(APP, /signInForXp: 'Sign up and get 200 free coins, then earn XP as you play'/);
  assert.match(HTML, /id="btn-signin-returning"[^>]*data-i18n="signInTitle">Sign in</);
  assert.match(APP, /alreadyHaveAccount: 'Already have an account\?'/);
  assert.match(APP, /alreadyHaveAccount: 'Ya tienes cuenta\?'/);
  const es = /signInForXp: '(Entra[^']*)'/.exec(APP);
  assert.ok(es, 'Spanish line');
  assert.strictEqual(es[1], 'Entra y recibe 200 monedas gratis, y gana XP al jugar');
  assert.doesNotMatch(es[1], /[áéíóú]/);
});
