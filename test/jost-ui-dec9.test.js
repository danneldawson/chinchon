// Dec 9, 2026 (Dannel): UI text in self-hosted Jost Bold; card faces, the
// CHINCHON wordmark and the h1 headings keep their fonts. No Futura.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const pub = (f) => path.join(__dirname, '..', 'public', f);
const css = fs.readFileSync(pub('style.css'), 'utf8');
const html = fs.readFileSync(pub('index.html'), 'utf8');

test('Jost is self-hosted as one woff2 with font-display swap, plus its OFL licence', () => {
  const face = css.match(/@font-face\s*\{[^}]*font-family:\s*"Jost"[^}]*\}/);
  assert.ok(face, 'Jost @font-face');
  assert.match(face[0], /url\("\/fonts\/jost-700-latin\.woff2"\)/);
  assert.match(face[0], /font-display:\s*swap/);
  assert.match(face[0], /font-weight:\s*700/);
  const woff = fs.readFileSync(pub('fonts/jost-700-latin.woff2'));
  assert.equal(woff.subarray(0, 4).toString('latin1'), 'wOF2');
  assert.ok(woff.length < 20000, 'subset stays small');
  assert.match(fs.readFileSync(pub('fonts/OFL-Jost.txt'), 'utf8'), /SIL Open Font License/);
  assert.match(html, /rel="preload" href="\/fonts\/jost-700-latin\.woff2" as="font" type="font\/woff2" crossorigin/);
});

test('UI text uses Jost 700; h1 headings and card faces keep their own fonts', () => {
  const tail = css.slice(css.indexOf('/* UI font (Dec 9, 2026'));
  const ui = tail.match(/html, body, button, input, select, textarea, h2, h3\s*\{([^}]*)\}/);
  assert.ok(ui, 'UI rule');
  assert.match(ui[1], /font-family:\s*"Jost", sans-serif/);
  assert.match(ui[1], /font-weight:\s*700/);
  assert.doesNotMatch(ui[0], /\bh1\b/);
  assert.match(tail, /\.card, \.discard-top, \.fly-card, \.tray-card, \.fm-card\s*\{[^}]*-apple-system/);
  assert.match(css, /h1, h2 \{ font-family: "Chinchon Display"/);
  assert.match(css, /font-family: "Chinchon Numerals", -apple-system/);
});

test('no Futura anywhere', () => {
  assert.doesNotMatch(css + html, /futura/i);
});
