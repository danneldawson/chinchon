'use strict';
// Nov 29, 2026 (Dannel): names are plain letters and digits only, and nobody
// but a bot may carry a bot's name (with or without "Bot", any case/accents).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { FAMILY_BOTS, BOT_BASE_NAMES, isBotName } = require('../src/family-bots');
const { checkPlayerName, filterNameInput, NAME_MSGS } = require('../src/player-names');
const { createServer, rooms, _internals } = require('../server');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('the reserved list is every bot the server seats (11 family bots plus ChinOne)', () => {
  assert.deepStrictEqual([...BOT_BASE_NAMES], ['Sunilde', 'Grisel', 'Flor', 'Clavillazo', 'Yoya', 'Ernesto', 'Barrabah', 'Tibursio', 'Chon', 'Matea', 'AnaLorena', 'ChinOne']);
  assert.strictEqual(_internals.FAMILY_BOTS, FAMILY_BOTS, 'server and name check share one roster');
  for (const b of FAMILY_BOTS) assert.match(b.name, /^[A-Za-z]+\.Bot$/);
});

test('a bot name is caught with or without Bot, any case, accents or punctuation', () => {
  for (const n of ['grisel', 'Grisel', 'GRISEL', 'Grisel Bot', 'Grisel.Bot', 'GriselBot', 'grisel-bot', 'Grisél', 'Chon', 'chonbot', 'Matea', 'TIBURSIO', 'Barrabáh']) {
    assert.ok(isBotName(n), n);
  }
  for (const n of ['Griselda', 'Florencia', 'Chona', 'Ana', 'Bot', 'Dannel', 'Lorena']) assert.ok(!isBotName(n), n);
  for (const b of BOT_BASE_NAMES) assert.strictEqual(checkPlayerName(b).error, 'name-bot', b);
});

test('names: letters, n-tilde, digits and single spaces; accents folded; 3-14 (R59, Dec 13, 2026)', () => {
  assert.deepStrictEqual(checkPlayerName('Dannel'), { name: 'Dannel' });
  assert.deepStrictEqual(checkPlayerName('  Pepe2 '), { name: 'Pepe2' }, 'outer spaces trimmed');
  assert.strictEqual(checkPlayerName('Grisel Bot').error, 'name-bot', 'the bot message wins over the character one');
  // R59: accents on vowels fold, n-tilde and single spaces are allowed.
  assert.deepStrictEqual(checkPlayerName('José'), { name: 'Jose' });
  assert.deepStrictEqual(checkPlayerName('Peña'), { name: 'Peña' });
  assert.deepStrictEqual(checkPlayerName('Ana Maria'), { name: 'Ana Maria' });
  for (const n of ['a.b.c', 'Dan!', 'x_y', 'Ana-Lu']) assert.strictEqual(checkPlayerName(n).error, 'name-chars', n);
  assert.strictEqual(checkPlayerName('Al').error, 'name-short');
  assert.strictEqual(checkPlayerName('A'.repeat(15)).error, 'name-long');
  assert.strictEqual(checkPlayerName('Al', { length: false }).name, 'Al');
  assert.strictEqual(filterNameInput('José María!'), 'Jose Maria!');
  assert.strictEqual(filterNameInput('Peña_99.'), 'Peña_99.');
  for (const [k, m] of Object.entries(NAME_MSGS)) {
    assert.ok(m.en && m.es, k);
    assert.doesNotMatch(m.es, /[áéíóúüñÁÉÍÓÚÜÑ¿¡]/, `es ${k} has no accents`);
  }
  assert.strictEqual(NAME_MSGS['name-bot'].en, 'That name belongs to a bot. Pick another.');
  assert.strictEqual(NAME_MSGS['name-bot'].es, 'Ese nombre es de un bot. Elige otro.');
});

function api(base, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const url = new URL(base + p);
    const req = http.request({ method, hostname: url.hostname, port: url.port, path: url.pathname, headers: data ? { 'Content-Type': 'application/json' } : {} }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString() || 'null') }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('guest flows refuse bot names and names with symbols, accents folded (R59)', async () => {
  rooms.clear();
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const name of ['grisel', 'Grisel Bot', 'Grisél', 'Flor.Bot']) {
      const r = await api(base, 'POST', '/api/lobby/enter', { name, build: 'x' });
      assert.strictEqual(r.status, 400, name);
      assert.strictEqual(r.json.code, 'name-bot', name);
      assert.ok(r.json.message.en && r.json.message.es);
    }
    assert.strictEqual((await api(base, 'POST', '/api/lobby/enter', { name: 'Grisel', build: 'x' })).json.message.es, 'Ese nombre es de un bot. Elige otro.');
    const accented = await api(base, 'POST', '/api/lobby/enter', { name: 'José', build: 'x' });
    assert.strictEqual(accented.status, 200);
    assert.strictEqual(accented.json.name, 'Jose');
    const dotted = await api(base, 'POST', '/api/lobby/enter', { name: 'Jo.se', build: 'x' });
    assert.strictEqual(dotted.json.code, 'name-chars');
    assert.strictEqual(dotted.json.message.es, 'Usa solo letras, numeros y espacios.');
    assert.strictEqual((await api(base, 'POST', '/api/lobby/enter', { name: 'Ana Maria', build: 'x' })).status, 200);
    assert.strictEqual((await api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Matea' })).json.code, 'name-bot');
    assert.strictEqual((await api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Pe.ña' })).json.code, 'name-chars');
    const made = await api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Hosty', visibility: 'private' });
    assert.strictEqual(made.status, 200);
    const code = made.json.code;
    assert.strictEqual((await api(base, 'POST', '/api/room/join', { code, name: 'chon bot' })).json.code, 'name-bot');
    assert.strictEqual((await api(base, 'POST', '/api/room/join', { code, name: 'Zo!e' })).json.code, 'name-chars');
    assert.strictEqual((await api(base, 'POST', '/api/room/join', { code, name: 'Pepe' })).status, 200, 'a plain name still joins');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('the name fields filter as you type, and server name errors show in the player language', () => {
  assert.match(APP, /function filterNameField\(/);
  assert.match(APP, /\$\('lobby-name'\)\.addEventListener\('input', filterNameField\)/);
  assert.match(APP, /\$\('auth-name-input'\)\.addEventListener\('input', filterNameField\)/);
  assert.match(APP, /function serverMsg\(/);
});
