'use strict';
// Dec 14, 2026 (Dannel): typing the code of a solo game, or of a game already
// under way, explains why in English and Spanish instead of a bare English line.
const { test } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createServer } = require('../server');

function req(port, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ method, host: '127.0.0.1', port, path: p, headers: { 'Content-Type': 'application/json' } }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => resolve({ status: res.statusCode, body: buf ? JSON.parse(buf) : null }));
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

test('joining a solo game by its code is refused as private, in EN and ES', async () => {
  const server = createServer(); await new Promise((r) => server.listen(0, r)); const { port } = server.address();
  try {
    const tok = (await req(port, 'POST', '/api/lobby/enter', { name: 'Soloist' })).body.token;
    const solo = (await req(port, 'POST', '/api/room/new', { mode: 'solo', name: 'Soloist', lobbyToken: tok })).body;
    assert.ok(solo.code, 'solo room made');
    const x = await req(port, 'POST', '/api/room/join', { code: solo.code, name: 'Stranger' });
    assert.equal(x.status, 400);
    assert.equal(x.body.code, 'solo-private');
    assert.equal(x.body.message.en, 'This is a private solo game. You cannot join it.');
    assert.equal(x.body.message.es, 'Esta es una partida privada en solitario. No puedes unirte.');
    assert.doesNotMatch(x.body.message.es, /[áéíóú]/);
  } finally { await new Promise((r) => server.close(r)); }
});

test('joining a started multiplayer game says it has started, in EN and ES', async () => {
  const server = createServer(); await new Promise((r) => server.listen(0, r)); const { port } = server.address();
  try {
    const tok = async (name) => (await req(port, 'POST', '/api/lobby/enter', { name })).body.token;
    const tH = await tok('Hosty'); const tA = await tok('Ana');
    const created = (await req(port, 'POST', '/api/room/new', { mode: 'multi', name: 'Hosty', lobbyToken: tH })).body;
    await req(port, 'POST', '/api/room/join', { code: created.code, name: 'Ana', lobbyToken: tA });
    await req(port, 'POST', '/api/room/start', { code: created.code, seat: created.seatId });
    const x = await req(port, 'POST', '/api/room/join', { code: created.code, name: 'Zed' });
    assert.equal(x.status, 400);
    assert.equal(x.body.error, 'game already started');
    assert.deepStrictEqual(x.body.message, { en: 'This game has already started.', es: 'Esta partida ya ha empezado.' });
  } finally { await new Promise((r) => server.close(r)); }
});
