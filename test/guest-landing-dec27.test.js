'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const JS = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('guest landing buttons are Sign in, Sign up to earn XP, and Play Now as a Guest (no Join lobby)', () => {
  const btns = HTML.match(/<div class="landing-buttons">([\s\S]*?)<\/div>/);
  assert.ok(btns, 'landing-buttons container exists');
  const block = btns[1];
  const iSignIn = block.indexOf('id="btn-signin-returning"');
  const iSignUp = block.indexOf('id="btn-signin"');
  const iGuest = block.indexOf('id="btn-play-guest"');
  assert.ok(iSignIn !== -1 && iSignUp !== -1 && iGuest !== -1, 'all 3 guest buttons exist');
  assert.ok(iSignIn < iSignUp && iSignUp < iGuest, 'order: Sign in, Sign up to earn XP, Play Now as a Guest');
  assert.match(block, /id="btn-signin-returning"[^>]*>Sign in<\/button>/);
  assert.match(block, /id="btn-signin"[^>]*data-i18n="signUpToEarnXp">Sign up to earn XP<\/button>/);
  assert.match(block, /id="btn-play-guest"[^>]*>Play Now as a Guest<\/button>/);
  // Go to Lobby stays hidden on guest landing (shown only when signed in)
  assert.match(block, /id="btn-go-lobby" class="primary hidden" data-i18n="goToLobby"/);
  assert.doesNotMatch(block, /Join lobby/);
});

test('guest landing removes 200-coin link, Already have an account, Guests can play without XP, and Open shop', () => {
  assert.doesNotMatch(HTML, /Sign up and get 200 free coins/);
  assert.doesNotMatch(HTML, /Already have an account/);
  assert.doesNotMatch(HTML, /Guests can play without XP/);
  assert.doesNotMatch(HTML, /id="btn-shop-guest"/);
  assert.doesNotMatch(HTML, /Open shop/);
});

test('Rules link on landing page is a circular i hyperlink', () => {
  assert.match(HTML, /<a id="btn-landing-rules" class="landing-rules-link" href="\/rules" aria-label="Rules" title="Rules"><span class="landing-rules-icon" aria-hidden="true">i<\/span><\/a>/);
  assert.match(CSS, /\.landing-rules-link\s*\{[\s\S]*border-radius:\s*999px/);
});

test('Spanish signUpToEarnXp has no accents', () => {
  assert.match(JS, /signUpToEarnXp:\s*'Registrate para ganar XP'/);
});

test('guest oval table preview renders Stained Glass 7 Bastos, 10 Espadas, 11 Copas, 12 Oros', () => {
  for (const src of [
    '/decks/stained-glass/07-bastos.webp',
    '/decks/stained-glass/10-espadas.webp',
    '/decks/stained-glass/11-copas.webp',
    '/decks/stained-glass/12-oros.webp',
  ]) {
    assert.ok(JS.includes(src), `expected ${src} in paintLandingPreview`);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', src.slice(1))), `expected file public${src}`);
  }
});

test('desktop landing page compacts vertical spacing to fit a PC viewport without scrolling', () => {
  assert.match(CSS, /@media \(min-width: 700px\) \{[\s\S]*#globby:has\(> #lobby-enter:not\(\.hidden\)\)/);
  assert.match(CSS, /#lobby-msg:empty\s*\{\s*display:\s*none;/);
});
