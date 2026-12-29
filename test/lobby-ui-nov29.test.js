'use strict';
// Live waiting room, client side (Nov 29, 2026, Dannel). Source guards plus the
// pure helpers evaluated from the client; the real flow is a headless run
// (/workspace/lobby-shots).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const S = require('../public/sound.js');

const PUB = path.join(__dirname, '..', 'public');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');
const ROOM = HTML.slice(HTML.indexOf('<div id="room-info"'), HTML.indexOf('<!-- GAME -->'));

function table(lang) {
  const start = APP.indexOf(`  ${lang}: {`);
  const body = APP.slice(start, APP.indexOf('\n  },', start));
  return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
}

test('the waiting room has seat cards, ready, deck preview, tip and share', () => {
  for (const id of ['lobby-players', 'btn-ready', 'ready-count', 'deck-preview', 'tip-card', 'btn-copy-link', 'btn-share-link', 'lobby-toast', 'btn-room-sound']) {
    assert.ok(ROOM.includes(`id="${id}"`), `#${id} in the waiting room`);
  }
  assert.ok(!ROOM.includes('id="reaction-row"'), 'waiting screen has no reaction chips');
  assert.ok(!ROOM.includes('id="btn-share-room"'), 'duplicated Share room button is gone');
  assert.ok(!ROOM.includes('id="btn-copy-code"'), 'duplicated Copy button is gone');
});

test('waiting screen has no reaction chips', () => {
  assert.doesNotMatch(ROOM, /data-reaction=/);
  assert.doesNotMatch(ROOM, /id="reaction-row"/);
});

test('new strings exist in both languages and the Spanish has no accents', () => {
  const en = table('en'); const es = table('es');
  for (const k of ['shareRoom', 'copied', 'playerJoined', 'readyUp', 'imReady', 'readyCount', 'tipOfTheDay', 'tipNext', 'tipGame', 'tipLife', 'reactSlow']) {
    assert.ok(en.has(k), `en.${k}`); assert.ok(es.has(k), `es.${k}`);
    assert.doesNotMatch(es.get(k), /[áéíóúÁÉÍÓÚñÑ]/, `es.${k} has no accents`);
  }
  assert.strictEqual(en.get('playerJoined'), '{name} joined');
  assert.strictEqual(es.get('playerJoined'), '{name} se unio');
  assert.strictEqual(es.get('readyUp'), 'Listo');
});

test('join toast plays the soft chime through sound.js (mute respected there)', () => {
  assert.ok(S.NAMES.includes('chime'));
  assert.match(APP, /playSound\('chime'\)/);
  assert.strictEqual(S.play('chime'), false, 'no sound (and no error) before a tap creates the AudioContext');
});

test('kept Copy link and Share buttons copy or share the room link', () => {
  assert.match(APP, /\$\('btn-copy-link'\)\.onclick/);
  assert.match(APP, /navigator\.clipboard\.writeText\(url\)/);
  assert.match(APP, /\$\('btn-share-link'\)\.onclick/);
  assert.match(APP, /navigator\.share\(\{ title: 'Chinchon', url:/);
  assert.doesNotMatch(APP, /\$\('btn-share-room'\)/);
  assert.doesNotMatch(APP, /\$\('btn-copy-code'\)/);
});

test('tip of the day: picked by date, wraps, and stays hidden until approved', () => {
  const def = APP.match(/window\.__tipIndexFor = (.+);\n/);
  assert.ok(def);
  const pick = new Function(`return (${def[1]});`)();
  const a = pick(new Date(2026, 10, 29), 7); const b = pick(new Date(2026, 10, 30), 7);
  assert.ok(a >= 0 && a < 7);
  assert.strictEqual(b, (a + 1) % 7, 'the next day shows the next tip');
  assert.strictEqual(pick(new Date(2026, 10, 29, 23, 59), 7), a, 'same all day');
  assert.strictEqual(pick(new Date(), 0), 0);
  assert.match(APP, /j\.approved === true/, 'the tip card stays hidden until the tips are approved');
  const data = JSON.parse(fs.readFileSync(path.join(PUB, 'lobby-tips.json'), 'utf8'));
  assert.strictEqual(data.approved, false, 'tips are not approved yet');
  assert.ok(Array.isArray(data.tips));
  for (const tip of data.tips) {
    assert.ok(['game', 'life'].includes(tip.kind));
    assert.ok(tip.en && tip.es);
    assert.doesNotMatch(tip.es, /[áéíóúÁÉÍÓÚñÑ]/);
  }
});

test('waiting-room styles stay out of the game screen lock', () => {
  const start = CSS.indexOf('/* ---- Live waiting room (Nov 29, 2026');
  const block = CSS.slice(CSS.indexOf('*/', start) + 2);
  const end = block.indexOf('/* ---- Round table');
  const lobbyOnly = end === -1 ? block : block.slice(0, end);
  assert.doesNotMatch(lobbyOnly, /#game\b|#action-slot/);
});

test('Spanish waiting screen: no English left, deck label without accent (Nov 29, 2026)', () => {
  const en = table('en'); const es = table('es');
  const keys = [...new Set([...ROOM.matchAll(/data-i18n(?:-placeholder)?="(\w+)"/g)].map((m) => m[1]))];
  for (const k of keys) {
    assert.ok(es.has(k), `es.${k} missing: the Spanish waiting screen would show "${en.get(k)}"`);
  }
  assert.strictEqual(es.get('deckClassic'), 'Clasica');
  assert.strictEqual(es.get('waitingForMatch'), 'Esperando a que empiece la partida…');
  assert.strictEqual(es.get('shareCodeNote'), 'Envia este codigo a los demas jugadores para que se unan.');
  // The countdown line goes through t(), never a hard-coded English string.
  const watch = APP.slice(APP.indexOf('async function watchRoom()'), APP.indexOf('async function watchRoom()') + 2500);
  assert.doesNotMatch(watch, /`Match starts in|'Waiting for the match to start/);
  assert.match(watch, /t\('waitingForMatch'\)/);
});
