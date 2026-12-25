
'use strict';
// R62 (Dec 13, 2026, Dannel): guests are shown as "Guest <name>" / "Invitado
// <name>"; new names allow letters, n-tilde, digits and single spaces; a
// registered name is locked to its email. Number may need changing at merge.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { createServer, rooms, _internals } = require('../server');
const { mailer, lobbyRef } = _internals;
const N = require('../src/player-names');
const bots = require('../src/family-bots');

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
  try { return await fn('http://127.0.0.1:' + server.address().port); } finally { await new Promise((r) => server.close(r)); }
}
const lastCode = (email) => [...mailer.outbox].reverse().find((m) => m.to === email).code;
async function signUp(base, email, name) {
  assert.strictEqual((await api(base, 'POST', '/api/auth/request', { email })).status, 200);
  const v = await api(base, 'POST', '/api/auth/verify', { email, code: lastCode(email) });
  assert.strictEqual(v.status, 200, JSON.stringify(v.json));
  const cookie = v.setCookie[0].split(';')[0];
  if (name) assert.strictEqual((await api(base, 'POST', '/api/auth/name', { name, confirm: true, dateOfBirth: '1990-01-15' }, cookie)).status, 200);
  return cookie;
}
const enter = (base, name, cookie) => api(base, 'POST', '/api/lobby/enter', { name, build: 'x' }, cookie);

test('R62 names: accents on vowels fold, n-tilde kept, spaces collapsed', () => {
  assert.deepStrictEqual(N.checkPlayerName('Jos\u00e9'), { name: 'Jose' });
  assert.deepStrictEqual(N.checkPlayerName('\u00c0\u00e8\u00ec\u00f2\u00fb\u00dcn'), { name: 'AeiouUn' });
  assert.deepStrictEqual(N.checkPlayerName('Pe\u00f1a'), { name: 'Pe\u00f1a' });
  assert.deepStrictEqual(N.checkPlayerName('\u00d1AND\u00da'), { name: '\u00d1ANDU' });
  assert.deepStrictEqual(N.checkPlayerName('  Ana    Mar\u00eda '), { name: 'Ana Maria' });
});

test('R62 names: symbols, punctuation, emoji and other scripts are refused; empty refused', () => {
  for (const n of ['Ana!', 'a.b', 'x_y', 'Ana-Lu', 'a@b', '<b>', 'Ana \ud83d\ude00', '\u0410na', '\u00c7elik', '\u4f60\u597d']) {
    assert.strictEqual(N.checkPlayerName(n).error, 'name-chars', n);
  }
  for (const n of ['', '   ', 'Guest', 'invitado', 'Guest Invitado']) assert.strictEqual(N.checkPlayerName(n).error, 'name-short', JSON.stringify(n));
  assert.strictEqual(N.NAME_MSGS['name-chars'].en, 'Use only letters, numbers and spaces.');
  assert.strictEqual(N.NAME_MSGS['name-chars'].es, 'Usa solo letras, numeros y espacios.');
});

test('R62 names: a leading Guest/Invitado is stripped (any case, accents), Guesty is kept', () => {
  assert.deepStrictEqual(N.checkPlayerName('Guest Maria'), { name: 'Maria' });
  assert.deepStrictEqual(N.checkPlayerName('GUEST maria'), { name: 'maria' });
  assert.deepStrictEqual(N.checkPlayerName('Invit\u00e1do Luis'), { name: 'Luis' });
  assert.deepStrictEqual(N.checkPlayerName('invitado GUEST Luis'), { name: 'Luis' });
  assert.deepStrictEqual(N.checkPlayerName('Guesty'), { name: 'Guesty' });
  assert.deepStrictEqual(N.checkPlayerName('Invitados'), { name: 'Invitados' });
  assert.strictEqual(N.checkPlayerName('Guest Grisel').error, 'name-bot');
});

test('R62 display: guests get Guest/Invitado in the viewer language; others unchanged', () => {
  assert.strictEqual(N.displayName('Maria', true, 'en'), 'Guest Maria');
  assert.strictEqual(N.displayName('Maria', true, 'es'), 'Invitado Maria');
  assert.strictEqual(N.displayName('Maria', false, 'es'), 'Maria');
  assert.deepStrictEqual(N.previewName('Guest Jos\u00e9', 'guest', 'en'), { ok: true, name: 'Jose', display: 'Guest Jose' });
  assert.deepStrictEqual(N.previewName('Pe\u00f1a L\u00f3pez', 'new-account', 'es'), { ok: true, name: 'Pe\u00f1a Lopez', display: 'Pe\u00f1a Lopez' });
  assert.deepStrictEqual(N.previewName('Old.Name', 'account', 'en'), { ok: true, name: 'Old.Name', display: 'Old.Name' });
  assert.strictEqual(N.previewName('Ana!', 'guest', 'en').error, 'name-chars');
});

test('R62: the browser copy of the shared module agrees with the server (bot names too)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../public/player-names.js'), 'utf8');
  const ctx = { self: {} };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const B = ctx.self.ChinchonNames;
  assert.ok(B, 'window.ChinchonNames');
  const samples = ['Jos\u00e9', 'Pe\u00f1a', 'Guest Maria', 'Invitado', 'Ana!', '  a  b ', 'grisel', 'Grisel Bot', 'Flor.Bot', 'Guesty', '', 'Chinchon', '\ud83d\ude00', 'A'.repeat(15)];
  for (const s of samples) {
    assert.deepStrictEqual(JSON.parse(JSON.stringify(B.checkPlayerName(s))), JSON.parse(JSON.stringify(N.checkPlayerName(s))), s);
    assert.strictEqual(B.isBotName(s), bots.isBotName(s), 'bot check ' + s);
    for (const kind of ['guest', 'new-account', 'account']) for (const lang of ['en', 'es']) {
      assert.deepStrictEqual(JSON.parse(JSON.stringify(B.previewName(s, kind, lang))), JSON.parse(JSON.stringify(N.previewName(s, kind, lang))));
    }
  }
});

test('R62 server: lobby lists guests with a guest flag and the raw name; signed-in players and bots without', () => withServer(async (base) => {
  lobbyRef.members.clear();
  const g = await enter(base, 'Guest Jos\u00e9');
  assert.strictEqual(g.status, 200);
  assert.strictEqual(g.json.name, 'Jose', 'stored raw name, prefix stripped, accent folded');
  const cookie = await signUp(base, 'r61-a@example.com', 'SignedAna');
  const a = await enter(base, 'x', cookie);
  assert.strictEqual(a.json.name, 'SignedAna');
  const st = await api(base, 'GET', '/api/lobby/state');
  const byName = Object.fromEntries(st.json.members.map((m) => [m.name, m]));
  assert.strictEqual(byName.Jose.guest, true);
  assert.strictEqual(byName.SignedAna.guest, undefined);
  await api(base, 'POST', '/api/lobby/chat', { token: g.json.token, text: 'hola' });
  await api(base, 'POST', '/api/lobby/chat', { token: a.json.token, text: 'hi' }, cookie);
  const st2 = await api(base, 'GET', '/api/lobby/state');
  const chat = Object.fromEntries(st2.json.chat.filter((c) => !c.system).map((c) => [c.text, c]));
  assert.strictEqual(chat.hola.guest, true);
  assert.strictEqual(chat.hola.token, undefined, 'lobby token never sent');
  assert.strictEqual(chat.hi.guest, undefined);
}));

test('R62 server: table seats, scoreboard, chat and bots in a room; guest flag only on guests', () => withServer(async (base) => {
  rooms.clear();
  const cookie = await signUp(base, 'r61-b@example.com', 'SignedBea');
  const solo = await api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Invitado Luisa' });
  assert.strictEqual(solo.status, 200, JSON.stringify(solo.json));
  const v = await api(base, 'GET', '/api/state?code=' + solo.json.code + '&seat=' + solo.json.seatId);
  const me = v.json.opponents.find((o) => o.isYou);
  assert.strictEqual(me.name, 'Luisa');
  assert.strictEqual(me.guest, true);
  const botSeats = v.json.opponents.filter((o) => o.isBot);
  assert.ok(botSeats.length >= 1);
  for (const b of botSeats) assert.strictEqual(b.guest, undefined, 'bots keep their names');
  assert.strictEqual(v.json.scoreboard.find((p) => p.name === 'Luisa').guest, true);

  const host = await api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'whatever' }, cookie);
  const code = host.json.code;
  const gj = await api(base, 'POST', '/api/room/join', { code, name: 'Guest  Mario' });
  assert.strictEqual(gj.status, 200, JSON.stringify(gj.json));
  const bad = await api(base, 'POST', '/api/room/join', { code, name: 'Bad!' });
  assert.strictEqual(bad.status, 400);
  assert.strictEqual(bad.json.message.es, 'Usa solo letras, numeros y espacios.');
  const w = await api(base, 'GET', '/api/state?code=' + code + '&seat=' + host.json.seatId);
  const cards = Object.fromEntries((w.json.seatCards || []).map((c) => [c.name, c]));
  assert.strictEqual(cards.SignedBea.guest, undefined, 'signed-in host');
  assert.strictEqual(cards.Mario.guest, true, 'guest cleaned name');
  await api(base, 'POST', '/api/room/chat', { code, seat: gj.json.seatId, text: 'hello' });
  const w2 = await api(base, 'GET', '/api/state?code=' + code + '&seat=' + host.json.seatId);
  const line = (w2.json.chat || []).find((c) => c.text === 'hello');
  assert.ok(line, 'chat line');
  assert.strictEqual(line.name, 'Mario');
  assert.strictEqual(line.guest, true);
  assert.strictEqual(line.seatId, undefined);
}));

test('R62 server: a guest who signs in loses the prefix', () => withServer(async (base) => {
  lobbyRef.members.clear();
  const g = await enter(base, 'Carla');
  let st = await api(base, 'GET', '/api/lobby/state?token=' + g.json.token);
  assert.strictEqual(st.json.members.find((m) => m.name === 'Carla').guest, true);
  const cookie = await signUp(base, 'r61-c@example.com', 'Carla');
  st = await api(base, 'GET', '/api/lobby/state?token=' + g.json.token, null, cookie);
  assert.strictEqual(st.json.members.find((m) => m.name === 'Carla').guest, undefined, 'signed in: no guest flag');
}));

test('R62 accounts: one email, one name; a registered name can never be changed or taken by another email', () => withServer(async (base) => {
  const cookie = await signUp(base, 'r61-lock@example.com', 'LockedOne');
  for (const [m, p] of [['POST', '/api/auth/name'], ['PUT', '/api/auth/name'], ['PATCH', '/api/auth/name'], ['POST', '/api/auth/rename'], ['POST', '/api/account/rename'], ['POST', '/api/auth/name-change']]) {
    const r = await api(base, m, p, { name: 'OtherName', confirm: true }, cookie);
    if (p === '/api/auth/name' && m === 'POST') assert.strictEqual(r.json.error, 'name-already-set');
    else assert.notStrictEqual(r.status, 200, m + ' ' + p);
  }
  const me = await api(base, 'GET', '/api/auth/me', null, cookie);
  assert.strictEqual(me.json.account.name, 'LockedOne');
  // Signing in again gives the same locked name (same session cookie here).
  const me2 = await api(base, 'GET', '/api/auth/me', null, cookie);
  assert.strictEqual(me2.json.account.name, 'LockedOne');
  // Another email cannot claim it.
  const other = await signUp(base, 'r61-other@example.com');
  const taken = await api(base, 'POST', '/api/auth/name', { name: 'lockedone', confirm: true, dateOfBirth: '1990-01-15' }, other);
  assert.strictEqual(taken.json.error, 'name-taken');
}));

test('R62 accounts: an existing registered name is never re-validated by the new rule', () => withServer(async (base) => {
  lobbyRef.members.clear();
  const cookie = await signUp(base, 'r61-old@example.com', 'OldTimer');
  // Simulate a locked name stored before the rules (a dot), locked to its email.
  const acc = [...Object.values(_internals.accounts._data().accounts)].find((a) => a.name === 'OldTimer');
  acc.name = 'Old.Timer';
  const e = await enter(base, 'ignored', cookie);
  assert.strictEqual(e.status, 200, JSON.stringify(e.json));
  assert.strictEqual(e.json.name, 'Old.Timer');
}));

test('R62 UI: landing preview + confirm step, sign-in appear step with Continue only', () => {
  const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  assert.match(html, /id="name-preview"/);
  assert.match(html, /id="btn-name-continue"/);
  assert.match(html, /id="btn-name-edit"/);
  assert.match(html, /id="auth-appear-step"/);
  assert.match(html, /src="\/player-names\.js"/);
  assert.match(app, /\$\('btn-go-lobby'\)\.onclick = landingGo;/);
  assert.match(app, /appearAs: 'You will appear as:'/);
  assert.match(app, /appearAs: 'Apareceras como:'/);
  assert.match(app, /editBtn: 'Editar'/);
  // The existing-account step has no Edit button.
  const step = html.slice(html.indexOf('id="auth-appear-step"'), html.indexOf('</div>', html.indexOf('id="auth-appear-step"')));
  assert.doesNotMatch(step, /editBtn/);
  // Signed-in players cannot skip: landingGo only enters when confirmed.
  assert.match(app, /if \(state\.account\) \{ signedInNameConfirmed = true; return enterLobby\(\); \}/);
  // Dec 25, 2026 (Dannel): guest Join enters the lobby directly without a Continue/Edit confirmation dialogue.
  const lg = app.slice(app.indexOf('function landingGo()'), app.indexOf('}', app.indexOf('function landingGo()')) + 1);
  assert.doesNotMatch(lg, /showNameConfirm/);
  assert.match(lg, /return enterLobby\(\);/);
});
