'use strict';
// Dec 31, 2026 desktop review (items 7, 8, 9, 12).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const HTML = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8');

test('shop back reads Back / Volver because it returns to the previous screen', () => {
  assert.match(APP, /shopBack: 'Back',/);
  assert.match(APP, /shopBack: 'Volver',/);
});

test('every lobby mode has a short line under it; Quick Play is solid yellow', () => {
  for (const k of ['quickPlaySub', 'createRoomSub', 'soloSub', 'joinCodeSub']) {
    assert.match(HTML, new RegExp(`class="mode-sub" data-i18n="${k}"`));
  }
  assert.match(CSS, /#lobby-main #btn-quick-play \{ background: var\(--accent\)/);
});

test('lobby exit is a labelled Leave lobby button, always visible', () => {
  assert.match(APP, /lobbyExit: 'Leave lobby'/);
  assert.match(APP, /lobbyExit: 'Salir del lobby'/);
  assert.match(CSS, /#btn-leave-lobby \.lobby-exit-label,[\s\S]*?opacity: 1;/);
});

test('your own name always shows as @handle', () => {
  assert.doesNotMatch(APP, /'@' \+ String\(a\.name\)/);
  assert.doesNotMatch(APP, /\$\('lobby-name'\)\.value = state\.account \? state\.account\.name/);
});

test('The Red Table is solid red, and its i toggles the info only through .open', () => {
  assert.match(CSS, /#lobby-table \.shuffled-play-wrap #btn-shuffled-play \{ background: #4a0d12;/);
  assert.match(CSS, /\.shuffled-play-wrap\.open #shuffled-play-explain \{ display: block; \}/);
  assert.doesNotMatch(CSS, /\.shuffled-play-wrap:(hover|focus-within) #shuffled-play-explain/);
});

test('card art already loaded renders as loaded, so redraws never flash the shimmer', () => {
  assert.match(APP, /const sgLoaded = new Set\(\);/);
  assert.match(APP, /sgLoaded\.add\(img\.getAttribute\('src'\)\)/);
  assert.match(APP, /class="sg-face\$\{typeof sgLoaded !== 'undefined' && sgLoaded\.has\(src\) \? ' loaded' : ''\}"/);
  assert.match(APP, /class="sg-face\$\{typeof sgLoaded !== 'undefined' && sgLoaded\.has\(sgSrc\) \? ' loaded' : ''\}"/);
});

test('the pass list ends with the @username line (lifetime line removed, Dec 31)', () => {
  assert.match(APP, /'passCompareRedHot', 'passCompareUsername'\]\) \{/);
  assert.doesNotMatch(APP, /passCompareLifetime/);
});

test('The Red Table lettering is yellow (Dec 31)', () => {
  assert.match(CSS, /#lobby-table \.shuffled-play-wrap #btn-shuffled-play \{ background: #4a0d12; border-color: #d4483c; color: var\(--accent\); \}/);
});

test('Red Table info text is yellow; lobby board text is yellow and twice as big (Dec 31)', () => {
  assert.match(CSS, /#lobby-table #shuffled-play-explain \{ color: var\(--accent\); background: #4a0d12; border-color: #d4483c; \}/);
  assert.match(CSS, /#lobby-main #lobby-soon \.lobby-soon-list li \{\n  font-size: 1\.56rem;[^}]*color: var\(--accent\);/);
});

test('table redraws keep painted card images (no blank flash in Safari)', () => {
  assert.doesNotMatch(APP, /class="sg-face[^`]*decoding="async"/);
  assert.match(APP, /function reuseFaceImg\(el\)/);
  assert.match(APP, /el\.innerHTML = cardFaceHtml\(c, \{ mark: true \}\);\n  reuseFaceImg\(el\);/);
  assert.match(APP, /if \(dt\.dataset\.faceHtml !== faceKey\)/);
  assert.match(APP, /function facePaintKey\(html\)/);
});

test('desktop: the drawn card sits under the hand, towards the table (Dec 31)', () => {
  assert.match(CSS, /@media \(min-width: 760px\) and \(orientation: landscape\) \{\n  #hand > \.card\.drawn-locked,\n  #hand::after \{ left: 8px; right: auto; top: calc\(100% \+ 8px\); bottom: auto; \}/);
});

test('Oro felt shows the gold table logo and desktop piles stay centred', () => {
  const fs = require('fs');
  const css = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'style.css'), 'utf8');
  const svg = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'felt-mark-oro.svg'), 'utf8');
  assert.match(svg, /#DCA52E/i);
  assert.match(css, /body\.table-oro-felt #game > #table::before[^}]*url\(\/felt-mark-oro\.svg\)/);
  assert.match(css, /#center \.discard-tray \{\s*position: absolute; left: calc\(100% - 22px\)/);
});

test('every felt shows the brand mark except the Red Table, which prints its rules', () => {
  const css = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'style.css'), 'utf8');
  for (const f of ['green', 'rainbow', 'oro']) {
    assert.match(css, new RegExp('body\\.table-' + f + '-felt #game > #table::before \\{[^}]*url\\(/felt-mark-' + f + '\\.svg\\)'));
    assert.ok(fs.existsSync(require('path').join(__dirname, '..', 'public', 'felt-mark-' + f + '.svg')));
  }
  assert.doesNotMatch(css, /body\.table-red-hot #game > #table::before \{[^}]*felt-mark/);
  assert.match(css, /body\.table-red-hot #game > #table \.shuffled-felt-readout \{[^}]*rgba\(214, 222, 232, 0\.42\)/);
});

test('the start screen has no Shop button', () => {
  const css = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.match(css, /#lobby-enter #btn-shop \{ display: none !important; \}/);
});

test('the start screen heading is centred with the mark in its line', () => {
  const css = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.match(css, /#globby #title \{ text-align: center; \}/);
  assert.match(css, /#globby #title::before \{[^}]*brand-mark-yellow\.svg/);
});

test('the tagline breaks before the play-free sentence in EN and ES', () => {
  const app = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const re = /^(.*?)(?: \u2014 |: )(.*)$/;
  assert.deepStrictEqual('Gin Rummy\u2019s Spanish-deck cousin \u2014 play free in your browser'.match(re).slice(1), ['Gin Rummy\u2019s Spanish-deck cousin', 'play free in your browser']);
  assert.deepStrictEqual('El primo del Gin Rummy con baraja espa\u00f1ola: juega gratis'.match(re).slice(1), ['El primo del Gin Rummy con baraja espa\u00f1ola', 'juega gratis']);
  assert.match(app, /tagline\.append\(tagParts\[1\], document\.createElement\('br'\)/);
});
