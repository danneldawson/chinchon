// Landing page = title, tagline, language buttons, name input and ONE
// "Join lobby" button. Solo / multiplayer choices live in the lobby. The manual
// Rejoin box (room code + Rejoin button) was removed from the game entirely.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const pub = path.join(__dirname, '..', 'public');
const js = fs.readFileSync(path.join(pub, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const section = (startId, endId) => {
  const a = html.indexOf(`id="${startId}"`);
  const b = html.indexOf(`id="${endId}"`);
  assert.ok(a >= 0 && b > a, `${startId} before ${endId}`);
  return html.slice(a, b);
};

test('landing has Join lobby and Play Now as a Guest (no Solo button), plus the guided tutorial button (Dec 13, 2026)', () => {
  const landing = section('lobby-enter', 'lobby-main');
  assert.match(landing, /id="btn-go-lobby"[^>]*data-i18n="joinLobby"/);
  assert.match(landing, /id="btn-play-guest"[^>]*data-i18n="playNowGuest"/);
  assert.ok(!html.includes('id="btn-solo-play"'), 'btn-solo-play removed');
  assert.ok(!js.includes('btn-solo-play'), 'no JS reference to btn-solo-play');
  assert.match(js, /joinLobby: 'Join lobby'/);
  assert.match(js, /joinLobby: 'Entrar a la sala'/);
  assert.match(js, /\$\('btn-go-lobby'\)\.onclick = landingGo;/);
});

test('lobby offers Play solo, Multiplayer room and Join room', () => {
  const lobby = html.slice(html.indexOf('id="lobby-main"'));
  for (const id of ['btn-gameplay', 'btn-go-create', 'btn-go-join', 'join-code', 'btn-join']) {
    assert.ok(lobby.includes(`id="${id}"`), `${id} in the lobby screen`);
  }
  // Join room (enter a friend's code) is still wired.
  assert.match(js, /\$\('btn-join'\)\.onclick = \(\) => \{[\s\S]{0,200}joinByCode\(code\)/);
  // Play solo opens a deck picker, then Start begins the solo game.
  assert.match(js, /\$\('btn-gameplay'\)\.onclick = \(\) => \{[^}]*showSoloPane\(\)/);
  assert.match(js, /createRoom\('private', parseInt\(\(\$\('solo-bots'\) \|\| \{\}\)\.value, 10\) \|\| 1, 'solo', deck\)/);
  assert.ok(html.includes('id="deck-picker-solo"'), 'solo pane has a deck picker');
  assert.ok(html.includes('id="btn-solo-start"'), 'solo pane has a start button');
});

test('manual Rejoin UI is gone everywhere (HTML and JS)', () => {
  for (const id of ['rejoin-row', 'rejoin-code', 'btn-rejoin', 'rejoin-msg']) {
    assert.ok(!html.includes(`id="${id}"`), `${id} removed from index.html`);
    assert.ok(!js.includes(`'${id}'`), `no app.js reference to ${id}`);
  }
});
