// Dec 9, 2026 (Dannel): UI text in self-hosted Baloo 2 ExtraBold (replaced
// Baloo 2); card faces and the h1 headings keep their fonts. No Futura.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const pub = (f) => path.join(__dirname, '..', 'public', f);
const css = fs.readFileSync(pub('style.css'), 'utf8');
const html = fs.readFileSync(pub('index.html'), 'utf8');

test('Baloo 2 is self-hosted as one woff2 with font-display swap, plus its OFL licence', () => {
  const face = css.match(/@font-face\s*\{[^}]*font-family:\s*"Baloo 2"[^}]*\}/);
  assert.ok(face, 'Baloo 2 @font-face');
  assert.match(face[0], /url\("\/fonts\/baloo2-800-latin\.woff2"\)/);
  assert.match(face[0], /font-display:\s*swap/);
  assert.match(face[0], /font-weight:\s*800/);
  const woff = fs.readFileSync(pub('fonts/baloo2-800-latin.woff2'));
  assert.equal(woff.subarray(0, 4).toString('latin1'), 'wOF2');
  assert.ok(woff.length < 20000, 'subset stays small');
  assert.match(fs.readFileSync(pub('fonts/OFL-Baloo2.txt'), 'utf8'), /SIL Open Font License/);
  assert.match(html, /rel="preload" href="\/fonts\/baloo2-800-latin\.woff2" as="font" type="font\/woff2" crossorigin/);
});

test('UI text uses Baloo 2 800; h1 headings and card faces keep their own fonts', () => {
  const tail = css.slice(css.indexOf('/* UI font (Dec 9, 2026'));
  assert.doesNotMatch(css, /"Jost"/, 'Jost fully removed');
  const ui = tail.match(/html, body, button, input, select, textarea, h2, h3\s*\{([^}]*)\}/);
  assert.ok(ui, 'UI rule');
  assert.match(ui[1], /font-family:\s*"Baloo 2", sans-serif/);
  assert.match(ui[1], /font-weight:\s*800/);
  assert.doesNotMatch(ui[0], /\bh1\b/);
  assert.match(tail, /\.card, \.discard-top, \.fly-card, \.tray-card, \.fm-card\s*\{[^}]*-apple-system/);
  assert.match(css, /h1, h2 \{ font-family: "Chinchon Display"/);
  assert.match(css, /font-family: "Chinchon Numerals", -apple-system/);
});

test('no Futura anywhere', () => {
  assert.doesNotMatch(css + html, /futura/i);
});

test('Baloo 2 layout fixes: text line height and the yellow mark spanning the caps', () => {
  const tail = css.slice(css.indexOf('/* UI font (Dec 9, 2026'));
  assert.match(tail, /html, body \{ line-height: 1\.15; \}/);
  assert.match(tail, /button, input, select, textarea \{ line-height: 1\.2; \}/);
  assert.match(tail, /\.brand-mark-yellow \{ height: 0\.65em; margin-top: 0\.2em; \}/);
});

test('LOBBY heading uses Baloo 2 800', () => {
  const tail = css.slice(css.indexOf('/* UI font (Dec 9, 2026'));
  assert.match(tail, /#lobby-title \{ font-family: "Baloo 2", sans-serif; font-weight: 800; \}/);
});

// Dec 12, 2026 (Dannel): "Fix the how to play sentence into the same font like
// the rest of the game." This replaces the Dec 9 choice to keep How to play in
// Chinchon Display.
test('How to play / Como jugar heading uses the UI font (Baloo 2 800)', () => {
  assert.match(css, /#gameplay-title \{ font-family: "Baloo 2", sans-serif; font-weight: 800; \}/);
  assert.match(html, /<h1 id="gameplay-title" data-i18n="rulesTitle">/);
  // No later rule puts the serif display font back on the rules heading.
  const after = css.slice(css.indexOf('#gameplay-title {'));
  assert.doesNotMatch(after, /#gameplay-title[^{]*\{[^}]*Chinchon Display/);
});
