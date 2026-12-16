'use strict';
// Dec 9, 2026 (Dannel): "above or under peoples name should state their level".
// A signed-in player's level is served on their seat. Guests get null.
// Dec 16, 2026: a family bot shows its own level; ChinOne stays null.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { rooms, _internals } = require('../server');
const { createRoom, serialize, accounts } = _internals;

test('signed-in seats carry their level; family bots carry theirs; guests and ChinOne carry none', () => {
  const room = createRoom({ mode: 'solo', name: 'Leveller', family: true });
  const free = createRoom({ mode: 'solo', name: 'Leveller', family: false });
  const realLevelOf = accounts.levelOf;
  accounts.levelOf = (id) => (id === 'acct-dec9' ? 4 : realLevelOf(id));
  try {
    room.players[0].accountId = 'acct-dec9';
    const v = serialize(room, room.players[0].id);
    const me = v.opponents.find((o) => o.isYou);
    assert.strictEqual(me.level, 4);
    for (const o of v.opponents.filter((x) => !x.isYou)) {
      assert.strictEqual(o.family, true, o.name);
      assert.strictEqual(typeof o.level, 'number', `${o.name} shows a level`);
    }
    delete room.players[0].accountId;
    const guest = serialize(room, room.players[0].id).opponents.find((o) => o.isYou);
    assert.strictEqual(guest.level, null);
    const chin = serialize(free, free.players[0].id).opponents.find((o) => !o.isYou);
    assert.strictEqual(chin.name, 'ChinOne.Bot');
    assert.strictEqual(chin.level, null, 'ChinOne never shows a level');
    assert.strictEqual(chin.family, false);
  } finally {
    accounts.levelOf = realLevelOf;
    rooms.delete(room.code);
    rooms.delete(free.code);
  }
});

test('the table draws the level tag under names', () => {
  const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  assert.match(app, /seatLevelHtml\(o, 'div'\)/);
  assert.match(html, /id="me-seat-level" class="seat-level hidden"/);
});

test('brand mark placements: felt print, round end, game over and link preview', () => {
  const css = fs.readFileSync(path.join(__dirname, '../public/style.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const felt = fs.readFileSync(path.join(__dirname, '../public/felt-mark.svg'), 'utf8');
  assert.match(css, /url\(\/felt-mark\.svg\)/);
  assert.match(felt, /#23558c/);
  assert.ok(!/#(?!23558c)[0-9a-f]{6}/i.test(felt), 'felt print uses only the felt mid');
  assert.match(html, /class="brand-mark-line"[^]*?<h3 id="re-title">/);
  assert.match(html, /class="brand-mark-line"[^]*?<h2 id="go-title">/);
  assert.match(html, /property="og:image" content="https:\/\/playchinchon\.com\/og-image\.jpg"/);
  assert.ok(fs.statSync(path.join(__dirname, '../public/og-image.jpg')).size < 100000);
});
