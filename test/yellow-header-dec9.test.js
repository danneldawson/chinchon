// Header and lobby restyle (Dec 9, 2026): yellow transparent mark beside
// CHINCHON, no felt band, plain LOBBY, yellow primaries, one secondary pill.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8');
const svg = fs.readFileSync(path.join(__dirname, '../public/brand-mark-yellow.svg'), 'utf8');

test('landing lockup uses the yellow mark and the felt band is gone', () => {
  assert.match(html, /<div class="brand-lockup">\s*<img class="brand-mark-yellow" src="\/brand-mark-yellow.svg" alt="" \/>/);
  assert.doesNotMatch(html, /brand-band/);
  assert.doesNotMatch(css, /\.brand-band/);
});

test('the mark is yellow and has no white tile', () => {
  assert.match(svg, /#F4BE37/i);
  assert.doesNotMatch(svg, /#fdfdfd/i);
});

test('the lobby label sits under the brand, and the header coin has no mark', () => {
  assert.match(html, /<p id="lobby-screen-label" class="tagline lobby-screen-label" data-i18n="lobbyTitle">Lobby<\/p>/);
  assert.match(html, /id="btn-lobby-coin-flip"/);
  assert.doesNotMatch(html, /id="lobby-title"/);
  assert.doesNotMatch(html, /class="brand"><img/);
});

test('room buttons are yellow primaries; Quick Play sits beside Multiplayer', () => {
  assert.match(html, /id="btn-go-create" class="outline"/);
  assert.match(html, /id="btn-go-join" class="outline"/);
  assert.match(html, /id="btn-quick-play" class="outline"/);
});

test('header sizes and the shared pill', () => {
  assert.match(css, /#title \{ font-size: clamp\(26px, 6\.4vw, 42px\); line-height: 1\.05; \}/);
  assert.match(css, /h1, h2 \{ letter-spacing: 2px; \}/);
  assert.match(css, /height: 0\.74em; width: auto; margin-top: 0\.358em;/);
  assert.match(css, /height: 35px; padding: 0 14px;/);
  assert.match(css, /\.top-pill\.danger-pill \{ border-color: #ff5a5a; color: #ff7a7a; \}/);
});
