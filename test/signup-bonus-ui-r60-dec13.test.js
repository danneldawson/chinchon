'use strict';
// R60 (Dec 13, 2026): the welcome coins note by the coin button and in the
// shop Coins tab, EN/ES, hidden when there are no welcome coins.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('R60 UI: note text in English and Spanish (no accents, ñ kept), placeholders for the note', () => {
  const app = read('public/app.js');
  assert.ok(app.includes("welcomeCoinsNote: 'Includes {n} welcome coins (not for tournaments)'"));
  assert.ok(app.includes("welcomeCoinsNote: 'Incluye {n} monedas de bienvenida (no validas para torneos)'"));
  assert.ok(app.includes("'shopType_bonus': 'Welcome coins'"));
  const html = read('public/index.html');
  assert.match(html, /id="lobby-coin-bonus" class="coin-bonus-note hidden"/);
  assert.match(html, /id="coin-bonus-note" class="coin-bonus-note hidden"/);
  assert.match(app, /shop-coin-bonus/);
  assert.match(app, /c\.bonusCoins/);
  // Note only when signed in, coins on, and some welcome coins left.
  assert.match(app, /const bonus = on && state\.account && c\.signedIn \? Math\.max\(0, Number\(c\.bonusCoins\) \|\| 0\) : 0;/);
});
