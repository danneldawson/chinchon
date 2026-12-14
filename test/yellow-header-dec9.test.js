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
  assert.match(svg, /#ffcf4d/i);
  assert.doesNotMatch(svg, /#fdfdfd/i);
});

test('LOBBY is a plain heading with no mark', () => {
  assert.match(html, /<h1 id="lobby-title" data-i18n="lobbyTitle">LOBBY<\/h1>/);
  assert.doesNotMatch(html, /class="brand"><img/);
});

test('room buttons are yellow primaries; the table buttons (Up for a game) are pills', () => {
  assert.match(html, /id="btn-go-create" class="primary"/);
  assert.match(html, /id="btn-go-join" class="primary"/);
  // R50 (Dec 13, 2026): each of the four tables has its own pill button (class lt-sit), drawn by renderTable().
  assert.match(fs.readFileSync(require('path').join(__dirname, '..', 'public', 'app.js'), 'utf8'), /sit\.className = 'lt-sit'/);
  assert.match(css, /#lobby-table \.lt-sit \{[^}]*border-radius: 999px;[^}]*border: 1px solid var\(--accent\)/);
});

test('header sizes and the shared pill', () => {
  assert.match(css, /#title \{ font-size: min\(64px, 12vw\); \}/);
  assert.match(css, /h1, h2 \{ letter-spacing: 2px; \}/);
  assert.match(css, /height: 0\.74em; width: auto; margin-top: 0\.358em;/);
  assert.match(css, /height: 35px; padding: 0 14px;/);
  assert.match(css, /\.top-pill\.danger-pill \{ border-color: #ff5a5a; color: #ff7a7a; \}/);
});
