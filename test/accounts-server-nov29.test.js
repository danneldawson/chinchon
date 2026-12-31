'use strict';
// Nov 29, 2026 (Dannel): email sign-in and XP, wired into the server.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const L = require('../src/layoff-interactive');
const { createServer, rooms, _internals } = require('../server');
const { accounts, mailer, createRoom, serialize, finishLayoff, SESSION_COOKIE } = _internals;

function api(base, method, p, body, cookie) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const url = new URL(base + p);
    const headers = {};
    if (data) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const req = http.request({ method, hostname: url.hostname, port: url.port, path: url.pathname + url.search, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString()); } catch { /* not json */ }
        resolve({ status: res.statusCode, json, setCookie: res.headers['set-cookie'] || [] });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
async function withServer(fn) {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  try { return await fn(`http://127.0.0.1:${server.address().port}`); } finally { await new Promise((r) => server.close(r)); }
}
const lastCode = (email) => [...mailer.outbox].reverse().find((m) => m.to === email).code;
// Sign up through the real endpoints; returns the cookie header.
async function signUp(base, email, name) {
  assert.strictEqual((await api(base, 'POST', '/api/auth/request', { email })).status, 200);
  const v = await api(base, 'POST', '/api/auth/verify', { email, code: lastCode(email) });
  assert.strictEqual(v.status, 200, JSON.stringify(v.json));
  const cookie = v.setCookie[0].split(';')[0];
  if (name) assert.strictEqual((await api(base, 'POST', '/api/auth/name', { name, confirm: true, dateOfBirth: '1990-01-15' }, cookie)).status, 200);
  return cookie;
}

test('HTTP sign-in: code by email (never in the response), HttpOnly cookie, name with confirm, then signed in', () => withServer(async (base) => {
  assert.strictEqual(mailer.name, 'console', 'no provider configured in tests: console fallback');
  const req1 = await api(base, 'POST', '/api/auth/request', { email: 'Ana@Example.com', locale: 'es' });
  assert.strictEqual(req1.status, 200);
  assert.strictEqual(mailer.outbox[mailer.outbox.length - 1].to, 'ana@example.com');
  assert.ok(!JSON.stringify(req1.json).includes(lastCode('ana@example.com')), 'the code is not sent back to the browser');
  assert.strictEqual((await api(base, 'POST', '/api/auth/request', { email: 'ana@example.com' })).status, 429, 'rate limited');
  assert.strictEqual((await api(base, 'POST', '/api/auth/request', { email: 'nope' })).status, 400);

  const wrong = await api(base, 'POST', '/api/auth/verify', { email: 'ana@example.com', code: '000000' });
  assert.strictEqual(wrong.json.error, 'wrong-code');
  const v = await api(base, 'POST', '/api/auth/verify', { email: 'ana@example.com', code: lastCode('ana@example.com') });
  assert.strictEqual(v.status, 200);
  assert.strictEqual(v.json.needsName, true);
  assert.match(v.setCookie[0], new RegExp(`^${SESSION_COOKIE}=`));
  assert.match(v.setCookie[0], /HttpOnly/);
  assert.match(v.setCookie[0], /SameSite=Lax/);
  const cookie = v.setCookie[0].split(';')[0];

  assert.deepStrictEqual((await api(base, 'GET', '/api/auth/me', null, cookie)).json, { signedIn: false, needsName: true });
  assert.strictEqual((await api(base, 'POST', '/api/auth/name-check', { name: 'Ana' })).json.ok, true);
  assert.strictEqual((await api(base, 'POST', '/api/auth/name', { name: 'Ana' }, cookie)).json.error, 'confirm-required');
  const named = await api(base, 'POST', '/api/auth/name', { name: 'Ana', confirm: true, dateOfBirth: '1990-01-15' }, cookie);
  assert.strictEqual(named.status, 200);
  assert.deepStrictEqual(named.json.unlockedDecks, ['stained-glass', 'classic']);
  const me = (await api(base, 'GET', '/api/auth/me', null, cookie)).json;
  assert.strictEqual(me.signedIn, true);
  assert.strictEqual(me.account.name, 'Ana');
  assert.strictEqual(me.account.level, 0);
  assert.strictEqual(me.account.email, 'a**@example.com', 'email is masked');
  assert.strictEqual((await api(base, 'POST', '/api/auth/name', { name: 'Other', confirm: true, dateOfBirth: '1990-01-15' }, cookie)).json.error, 'name-already-set');
  assert.strictEqual((await api(base, 'POST', '/api/auth/name-check', { name: 'ANA' })).json.error, 'name-taken');

  const out = await api(base, 'POST', '/api/auth/signout', {}, cookie);
  assert.match(out.setCookie[0], /Max-Age=0/);
  assert.strictEqual((await api(base, 'GET', '/api/auth/me', null, cookie)).json.signedIn, false);
}));

test('signed-in host plays as the account name; levels no longer unlock decks (Dec 10)', () => withServer(async (base) => {
  rooms.clear();
  const cookie = await signUp(base, 'host@x.co', 'Hostess');
  const made = await api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'typed', visibility: 'private' }, cookie);
  const code = made.json.code;
  const host = rooms.get(code).players[0];
  assert.strictEqual(host.name, 'Hostess', 'typed name ignored');
  assert.ok(host.accountId);
  rooms.get(code).pending && (rooms.get(code).pending.hold = true);
  const deck = (d) => api(base, 'POST', '/api/room/deck', { code, seat: host.id, deck: d });
  assert.strictEqual((await deck('hispania')).json.error, 'deck not unlocked');
  accounts.addXp(host.accountId, 9000, 't1');
  assert.strictEqual((await deck('hispania')).json.error, 'deck not unlocked', 'level 9 opens nothing');
  assert.strictEqual((await deck('americana')).json.error, 'deck not unlocked');
  assert.strictEqual((await deck('stained-glass')).status, 200, 'Stained Glass is free');
  // Only a full-access account (the owner) can pick a locked deck.
  rooms.get(code).players[0].unlockedDecks = ['stained-glass', 'classic', 'hispania'];
  assert.strictEqual((await deck('hispania')).status, 200, 'an explicit seat grant still works');
  // A guest at the table sees the host's deck without unlocking it.
  const g = await api(base, 'POST', '/api/room/join', { code, name: 'Guesty' });
  const view = (await api(base, 'GET', `/api/state?code=${code}&seat=${g.json.seatId}`)).json;
  assert.strictEqual(view.cardDeck, 'hispania');
  assert.deepStrictEqual(view.unlockedDecks, ['stained-glass', 'classic']);
}));

test('guests still play, but cannot take a registered name', () => withServer(async (base) => {
  rooms.clear();
  await signUp(base, 'owner@x.co', 'Rosalia');
  const lob = await api(base, 'POST', '/api/lobby/enter', { name: 'rosalía', build: 'x' });
  assert.strictEqual(lob.json.error, 'name-registered');
  assert.strictEqual((await api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'ROSALIA' })).json.error, 'name-registered');
  const guest = await api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Pepe' });
  assert.strictEqual(guest.status, 200, 'a guest with a free name plays as before');
  assert.strictEqual(rooms.get(guest.json.code).players[0].accountId, undefined);
}));

test('signed-in seat reclaim is by account from any device; a guest typing the name cannot take it', () => withServer(async (base) => {
  rooms.clear();
  const cookie = await signUp(base, 'seat@x.co', 'Seaty');
  const made = await api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'x' }, cookie);
  const code = made.json.code;
  const seat = rooms.get(code).players[0];
  seat.lastSeen = Date.now() - 10 * 60 * 1000; // dropped
  const byName = await api(base, 'POST', '/api/room/reclaim', { code, name: 'Seaty' });
  assert.strictEqual(byName.status, 404, 'the name path never hands out an account seat');
  // Another device: only the session cookie, no seat id or token.
  const other = await api(base, 'POST', '/api/room/reclaim', { code }, cookie);
  assert.strictEqual(other.status, 200);
  assert.strictEqual(other.json.seatId, seat.id);
  assert.strictEqual(other.json.via, 'account');
  // Works even while the seat is live (the code proved who you are), and the
  // old tab's token is rotated.
  const before = seat.sessionToken;
  const again = await api(base, 'POST', '/api/room/reclaim', { code }, cookie);
  assert.strictEqual(again.status, 200);
  assert.notStrictEqual(seat.sessionToken, before);
  // Join by code as the signed-in player lands on the same seat.
  const joined = await api(base, 'POST', '/api/room/join', { code, name: 'whatever' }, cookie);
  assert.strictEqual(joined.json.seatId, seat.id);
  assert.strictEqual(joined.json.rejoined, true);
}));

// ---- XP at game over, through the real finishLayoff -----------------------
const c = (r, s) => ({ rank: r, suit: s, deckId: 0, id: `${r}-${s}-0` });
const closer = [c(1, 'Oros'), c(2, 'Oros'), c(3, 'Oros'), c(5, 'Copas'), c(5, 'Espadas'), c(5, 'Oros'), c(4, 'Bastos')];
const bot = [c(5, 'Bastos'), c(6, 'Bastos'), c(7, 'Bastos'), c(12, 'Copas'), c(12, 'Espadas'), c(12, 'Oros'), c(2, 'Copas')];
const bot2 = [c(10, 'Copas'), c(2, 'Espadas'), c(7, 'Oros'), c(10, 'Oros'), c(4, 'Copas'), c(11, 'Bastos'), c(3, 'Espadas')];

function makeAccount(email, name) {
  const r = accounts.requestCode(email, `ip-${email}`);
  const v = accounts.verifyCode(email, r.code, `ip-${email}`);
  return accounts.claimName(v.token, name, true, { dateOfBirth: '1990-01-15' }).account.id;
}

test('XP regression: the winner of a normal game gets 500, a signed-in loser 250, guests and bots nothing; counted once', () => {
  const room = createRoom({ mode: 'solo', name: 'Winner', bots: 2 });
  const w = makeAccount('w@x.co', 'Winnie');
  const l = makeAccount('l@x.co', 'Loser');
  room.players[0].accountId = w;
  room.players[1].isBot = false; room.players[1].accountId = l; // a signed-in human in seat 1
  room.match.players[2].total = 90; room.match.players[1].total = 100; // this round ends it
  const lo = L.beginLayoff([closer, bot, bot2], 0, [0, 1, 2]);
  L.openPastCloser(lo);
  room.layoff = lo; room.state.phase = 'layoff';
  L.layMeld(lo, bot.slice(0, 3)); L.layMeld(lo, bot.slice(3, 6));
  L.declareReady(lo); L.declareReady(lo);
  L.declareReady(lo); L.declareReady(lo); // second round (Dec 15, 2026)
  finishLayoff(room);
  assert.ok(room.match.gameOver);
  assert.strictEqual(room.match.winner, 0);
  assert.strictEqual(accounts.get(w).xp, 500);
  assert.strictEqual(accounts.get(l).xp, 250);
  assert.deepStrictEqual(serialize(room, room.players[0].id).xpGained, { xp: 500, reason: 'win', total: 500, level: 0, levelUp: false });
  assert.strictEqual(serialize(room, room.players[1].id).xpGained.xp, 250);
  assert.strictEqual(serialize(room, room.players[2].id).xpGained, null, 'the bot seat gets nothing');
  _internals.awardMatchXp(room);
  room.match.xp = null; _internals.awardMatchXp(room); // even a re-run is deduped by the award key
  assert.strictEqual(accounts.get(w).xp, 500, 'counted once');
  rooms.delete(room.code);
});

test('XP regression: a Chinchon close ends the game, 1,000 to the closer and 250 to everyone else', () => {
  const room = createRoom({ mode: 'solo', name: 'Closer', bots: 2 });
  const a = makeAccount('chin@x.co', 'Chinner');
  const b = makeAccount('other@x.co', 'Otro');
  room.players[0].accountId = a;
  room.players[1].isBot = false; room.players[1].accountId = b;
  room.match.round = 1;
  const { applyRound } = require('../src/match');
  applyRound(room.match, { valid: true, chinchon: true, winner: 0, scores: [0, 0, 0] });
  _internals.awardMatchXp(room);
  assert.strictEqual(accounts.get(a).xp, 1000);
  assert.strictEqual(accounts.get(b).xp, 250);
  assert.strictEqual(serialize(room, room.players[0].id).xpGained.reason, 'chinchon');
  rooms.delete(room.code);
});

test('XP: an away auto-end (no winner) awards nothing (the old practice match is gone, Dec 13, 2026)', () => {
  const a = makeAccount('tut@x.co', 'Tutee');
  const r2 = createRoom({ mode: 'solo', name: 'Away', bots: 2 });
  r2.players[0].accountId = a;
  r2.match.gameOver = true; r2.match.winner = null;
  _internals.awardMatchXp(r2);
  assert.strictEqual(accounts.get(a).xp, 0);
  rooms.delete(r2.code);
});
