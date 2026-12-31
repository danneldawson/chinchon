// Dec 9, 2026 (Dannel): the lobby button says just "Multiplayer" / "Multijugador".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('Multiplayer button label is short in both languages', () => {
  assert.match(js, /createRoomBtn: 'Multiplayer',/);
  assert.match(js, /createRoomBtn: 'Multijugador',/);
  assert.match(html, /id="btn-go-create" class="outline"><span class="mode-name" data-i18n="createRoomBtn">Multiplayer<\/span>/);
  assert.doesNotMatch(js + html, /Sala multijugador|Multiplayer room'/);
});

test('Multiplayer button does not shrink below its one-word label', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.match(css, /#lobby-main #btn-go-create \{ flex-shrink: 0; \}/);
});
