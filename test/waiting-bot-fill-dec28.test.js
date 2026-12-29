'use strict';

// R65 (Dec 28, 2026, Dannel): if nobody joins a hosted room before the R40
// 60s countdown ends, seat one default bot (Wanape.Bot, the free Play solo
// bot) and start the match in the room's chosen mode and deck. A human who
// joins before expiry still plays humans-only. The host is not sent back
// to the lobby.

process.env.CHINCHON_COINS = 'off';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const ROOM = HTML.slice(HTML.indexOf('<div id="room-info"'), HTML.indexOf('<!-- GAME -->'));

function table(lang) {
  const start = APP.indexOf(`  ${lang}: {`);
  const body = APP.slice(start, APP.indexOf('\n  },', start));
  return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
}

async function expireAndPoll(base, created) {
  const room = rooms.get(created.code);
  assert.ok(room && room.pending, 'room is waiting on the countdown');
  room.pending.until = Date.now() - 1;
  return H.api(base, 'GET', `/api/state?code=${created.code}&seat=${created.seatId}`);
}

test('R65: host alone at expiry gets one Wanape.Bot and the match starts', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const created = (await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Hosty', countdownMs: 60000, deck: 'classic', gameMode: 'classic',
  })).json;
  const before = rooms.get(created.code);
  assert.strictEqual(before.players.length, 1);
  assert.ok(before.players.every((p) => !p.isBot));

  const st = await expireAndPoll(base, created);
  assert.strictEqual(st.status, 200, JSON.stringify(st.json));
  assert.ok(!st.json.gone, 'no return-to-lobby event');
  assert.strictEqual(st.json.started, true);
  assert.ok(st.json.yourHand && st.json.yourHand.length >= 7, 'host is dealt a hand');

  const room = rooms.get(created.code);
  assert.ok(room, 'room stays open');
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.gameMode, 'classic');
  assert.strictEqual(room.cardDeck, 'classic');
  assert.strictEqual(room.players.length, 2);
  assert.strictEqual(room.players.filter((p) => !p.isBot).length, 1);
  const bot = room.players.find((p) => p.isBot);
  assert.strictEqual(bot.name, 'Wanape.Bot');
  assert.strictEqual(bot.bot && bot.bot.beginner, true);
  rooms.clear();
}));

test('R65: a human joining before expiry starts humans-only, with no bot', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const created = (await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Hosty', countdownMs: 60000,
  })).json;
  const joined = await H.api(base, 'POST', '/api/room/join', { code: created.code, name: 'Berto' });
  assert.strictEqual(joined.status, 200, JSON.stringify(joined.json));

  const st = await expireAndPoll(base, created);
  assert.strictEqual(st.status, 200);
  assert.ok(!st.json.gone);
  assert.strictEqual(st.json.started, true);

  const room = rooms.get(created.code);
  assert.strictEqual(room.players.length, 2);
  assert.ok(room.players.every((p) => !p.isBot), 'no bot when a real player joined');
  rooms.clear();
}));

test('R65: bot fill keeps the room game mode and deals a started match', () => {
  rooms.clear();
  for (const gameMode of ['classic', 'minus10', 'chinchon', 'oneKillerRound', 'smokingBreak']) {
    const room = _internals.createRoom({
      mode: 'multi', name: 'Modeh', countdownMs: 60000, gameMode, deck: 'classic',
    });
    room.pending.until = Date.now() - 1;
    const view = _internals.serialize(room, room.players[0].id);
    assert.ok(!view.gone, `${gameMode} does not bounce to lobby`);
    assert.strictEqual(room.started, true, `${gameMode} started`);
    assert.strictEqual(room.gameMode, gameMode, `${gameMode} stays the room mode`);
    assert.strictEqual(room.match.gameMode, gameMode);
    assert.strictEqual(room.players.filter((p) => p.isBot).length, 1, `${gameMode} gets one bot`);
    assert.strictEqual(room.players.find((p) => p.isBot).name, 'Wanape.Bot');
    rooms.delete(room.code);
  }
  rooms.clear();
});

test('R65: crash-rejoin still reclaims the host seat after the bot fill', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const created = (await H.api(base, 'POST', '/api/room/new', {
    mode: 'multi', name: 'Crashy', countdownMs: 60000,
  })).json;
  const started = await expireAndPoll(base, created);
  assert.strictEqual(started.json.started, true);
  const token = started.json.sessionToken;
  const hand = (started.json.yourHand || []).map((c) => c.id).sort().join(',');
  const room = rooms.get(created.code);
  room.players[0].lastSeen = Date.now() - 5000;

  const reclaim = await H.api(base, 'POST', '/api/room/reclaim', {
    code: created.code, seatId: created.seatId, token,
  });
  assert.strictEqual(reclaim.status, 200, JSON.stringify(reclaim.json));
  assert.strictEqual(reclaim.json.seatId, created.seatId);
  const after = (await H.api(base, 'GET', `/api/state?code=${created.code}&seat=${created.seatId}`)).json;
  assert.strictEqual((after.yourHand || []).map((c) => c.id).sort().join(','), hand, 'same hand');
  assert.strictEqual(after.spectator, false);
  rooms.clear();
}));

test('R65: waiting copy tells the host a bot will join, in EN and ES', () => {
  const en = table('en');
  const es = table('es');
  assert.strictEqual(en.get('waitForPlayer'), 'No one yet? A bot will join when the timer ends.');
  assert.strictEqual(es.get('waitForPlayer'), '¿Nadie todavía? Un bot se unirá cuando acabe el tiempo.');
  assert.match(es.get('waitForPlayer'), /^¿/);
  assert.match(es.get('waitForPlayer'), /todavía/);
  assert.match(es.get('waitForPlayer'), /unirá/);
  assert.match(APP, /t\('waitForPlayer'\)/);
});

test('waiting screen has a single copy/share pair and no reaction chips', () => {
  assert.strictEqual((ROOM.match(/id="btn-copy-link"/g) || []).length, 1);
  assert.strictEqual((ROOM.match(/id="btn-share-link"/g) || []).length, 1);
  assert.doesNotMatch(ROOM, /id="btn-copy-code"/);
  assert.doesNotMatch(ROOM, /id="btn-share-room"/);
  assert.doesNotMatch(ROOM, /id="reaction-row"/);
  assert.doesNotMatch(ROOM, /data-reaction=/);
  assert.doesNotMatch(ROOM, /Vamos!|Suerte|Ole/);
  assert.match(ROOM, /id="share-link-row"/);
  assert.match(APP, /window\.__roomLinkFor\(location\.origin/);
  assert.match(APP, /\$\('btn-copy-link'\)\.onclick/);
  assert.match(APP, /\$\('btn-share-link'\)\.onclick/);
  assert.strictEqual(table('en').get('copyLink'), 'Copy link');
  assert.strictEqual(table('es').get('copyLink'), 'Copiar enlace');
  assert.strictEqual(table('en').get('share'), 'Share');
  assert.strictEqual(table('es').get('share'), 'Compartir');
});

test('R65: internals fill uses the free solo default bot, not a family bot', () => {
  const room = _internals.createRoom({ mode: 'multi', name: 'SoloBot', countdownMs: 60000, gameMode: 'minus10' });
  room.pending.until = Date.now() - 1;
  const view = _internals.serialize(room, room.players[0].id);
  assert.ok(!view.gone);
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.gameMode, 'minus10');
  assert.deepStrictEqual(room.players.filter((p) => p.isBot).map((p) => p.name), ['Wanape.Bot']);
  rooms.delete(room.code);
});
