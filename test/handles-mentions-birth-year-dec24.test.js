'use strict';
// Dec 24, 2026: unique @handles, chat @mentions, birth year only, and an
// optional ISO country shown on the scoreboards (never on table seats).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../src/accounts');
const handles = require('../src/handles');
const countries = require('../src/countries');
const { createServer } = require('../server');
const H = require('./coins-helpers');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

function signup(store, email, name, extra) {
  const r = store.requestCode(email, '1.1.1.1');
  const v = store.verifyCode(email, r.code, '1.1.1.1');
  return store.claimName(v.token, name, true, { dateOfBirth: '1990-01-15', ...extra });
}

test('handles: validation, reserved words, and case-insensitive uniqueness', () => {
  assert.deepStrictEqual(handles.checkHandle('@Dannel'), { ok: true, handle: 'dannel' });
  assert.strictEqual(handles.checkHandle('ab').error, 'handle-short');
  assert.strictEqual(handles.checkHandle('a'.repeat(21)).error, 'handle-long');
  assert.strictEqual(handles.checkHandle('bad-name').error, 'handle-chars');
  assert.strictEqual(handles.checkHandle('chinchon').error, 'handle-reserved');
  assert.strictEqual(handles.checkHandle('guest').error, 'handle-reserved');
  const s = createStore();
  const a = signup(s, 'one@example.com', 'Dannel');
  assert.ok(a.ok);
  assert.strictEqual(a.account.name, 'Dannel');
  assert.strictEqual(a.account.handle, 'dannel');
  const b = signup(s, 'two@example.com', 'DANNEL');
  assert.strictEqual(b.error, 'name-taken');
  const c = signup(s, 'three@example.com', 'Blanky');
  assert.ok(c.ok);
  assert.strictEqual(c.account.handle, 'blanky');
});

test('existing accounts without a handle are backfilled uniquely from the username', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-handles-'));
  const file = path.join(dir, 'accounts.json');
  fs.writeFileSync(file, JSON.stringify({
    version: 1,
    accounts: {
      acc_a: { id: 'acc_a', email: 'a@example.com', name: 'Ana Maria', xp: 0, createdAt: 1, awarded: [] },
      acc_b: { id: 'acc_b', email: 'b@example.com', name: 'AnaMaria', xp: 0, createdAt: 1, awarded: [] },
    },
    sessions: {},
  }));
  const s = createStore({ file });
  assert.strictEqual(s.load(), true);
  const ha = s.get('acc_a').handle;
  const hb = s.get('acc_b').handle;
  assert.match(ha, /^[a-z0-9_]{3,20}$/);
  assert.match(hb, /^[a-z0-9_]{3,20}$/);
  assert.notStrictEqual(ha, hb);
  assert.strictEqual(s.get('acc_a').birthYear, undefined);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('birth year stores the 4-digit year only and /api/auth/me returns it', () => H.withServer(createServer, async (base) => {
  const s = require('../server')._internals.accounts;
  const pending = s.requestCode('year@example.com', '1.1.1.1');
  const verified = s.verifyCode('year@example.com', pending.code, '1.1.1.1');
  const claimed = s.claimName(verified.token, 'Yearly', true, { dateOfBirth: '1988-04-12' });
  assert.ok(claimed.ok);
  const stored = s.get(claimed.account.id);
  assert.strictEqual(stored.birthYear, 1988);
  assert.strictEqual(stored.dateOfBirth, undefined);
  assert.strictEqual(stored.dob, undefined);
  assert.strictEqual(JSON.stringify(stored).includes('04-12'), false);
  assert.strictEqual(JSON.stringify(stored).includes('1988-04'), false);
  const cookie = `${require('../server')._internals.SESSION_COOKIE}=${verified.token}`;
  const me = await H.api(base, 'GET', '/api/auth/me', null, cookie);
  assert.strictEqual(me.json.account.birthYear, 1988);
  assert.strictEqual(me.json.account.dateOfBirth, undefined);
  assert.strictEqual(me.json.account.handle, 'yearly');
  assert.strictEqual(claimed.account.birthYear, undefined, 'sign-up response does not publish birth year');

  const old = s._data();
  old.accounts.acc_old = { id: 'acc_old', email: 'oldie@example.com', name: 'Oldie', xp: 0, createdAt: 1, awarded: [], handle: 'oldie' };
  const token = 'old-session-token-for-test';
  old.sessions[require('crypto').createHash('sha256').update(token).digest('hex')] = {
    accountId: 'acc_old', createdAt: Date.now(), seenAt: Date.now(), expiresAt: Date.now() + 86400000,
  };
  const meOld = await H.api(base, 'GET', '/api/auth/me', null, `${require('../server')._internals.SESSION_COOKIE}=${token}`);
  assert.strictEqual(meOld.json.signedIn, true);
  assert.strictEqual(meOld.json.account.birthYear, null);
  assert.strictEqual(meOld.json.account.name, 'Oldie');
}));

function grantPass(accountId) {
  require('../server')._internals.coinsRef().savePass({
    accountId,
    customerId: 'cus_un_' + accountId,
    subscriptionId: 'sub_un_' + accountId,
    status: 'active',
    currentPeriodEnd: Date.now() + 365 * 24 * 60 * 60 * 1000,
    cancelAtPeriodEnd: false,
    stateAt: Date.now(),
  });
}

test('Free accounts cannot change username', () => H.withServer(createServer, async (base) => {
  const a = await H.signUp(base, require('../server')._internals.mailer, 'freeuser@example.com', 'Freeuser');
  const me = await H.api(base, 'GET', '/api/auth/me', null, a.cookie);
  assert.strictEqual(me.json.account.canChangeUsername, false);
  const denied = await H.api(base, 'POST', '/api/auth/handle', { handle: 'Newfree' }, a.cookie);
  assert.strictEqual(denied.status, 403);
  assert.strictEqual(denied.json.error, 'username-pass-required');
  assert.strictEqual(denied.json.message.en, 'Yearly Pass is required to change your username.');
  assert.strictEqual(denied.json.message.es, 'Necesitas el Pase anual para cambiar tu nombre de usuario.');
  const again = await H.api(base, 'GET', '/api/auth/me', null, a.cookie);
  assert.strictEqual(again.json.account.name, 'Freeuser');
  assert.strictEqual(again.json.account.handle, 'freeuser');
}));

test('Yearly Pass members can change username once, keeping account id and XP, then wait 365 days', () => H.withServer(createServer, async (base) => {
  const a = await H.signUp(base, require('../server')._internals.mailer, 'passuser@example.com', 'Passuser');
  const b = await H.signUp(base, require('../server')._internals.mailer, 'otherpass@example.com', 'Otherpass');
  const store = require('../server')._internals.accounts;
  grantPass(a.id);
  grantPass(b.id);
  store.addXp(a.id, 250, 'ROOM:username');
  const before = await H.api(base, 'GET', '/api/auth/me', null, a.cookie);
  assert.strictEqual(before.json.account.canChangeUsername, true);
  const xpBefore = before.json.account.xp;
  const idBefore = before.json.account.id;

  const taken = await H.api(base, 'POST', '/api/auth/handle', { handle: 'passuser' }, b.cookie);
  assert.strictEqual(taken.status, 400);
  assert.strictEqual(taken.json.error, 'handle-taken');
  const bad = await H.api(base, 'POST', '/api/auth/handle', { handle: 'no' }, a.cookie);
  assert.strictEqual(bad.json.error, 'handle-short');

  const ok = await H.api(base, 'POST', '/api/auth/handle', { handle: '@NewHandle' }, a.cookie);
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.json));
  assert.strictEqual(ok.json.handle, 'newhandle');
  assert.strictEqual(ok.json.name, 'NewHandle');
  const me = await H.api(base, 'GET', '/api/auth/me', null, a.cookie);
  assert.strictEqual(me.json.account.id, idBefore);
  assert.strictEqual(me.json.account.xp, xpBefore);
  assert.strictEqual(me.json.account.handle, 'newhandle');
  assert.strictEqual(me.json.account.name, 'NewHandle');
  assert.strictEqual(me.json.account.canChangeUsername, false);
  assert.ok(me.json.account.usernameChangedAt);
  assert.ok(me.json.account.nextUsernameChangeAt > me.json.account.usernameChangedAt);

  const second = await H.api(base, 'POST', '/api/auth/handle', { handle: 'Newerone' }, a.cookie);
  assert.strictEqual(second.status, 429);
  assert.strictEqual(second.json.error, 'username-change-wait');
  assert.ok(second.json.nextUsernameChangeAt);

  store.get(a.id).usernameChangedAt = Date.now() - (365 * 24 * 60 * 60 * 1000) - 1000;
  const later = await H.api(base, 'POST', '/api/auth/handle', { handle: 'Latername' }, a.cookie);
  assert.strictEqual(later.status, 200, JSON.stringify(later.json));
  assert.strictEqual(later.json.name, 'Latername');
  assert.strictEqual(later.json.handle, 'latername');
  const after = await H.api(base, 'GET', '/api/auth/me', null, a.cookie);
  assert.strictEqual(after.json.account.id, idBefore);
  assert.strictEqual(after.json.account.xp, xpBefore);
}));

test('country codes persist, reject junk, and appear on the scoreboard only', () => H.withServer(createServer, async (base) => {
  assert.deepStrictEqual(countries.checkCountry('es'), { ok: true, country: 'ES' });
  assert.deepStrictEqual(countries.checkCountry(''), { ok: true, country: null });
  assert.strictEqual(countries.checkCountry('Spain').error, 'country-invalid');
  assert.strictEqual(countries.checkCountry('XX').error, 'country-invalid');
  assert.ok(countries.countryList('en')[0].code === 'ES');

  const a = await H.signUp(base, require('../server')._internals.mailer, 'esa@example.com', 'Spainy');
  const named = await H.api(base, 'POST', '/api/auth/country', { country: 'VE' }, a.cookie);
  assert.strictEqual(named.status, 200, JSON.stringify(named.json));
  assert.strictEqual(named.json.country, 'VE');
  const bad = await H.api(base, 'POST', '/api/auth/country', { country: 'Spain' }, a.cookie);
  assert.strictEqual(bad.status, 400);
  const me = await H.api(base, 'GET', '/api/auth/me', null, a.cookie);
  assert.strictEqual(me.json.account.country, 'VE');

  const enter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Spainy' }, a.cookie);
  const room = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Spainy', lobbyToken: enter.json.token }, a.cookie);
  assert.strictEqual(room.status, 200, JSON.stringify(room.json));
  const state = await H.api(base, 'GET', `/api/state?code=${room.json.code}&seat=${room.json.seatId}`);
  assert.strictEqual(state.status, 200);
  const board = (state.json.scoreboard || []).find((p) => p.name === 'Spainy');
  assert.ok(board, 'scoreboard lists the player');
  assert.strictEqual(board.country, 'VE');
  const seat = (state.json.opponents || []).find((p) => p.name === 'Spainy');
  assert.ok(seat);
  assert.strictEqual(seat.country, undefined, 'table seats do not carry a country flag');
}));

test('chat mentions match on word boundaries and render XSS-safe gold pills', () => {
  assert.strictEqual(handles.mentionsHandle('hey @Dannel!', 'dannel'), true);
  assert.strictEqual(handles.mentionsHandle('hey @dannelx', 'dannel'), false);
  assert.strictEqual(handles.mentionsHandle('mail dannel@host', 'dannel'), false);
  const html = handles.mentionHtml('hi @dannel <script>alert(1)</script>');
  assert.match(html, /<span class="chat-mention">@dannel<\/span>/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.deepStrictEqual(handles.mentionQueryAt('hello @da', 9), { start: 6, query: 'da' });
});

test('lobby and table chat payloads carry the sender handle', () => H.withServer(createServer, async (base) => {
  const a = await H.signUp(base, require('../server')._internals.mailer, 'chata@example.com', 'Chattera');
  const b = await H.signUp(base, require('../server')._internals.mailer, 'chatb@example.com', 'Chatterb');
  const ea = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Chattera' }, a.cookie);
  const eb = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Chatterb' }, b.cookie);
  await H.api(base, 'POST', '/api/lobby/chat', { token: ea.json.token, text: 'hi @chatterb' });
  const lobby = await H.api(base, 'GET', `/api/lobby/state?token=${eb.json.token}`);
  const line = (lobby.json.chat || []).find((m) => m.text === 'hi @chatterb');
  assert.ok(line);
  assert.strictEqual(line.handle, 'chattera');
  assert.ok((lobby.json.members || []).some((m) => m.handle === 'chatterb'));

  const room = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Chattera', lobbyToken: ea.json.token }, a.cookie);
  await H.api(base, 'POST', '/api/room/join', { code: room.json.code, name: 'Chatterb', lobbyToken: eb.json.token }, b.cookie);
  await H.api(base, 'POST', '/api/room/chat', { code: room.json.code, seat: room.json.seatId, text: 'yo @chatterb' });
  const state = await H.api(base, 'GET', `/api/state?code=${room.json.code}&seat=${room.json.seatId}`);
  const msg = (state.json.chat || []).find((m) => m.text === 'yo @chatterb');
  assert.ok(msg);
  assert.strictEqual(msg.handle, 'chattera');
}));

test('birthYear is absent from lobby, room, chat and scoreboard broadcasts', () => H.withServer(createServer, async (base) => {
  const a = await H.signUp(base, require('../server')._internals.mailer, 'pressa@example.com', 'Pressa');
  const b = await H.signUp(base, require('../server')._internals.mailer, 'pressb@example.com', 'Pressb');
  const me = await H.api(base, 'GET', '/api/auth/me', null, a.cookie);
  assert.strictEqual(me.json.account.birthYear, 1990);

  const ea = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Pressa' }, a.cookie);
  const eb = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Pressb' }, b.cookie);
  await H.api(base, 'POST', '/api/lobby/chat', { token: ea.json.token, text: 'hello table' });
  const lobby = await H.api(base, 'GET', `/api/lobby/state?token=${eb.json.token}`);
  const lobbyText = JSON.stringify(lobby.json);
  assert.doesNotMatch(lobbyText, /birthYear/);
  assert.doesNotMatch(lobbyText, /dateOfBirth/);
  assert.doesNotMatch(lobbyText, /"birth_year"/);

  const room = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Pressa', lobbyToken: ea.json.token }, a.cookie);
  await H.api(base, 'POST', '/api/room/join', { code: room.json.code, name: 'Pressb', lobbyToken: eb.json.token }, b.cookie);
  await H.api(base, 'POST', '/api/room/chat', { code: room.json.code, seat: room.json.seatId, text: 'ready' });
  const asSelf = await H.api(base, 'GET', `/api/state?code=${room.json.code}&seat=${room.json.seatId}`);
  const asOther = await H.api(base, 'GET', `/api/state?code=${room.json.code}&seat=${(await H.api(base, 'GET', `/api/state?code=${room.json.code}`)).json.scoreboard.find((p) => p.name === 'Pressb').id}`);
  for (const payload of [asSelf.json, asOther.json]) {
    const text = JSON.stringify(payload);
    assert.doesNotMatch(text, /birthYear/);
    assert.doesNotMatch(text, /dateOfBirth/);
    assert.doesNotMatch(text, /birth_year/);
    for (const row of payload.scoreboard || []) {
      assert.strictEqual(row.birthYear, undefined);
      assert.strictEqual(row.age, undefined);
    }
    for (const row of payload.opponents || []) {
      assert.strictEqual(row.birthYear, undefined);
    }
    for (const row of payload.chat || []) {
      assert.strictEqual(row.birthYear, undefined);
    }
  }
}));

test('UI: Account shows one username and birth year; seats stay flag-free; scoreboards can show flags', () => {
  assert.match(HTML, /id="account-username-input"/);
  assert.match(HTML, /id="account-detail-birth-year"/);
  assert.doesNotMatch(HTML, /id="auth-handle-input"/);
  assert.doesNotMatch(HTML, /id="account-handle-row"/);
  assert.match(HTML, /data-i18n="accountName">Username</);
  assert.match(HTML, /id="account-username-note"/);
  assert.match(APP, /usernamePassNote: 'Yearly Pass members can change their username once a year \(keeping XP & items\).'/);
  assert.match(APP, /usernamePassNote: 'Los miembros del Pase anual pueden cambiar su nombre de usuario una vez al año \(conservando XP y artículos\).'/);
  assert.match(APP, /passCompareUsername: 'Change your @username once a year \(keep your XP\)'/);
  assert.match(APP, /passCompareUsername: 'Cambia tu @usuario una vez al año \(conserva tu XP\)'/);
  assert.match(APP, /passCompareUsername/);
  assert.match(HTML, /id="lobby-mention-pop"/);
  assert.match(HTML, /id="table-mention-pop"/);
  assert.match(APP, /birthYearLabel: 'Birth year'/);
  assert.match(APP, /birthYearLabel: 'Año de nacimiento'/);
  assert.match(APP, /countryLabel: 'Location'/);
  assert.match(APP, /countryLabel: 'Ubicación'/);
  assert.match(HTML, /data-i18n="countryLabel">Location</);
  assert.match(APP, /chatSeen: 0/);
  assert.match(APP, /_animState\.chatSeen/);
  assert.match(APP, /function fillChatText/);
  assert.match(APP, /mentionHtml/);
  assert.match(APP, /nameWithFlagHtml\(p\)/);
  assert.doesNotMatch(APP, /seat-name">\$\{avatar\}\$\{nameWithFlagHtml/);
  assert.match(CSS, /\.chat-mention/);
  assert.match(CSS, /\.country-flag/);
});
