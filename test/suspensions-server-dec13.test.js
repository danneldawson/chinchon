'use strict';
// Dec 13, 2026 (Dannel): admin-only account suspensions, enforced by the
// server. Real HTTP, real rooms.
process.env.CHINCHON_ADMIN_TOKEN = 'admin-token-FAKE-FOR-TESTS';
delete process.env.CHINCHON_COINS;
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const path = require('path');
const { createServer, rooms, _internals } = require('../server');
// These games are 3-player solo games: allow 2 bots (Dec 14, 2026: solo is 1 bot
// unless the player has the 'more-bots' unlock).
require('../src/host-limits').canMoreBots = () => true;
const { createCoinRoutes } = require('../src/coin-routes');
const H = require('./coins-helpers');
const sus = require('../src/suspensions');

const TOKEN = process.env.CHINCHON_ADMIN_TOKEN;
const AUTH = { Authorization: `Bearer ${TOKEN}` };
const EN_BASE = 'This account has been suspended for breaking the community rules';
const ES_BASE = 'Esta cuenta ha sido suspendida por incumplir las normas de la comunidad';
let n = 0;
const uniq = (p) => `${p}${Date.now().toString(36)}${n++}`;
const suspend = (base, body) => H.api(base, 'POST', '/api/admin/suspend', body, null, AUTH);
const post = (base, p, body, cookie) => H.api(base, 'POST', p, body, cookie);
const state = (base, code, seat) => H.api(base, 'GET', `/api/state?code=${code}&seat=${seat}`).then((r) => r);

// ---- admin API --------------------------------------------------------------
test('admin suspension routes need the same Bearer token as the coin admin routes', () => H.withServer(createServer, async (base) => {
  for (const [m, p, b] of [['POST', '/api/admin/suspend', { email: 'a@x.co', reason: 'x' }], ['POST', '/api/admin/unsuspend', { email: 'a@x.co' }], ['GET', '/api/admin/suspensions']]) {
    assert.strictEqual((await H.api(base, m, p, b)).status, 401, p + ' without a token');
    assert.strictEqual((await H.api(base, m, p, b, null, { Authorization: 'Bearer wrong' })).status, 401, p + ' with a wrong token');
  }
  assert.strictEqual((await H.api(base, 'GET', '/api/admin/suspensions', null, null, AUTH)).status, 200);
  // With no admin token set on the server the routes do not exist.
  delete process.env.CHINCHON_ADMIN_TOKEN;
  try {
    assert.strictEqual((await H.api(base, 'GET', '/api/admin/suspensions', null, null, AUTH)).status, 404);
  } finally { process.env.CHINCHON_ADMIN_TOKEN = TOKEN; }
}));

test('admin suspend: validates input, lists, and unsuspend lifts', () => H.withServer(createServer, async (base) => {
  const email = `${uniq('list')}@x.co`;
  assert.strictEqual((await suspend(base, { email: 'nope', reason: 'x' })).json.error, 'bad-email');
  assert.strictEqual((await suspend(base, { email, reason: '' })).json.error, 'reason-required');
  assert.strictEqual((await suspend(base, { email, reason: 'x', until: 'whenever' })).json.error, 'bad-until');
  assert.strictEqual((await suspend(base, { email, reason: 'x', until: '2020-01-01' })).json.error, 'until-in-the-past');
  const ok = await suspend(base, { email: email.toUpperCase(), reason: 'harassing players' });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.json.email, email);
  assert.strictEqual(ok.json.until, null);
  const list = (await H.api(base, 'GET', '/api/admin/suspensions', null, null, AUTH)).json.suspensions;
  const row = list.find((s) => s.email === email);
  assert.ok(row && row.by === 'admin' && row.reason === 'harassing players' && row.active);
  const lifted = await H.api(base, 'POST', '/api/admin/unsuspend', { email }, null, AUTH);
  assert.deepStrictEqual([lifted.status, lifted.json.removed], [200, true]);
  assert.ok(!(await H.api(base, 'GET', '/api/admin/suspensions', null, null, AUTH)).json.suspensions.some((s) => s.email === email));
}));

// ---- sign-in and sessions ---------------------------------------------------
test('a suspended email gets no code and no sign-in; the message is EN + ES, with the date only when temporary; the reason is never sent', () => H.withServer(createServer, async (base) => {
  const perm = `${uniq('perm')}@x.co`;
  await suspend(base, { email: perm, reason: 'SECRET internal reason' });
  const before = _internals.mailer.outbox.length;
  const r = await post(base, '/api/auth/request', { email: perm });
  assert.strictEqual(r.status, 403);
  assert.strictEqual(r.json.error, 'suspended');
  assert.strictEqual(r.json.message.en, EN_BASE + '.');
  assert.strictEqual(r.json.message.es, ES_BASE + '.');
  assert.strictEqual(_internals.mailer.outbox.length, before, 'no code was emailed');
  assert.ok(!JSON.stringify(r.json).includes('SECRET'));
  const v = await post(base, '/api/auth/verify', { email: perm, code: '123456' });
  assert.strictEqual(v.status, 403);
  assert.ok(!v.setCookie.length, 'no session cookie');
  const temp = `${uniq('temp')}@x.co`;
  await suspend(base, { email: temp, reason: 'cheating', until: '2099-03-05T12:00:00Z' });
  const t = await post(base, '/api/auth/request', { email: temp });
  assert.strictEqual(t.json.message.en, EN_BASE + ' until 5 March 2099.');
  assert.strictEqual(t.json.message.es, ES_BASE + ' hasta el 5 de marzo de 2099.');
  assert.strictEqual(t.json.until, Date.parse('2099-03-05T12:00:00Z'));
}));

test('suspending ends the live session at once; coins and owned items are kept; the name stays locked', () => H.withServer(createServer, async (base) => {
  const email = `${uniq('keep')}@x.co`;
  const name = 'Keeper' + (n % 10);
  const u = await H.signUp(base, _internals.mailer, email, name);
  assert.strictEqual((await post(base, '/api/shop/buy', { item: 'horizonte' }, u.cookie)).status, 200);
  const coins = _internals.coinsRef();
  const balance = coins.balance(u.id);
  const owned = coins.owned(u.id).slice().sort();
  assert.ok(owned.includes('horizonte'));
  assert.strictEqual((await H.api(base, 'GET', '/api/auth/me', null, u.cookie)).json.signedIn, true);
  const s = await suspend(base, { email, reason: 'abuse' });
  assert.strictEqual(s.json.hasAccount, true);
  assert.ok(s.json.enforced.sessions >= 1);
  assert.strictEqual((await H.api(base, 'GET', '/api/auth/me', null, u.cookie)).json.signedIn, false, 'session ended');
  assert.strictEqual(coins.balance(u.id), balance, 'coins kept');
  assert.deepStrictEqual(coins.owned(u.id).slice().sort(), owned, 'owned items kept');
  // The name is still theirs: nobody else (not even a guest) can take it.
  assert.strictEqual((await post(base, '/api/auth/name-check', { name })).json.ok, false);
  const guest = await post(base, '/api/lobby/enter', { name, build: 'x' });
  assert.strictEqual(guest.status, 400, 'a guest cannot use the suspended account\'s name');
  // Their old cookie cannot create a room as that account either.
  const room = await post(base, '/api/room/new', { mode: 'multi', name }, u.cookie);
  assert.strictEqual(room.status, 400);
  // Lifting it brings the same account back (they sign in again).
  await H.api(base, 'POST', '/api/admin/unsuspend', { email }, null, AUTH);
  assert.strictEqual(coins.balance(u.id), balance);
}));

test('a suspension with an end date ends by itself: sign-in works again', () => H.withServer(createServer, async (base) => {
  const email = `${uniq('exp')}@x.co`;
  const s = await suspend(base, { email, reason: 'cooling off', until: Date.now() + 1200 });
  assert.strictEqual(s.status, 200);
  assert.strictEqual((await post(base, '/api/auth/request', { email })).status, 403);
  await new Promise((r) => setTimeout(r, 1400));
  const after = await post(base, '/api/auth/request', { email });
  assert.strictEqual(after.status, 200, JSON.stringify(after.json));
}));

test('unsuspend lets the email ask for a code again', () => H.withServer(createServer, async (base) => {
  const email = `${uniq('lift')}@x.co`;
  await suspend(base, { email, reason: 'x' });
  assert.strictEqual((await post(base, '/api/auth/request', { email })).status, 403);
  await H.api(base, 'POST', '/api/admin/unsuspend', { email }, null, AUTH);
  assert.strictEqual((await post(base, '/api/auth/request', { email })).status, 200);
}));

// ---- lobby, tables and rooms ------------------------------------------------
test('a suspended player is removed from the lobby and its table, and the open tab is told why', () => H.withServer(createServer, async (base) => {
  const email = `${uniq('lob')}@x.co`;
  const u = await H.signUp(base, _internals.mailer, email, 'Lobbyer');
  const other = (await post(base, '/api/lobby/enter', { name: 'Otro', build: 'x' })).json;
  const entered = (await post(base, '/api/lobby/enter', { name: 'Lobbyer', build: 'x' }, u.cookie)).json;
  assert.ok(entered.token);
  assert.strictEqual((await post(base, '/api/lobby/table/join', { token: entered.token, table: 2 }, u.cookie)).status, 200);
  const lobby = _internals.lobbyRef;
  assert.ok(lobby.members.has(entered.token));
  const s = await suspend(base, { email, reason: 'abuse' });
  assert.strictEqual(s.json.enforced.lobby, 1);
  assert.ok(!lobby.members.has(entered.token), 'out of the lobby');
  assert.ok(lobby.members.has(other.token), 'others untouched');
  const seated = [...lobby.board.tables.values ? lobby.board.tables.values() : Object.values(lobby.board.tables || lobby.board)];
  assert.ok(!JSON.stringify(seated).includes(entered.token), 'off the table');
  const poll = (await H.api(base, 'GET', `/api/lobby/state?token=${entered.token}`)).json;
  assert.strictEqual(poll.removed, 'suspended');
  assert.strictEqual(poll.message.en, EN_BASE + '.');
  assert.strictEqual(poll.message.es, ES_BASE + '.');
}));

test('a room that has not started: the suspended seat leaves the normal way and the host passes on', () => H.withServer(createServer, async (base) => {
  const email = `${uniq('wr')}@x.co`;
  const u = await H.signUp(base, _internals.mailer, email, 'Anfitrion');
  const made = (await post(base, '/api/room/new', { mode: 'multi', name: 'x', lobbyToken: uniq('t') }, u.cookie)).json;
  assert.ok(made.code, JSON.stringify(made));
  rooms.get(made.code).maxPlayers = 7; // the free host limit (R54) is not what is under test
  const g = (await post(base, '/api/room/join', { code: made.code, name: 'Pepe', lobbyToken: uniq('t') })).json;
  const g2 = (await post(base, '/api/room/join', { code: made.code, name: 'Ana', lobbyToken: uniq('t') })).json;
  const room = rooms.get(made.code);
  assert.strictEqual(room.hostId, made.seatId);
  const s = await suspend(base, { email, reason: 'abuse' });
  assert.strictEqual(s.json.enforced.seatsRemoved, 1);
  assert.strictEqual(room.players.length, 2);
  assert.ok(!room.players.some((p) => p.id === made.seatId));
  assert.strictEqual(room.hostId, g.seatId, 'host passed to the next player');
  assert.ok(room.players.some((p) => p.id === g2.seatId));
}));

// Three humans: the first is a signed-in account that gets suspended.
async function liveGame(prefix) {
  const email = `${uniq(prefix)}@x.co`;
  const myName = 'Jug' + String(++n);
  const u = await H.signUp(base0, _internals.mailer, email, myName);
  const tok = async (name, cookie) => (await post(base0, '/api/lobby/enter', { name, build: 'x' }, cookie)).json.token;
  const tHost = await tok(myName, u.cookie);
  const tAna = await tok('Anita');
  const tPep = await tok('Pepito');
  const me = (await post(base0, '/api/room/new', { mode: 'multi', name: myName, lobbyToken: tHost }, u.cookie)).json;
  rooms.get(me.code).maxPlayers = 7; // the free host limit (R54) is not what is under test
  const ana = (await post(base0, '/api/room/join', { code: me.code, name: 'Anita', lobbyToken: tAna })).json.seatId;
  const pep = (await post(base0, '/api/room/join', { code: me.code, name: 'Pepito', lobbyToken: tPep })).json.seatId;
  await post(base0, '/api/room/start', { code: me.code, seat: me.seatId });
  const seats = [me.seatId, ana, pep];
  for (const s of seats) await state(base0, me.code, s);
  return { email, u, code: me.code, seats, room: rooms.get(me.code), tokens: [tHost, tAna, tPep] };
}
let base0;
const inGame = (fn) => () => H.withServer(createServer, async (b) => { base0 = b; await fn(b); });

test('a game under way: the suspended player is treated as dropped, the stand-in plays, the game stays valid', inGame(async (base) => {
  const g = await liveGame('game');
  const { room, code, seats } = g;
  assert.strictEqual(room.state.turn, 0, 'the suspended player is on turn');
  const cardsBefore = room.state.stock.length + room.state.discard.length + room.state.hands.reduce((a, h) => a + h.length, 0);
  const s = await suspend(base, { email: g.email, reason: 'using a bot' });
  assert.strictEqual(s.json.enforced.seatsStandIn, 1);
  const seat = room.players[0];
  assert.strictEqual(seat.suspended, true);
  assert.strictEqual(seat.standIn, true, 'the existing stand-in (dropped player) path covers the seat');
  assert.strictEqual(room.players.length, 3, 'seat count unchanged so hands and turn order stay valid');
  // The others keep polling; the stand-in plays the suspended player's turn.
  await state(base, code, seats[1]); await state(base, code, seats[2]);
  assert.notStrictEqual(room.state.turn, 0, 'play moved on from the suspended player');
  const cardsAfter = room.state.stock.length + room.state.discard.length + room.state.hands.reduce((a, h) => a + h.length, 0);
  assert.strictEqual(cardsAfter, cardsBefore, 'no card lost or made');
  // They can no longer poll or act with that seat.
  const poll = await state(base, code, seats[0]);
  assert.strictEqual(poll.status, 403);
  assert.strictEqual(poll.json.error, 'account-suspended');
  assert.strictEqual(poll.json.message.en, EN_BASE + '.');
  for (const [p, b] of [['/api/draw', { from: 'stock' }], ['/api/room/leave', {}], ['/api/room/chat', { text: 'hi' }], ['/api/room/ready', {}]]) {
    assert.strictEqual((await post(base, p, { code, seat: seats[0], ...b })).status, 403, p);
  }
  // Others are fine, and a normal player can still act.
  assert.strictEqual((await state(base, code, seats[1])).status, 200);
}));

test('a suspended seat cannot be reclaimed (seat id + token, lobby token, name, account)', inGame(async (base) => {
  const g = await liveGame('rec');
  const tok = g.room.players[0].sessionToken;
  await suspend(base, { email: g.email, reason: 'abuse' });
  const a = await post(base, '/api/room/reclaim', { code: g.code, seatId: g.seats[0], token: tok });
  assert.strictEqual(a.status, 404);
  const b = await post(base, '/api/room/reclaim', { code: g.code, lobbyToken: g.tokens[0] });
  assert.strictEqual(b.status, 404);
  const c = await post(base, '/api/room/rejoin', { code: g.code, seatId: g.seats[0] });
  assert.strictEqual(c.json.success, false);
  const d = await post(base, '/api/room/join', { code: g.code, name: 'Jugador', seatId: g.seats[0], token: tok });
  assert.notStrictEqual(d.status, 200);
  assert.strictEqual(g.room.players[0].suspended, true);
  assert.strictEqual(g.room.players[0].standIn, true, 'still covered, not handed back');
}));

test('a suspended player earns no XP when the game ends', inGame(async (base) => {
  const g = await liveGame('xp');
  const before = _internals.accounts.get(g.u.id).xp;
  await suspend(base, { email: g.email, reason: 'abuse' });
  g.room.match.gameOver = true; g.room.match.winner = 0; g.room.match.xp = null;
  _internals.awardMatchXp(g.room);
  assert.strictEqual(_internals.accounts.get(g.u.id).xp, before);
}));

test('a suspended seat does not carry into a rematch', inGame(async (base) => {
  const g = await liveGame('rem');
  await suspend(base, { email: g.email, reason: 'abuse' });
  g.room.match.gameOver = true;
  g.room.pending = { until: Date.now() - 1, hold: false, startedBy: g.seats[1] };
  _internals.serialize(g.room, g.seats[1]); // the elapsed rematch window starts the new match
  assert.strictEqual(g.room.players.length, 2);
  assert.ok(!g.room.players.some((p) => p.suspended || p.id === g.seats[0]));
  assert.strictEqual(g.room.match.players.length, 2);
  assert.strictEqual(g.room.match.gameOver, false);
}));

test('a room whose only humans are suspended is closed', () => H.withServer(createServer, async (base) => {
  const email = `${uniq('solo')}@x.co`;
  const u = await H.signUp(base, _internals.mailer, email, 'Solitario');
  const made = (await post(base, '/api/room/new', { mode: 'solo', name: 'x', bots: 2 }, u.cookie)).json;
  assert.ok(rooms.has(made.code));
  const s = await suspend(base, { email, reason: 'abuse' });
  assert.strictEqual(s.json.enforced.roomsClosed, 1);
  assert.ok(!rooms.has(made.code));
}));

// ---- buying -----------------------------------------------------------------
test('a suspended account cannot buy coins, the pass, or spend coins (coin routes guard)', async () => {
  const account = { id: 'acc_1', name: 'Susp' };
  const entry = { reason: 'x', startedAt: 1, until: null, by: 'admin' };
  const replies = [];
  const routes = createCoinRoutes({
    getCoins: () => ({ balance: () => 500, owned: () => [], passFor: () => null }),
    accounts: { hasFullAccess: () => false, suspensionForAccount: () => entry },
    requestAccount: () => account,
    readBody: async () => ({ pack: 'coins-600', item: 'horizonte' }),
    sendJson: (res, status, body) => { replies.push([status, body]); },
    env: { STRIPE_SECRET_KEY: 'sk_test_FAKE', CHINCHON_ADMIN_TOKEN: 'x' },
    log: { error() {} },
  });
  for (const [m, p] of [['POST', '/api/coins/checkout'], ['POST', '/api/pass/checkout'], ['POST', '/api/shop/buy']]) {
    replies.length = 0;
    await routes.handle({ method: m, headers: {}, url: p }, {}, new URL('http://x' + p));
    assert.strictEqual(replies[0][0], 403, p);
    assert.strictEqual(replies[0][1].error, 'account-suspended', p);
    assert.strictEqual(replies[0][1].message.es, ES_BASE + '.');
  }
});

test('the old session of a suspended account cannot reach checkout either (401, not signed in)', () => H.withServer(createServer, async (base) => {
  const email = `${uniq('buy')}@x.co`;
  const u = await H.signUp(base, _internals.mailer, email, 'Comprador');
  await suspend(base, { email, reason: 'abuse' });
  assert.strictEqual((await post(base, '/api/coins/checkout', { pack: 'coins-600' }, u.cookie)).status, 401);
  assert.strictEqual((await post(base, '/api/pass/checkout', {}, u.cookie)).status, 401);
  assert.strictEqual((await post(base, '/api/shop/buy', { item: 'negro' }, u.cookie)).status, 401);
}));

// ---- CLI --------------------------------------------------------------------
function runCli(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'suspend-account.js'), ...args], { env: { PATH: process.env.PATH, ...env } });
    let out = ''; let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, out, err }));
  });
}
test('CLI: needs the token from the environment, suspends, lists, lifts, and never prints the token', () => H.withServer(createServer, async (base) => {
  const noTok = await runCli(['--url', base, '--list'], {});
  assert.strictEqual(noTok.code, 2);
  const email = `${uniq('cli')}@x.co`;
  const env = { CHINCHON_ADMIN_TOKEN: TOKEN };
  const noReason = await runCli(['--url', base, '--email', email], env);
  assert.strictEqual(noReason.code, 2);
  const s = await runCli(['--url', base, '--email', email, '--reason', 'abuse', '--days', '7'], env);
  assert.strictEqual(s.code, 0, s.out + s.err);
  assert.ok(sus.createSuspensionStore && _internals.suspensions.active(email));
  const until = _internals.suspensions.active(email).until;
  assert.ok(until > Date.now() + 6.9 * 86400000 && until < Date.now() + 7.1 * 86400000);
  const l = await runCli(['--url', base, '--list'], env);
  assert.ok(l.out.includes(email));
  const lift = await runCli(['--url', base, '--email', email, '--lift'], env);
  assert.strictEqual(lift.code, 0);
  assert.strictEqual(_internals.suspensions.active(email), null);
  const bad = await runCli(['--url', base, '--list'], { CHINCHON_ADMIN_TOKEN: 'wrong-token-value' });
  assert.strictEqual(bad.code, 1);
  for (const r of [noTok, noReason, s, l, lift, bad]) {
    assert.ok(!(r.out + r.err).includes(TOKEN) && !(r.out + r.err).includes('wrong-token-value'), 'token never printed');
  }
}));
