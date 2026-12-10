// Dec 9, 2026 (Dannel): CHINCHON title in Jost; stock count box at half size.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const tail = css.slice(css.indexOf('/* Dec 9, 2026 (Dannel): the CHINCHON title in Jost'));

test('the CHINCHON title uses Jost 700', () => {
  assert.match(tail, /#title \{ font-family: "Jost", sans-serif; font-weight: 700; \}/);
});

test('the table stock count is half its old size', () => {
  const rule = tail.match(/#center \.stock-count\s*\{([^}]*)\}/)[1];
  assert.match(rule, /font-size:\s*calc\(var\(--pc-h\) \* 0\.15\)/, 'was 0.3');
  assert.match(rule, /min-width:\s*calc\(var\(--pc-h\) \* 0\.23\)/, 'was 0.46');
});
