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

test('the reserved list is every bot the server seats (10 family bots, Grisel included)', () => {
  assert.deepStrictEqual([...BOT_BASE_NAMES], ['Sunilde', 'Grisel', 'Flor', 'Clavillazo', 'Yoya', 'Ernesto', 'Barrabah', 'Tibursio', 'Chon', 'Matea']);
  assert.strictEqual(_internals.FAMILY_BOTS, FAMILY_BOTS, 'server and name check share one roster');
  for (const b of FAMILY_BOTS) assert.match(b.name, /^[A-Za-z]+\.Bot$/);
});

test('a bot name is caught with or without Bot, any case, accents or punctuation', () => {
  for (const n of ['grisel', 'Grisel', 'GRISEL', 'Grisel Bot', 'Grisel.Bot', 'GriselBot', 'grisel-bot', 'Grisél', 'Chon', 'chonbot', 'Matea', 'TIBURSIO', 'Barrabáh']) {
    assert.ok(isBotName(n), n);
  }
  for (const n of ['Griselda', 'Florencia', 'Chona', 'Ana', 'Bot', 'Dannel']) assert.ok(!isBotName(n), n);
  for (const b of BOT_BASE_NAMES) assert.strictEqual(checkPlayerName(b).error, 'name-bot', b);
});

test('names: only A-Z a-z 0-9, no spaces, accents, dots or symbols; 3-14', () => {
  assert.deepStrictEqual(checkPlayerName('Dannel'), { name: 'Dannel' });
  assert.deepStrictEqual(checkPlayerName('  Pepe2 '), { name: 'Pepe2' }, 'outer spaces trimmed');
  assert.strictEqual(checkPlayerName('Grisel Bot').error, 'name-bot', 'the bot message wins over the character one');
  for (const n of ['José', 'Peña', 'Müller', 'Ana Maria', 'a.b.c', 'Dan!', 'x_y', 'Zoë', 'Ana-Lu']) assert.strictEqual(checkPlayerName(n).error, 'name-chars', n);
  assert.strictEqual(checkPlayerName('Al').error, 'name-short');
  assert.strictEqual(checkPlayerName('A'.repeat(15)).error, 'name-long');
  assert.strictEqual(checkPlayerName('Al', { length: false }).name, 'Al');
  assert.strictEqual(filterNameInput('José María!'), 'JoseMaria');
  assert.strictEqual(filterNameInput('Peña_99.'), 'Pena99');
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

test('guest flows refuse bot names and accented or spaced names with an en/es message', async () => {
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
    assert.strictEqual(accented.json.code, 'name-chars');
    assert.strictEqual(accented.json.message.es, 'Usa solo letras y numeros (sin espacios, acentos ni simbolos).');
    assert.strictEqual((await api(base, 'POST', '/api/lobby/enter', { name: 'Ana Maria', build: 'x' })).json.code, 'name-chars');
    assert.strictEqual((await api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Matea' })).json.code, 'name-bot');
    assert.strictEqual((await api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Peña' })).json.code, 'name-chars');
    const made = await api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Hosty', visibility: 'private' });
    assert.strictEqual(made.status, 200);
    const code = made.json.code;
    assert.strictEqual((await api(base, 'POST', '/api/room/join', { code, name: 'chon bot' })).json.code, 'name-bot');
    assert.strictEqual((await api(base, 'POST', '/api/room/join', { code, name: 'Zoë' })).json.code, 'name-chars');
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
