'use strict';

// Player of the Month server slice (Jan 1, 2027): monthly play XP from any
// game including solo, photo upload rules, and the Red Table Tiebreak.

const dir = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'potm-srv-'));
process.env.CHINCHON_ACCOUNTS_FILE = require('path').join(dir, 'accounts.json');
process.env.CHINCHON_PLAYER_OF_MONTH_FILE = require('path').join(dir, 'player-of-month.json');
process.env.CHINCHON_PLAYER_PHOTO_DIR = require('path').join(dir, 'player-photos');
process.env.CHINCHON_COINS = 'off';
process.env.MAIL_TRANSPORT = 'console';

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');
const codec = require('../src/player-photo-codec');
const { ADMIN_ACCOUNT_ID } = require('../src/accounts');
const { adoptAdminAccountId } = require('./admin-account-helpers');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

function pngBytes() {
  const rgba = Buffer.alloc(24 * 24 * 4, 180);
  for (let i = 0; i < 24 * 24; i++) { rgba[i * 4] = 200; rgba[i * 4 + 1] = 40; rgba[i * 4 + 2] = 50; rgba[i * 4 + 3] = 255; }
  return codec.encodePng(24, 24, rgba);
}

async function raw(base, method, p, { cookie, body, type } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (type) headers['Content-Type'] = type;
  const res = await fetch(base + p, { method, headers, body });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf.toString()); } catch { /* binary */ }
  return { status: res.status, headers: res.headers, buf, json };
}

describe('player of the month server', { concurrency: 1 }, () => {
test('lobby card sits directly under The Red Table and copy covers EN/ES', () => {
  const red = HTML.indexOf('id="lobby-table"');
  const potm = HTML.indexOf('id="lobby-potm"');
  const tie = HTML.indexOf('id="lobby-potm-tiebreak"');
  const soon = HTML.indexOf('id="lobby-soon"');
  assert.ok(red !== -1 && potm > red && tie > potm && soon > tie);
  assert.match(APP, /potmCrownTitle: 'The Golden Crown'/);
  assert.match(APP, /potmCrownTitle: 'La Corona de Oro'/);
  assert.match(APP, /potmTitle: 'Player of the Month'/);
  assert.match(APP, /potmTitle: 'Jugador del Mes'/);
  assert.match(HTML, /data-i18n="potmCrownTitle">The Golden Crown/);
  assert.doesNotMatch(APP, /La Corona de Oros/);
  assert.doesNotMatch(HTML, /La Corona de Oros/);
  assert.match(APP, /potmTiebreak: 'Tiebreak'/);
  assert.match(APP, /potmTiebreak: 'Desempate'/);
  assert.match(APP, /potmWatching: '\{n\} watching'/);
  assert.match(APP, /potmWatching: '\{n\} mirando'/);
  assert.match(APP, /levelBadgeSvg\(row\.level \|\| 0, \{ crown, solid: true \}\)/);
  assert.match(APP, /potmWinOne: 'win'/);
  assert.match(APP, /potmGameOne: 'partida'/);
  assert.match(HTML, /id="btn-potm-photo-pick"/);
  assert.match(HTML, /class="potm-photo-input"/);
  assert.match(APP, /potmPhotoAdd: 'Add photo'/);
  assert.match(APP, /potmPhotoAdd: 'Añadir foto'/);
  assert.match(APP, /potmPhotoChange: 'Change photo'/);
  assert.match(APP, /potmPhotoChange: 'Cambiar foto'/);
  assert.match(CSS, /\.potm-watch-btn/);
  assert.match(CSS, /#F4BE37/);
  assert.match(CSS, /#111317/);
  assert.match(HTML, /id="lobby-potm-watching"/);
  assert.match(HTML, /id="table-watching"/);
  assert.match(APP, /goldenCrownAria: 'The Golden Crown, Player of the Month'/);
  assert.match(APP, /goldenCrownAria: 'La Corona de Oro, Jugador del Mes'/);
  assert.match(APP, /golden-crown-mark/);
  assert.match(APP, /!res\.spectator && res\.scoreboard/);
  assert.match(APP, /potmMonthName/);
  assert.match(HTML, /id="lobby-potm-slots"/);
  assert.match(HTML, /id="lobby-potm-banner"/);
});

test('solo match XP is recorded for the signed-in human and not for the bot', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const user = await H.signUp(base, _internals.mailer, 'solo-potm@example.com', 'SoloAce');
  const room = _internals.createRoom({ mode: 'solo', name: 'SoloAce', bots: 1, gameMode: 'classic' });
  room.players[0].accountId = user.id;
  room.match.gameOver = true;
  room.match.winner = 0;
  _internals.awardMatchXp(room);
  const board = (await H.api(base, 'GET', '/api/player-of-month', null, user.cookie)).json;
  const row = (board.leaders || []).find((r) => r.accountId === user.id);
  assert.ok(row, 'solo winner appears on the live board');
  assert.ok(row.xp >= 500);
  assert.strictEqual(row.games, 1);
  assert.strictEqual(row.wins, 1);
}));

test('photo upload validates type, size, auth, replace, delete, and admin remove', () => H.withServer(createServer, async (base) => {
  const user = await H.signUp(base, _internals.mailer, 'photo-potm@example.com', 'PhotoAce');
  const other = await H.signUp(base, _internals.mailer, 'photo-other@example.com', 'PhotoBee');
  assert.strictEqual((await raw(base, 'POST', '/api/player-photo', { body: pngBytes(), type: 'image/png' })).status, 401);

  const bad = await raw(base, 'POST', '/api/player-photo', { cookie: user.cookie, body: Buffer.from('not-an-image'), type: 'image/png' });
  assert.strictEqual(bad.status, 400);
  await new Promise((r) => setTimeout(r, 4100));

  const huge = Buffer.alloc(2 * 1024 * 1024 + 10, 1);
  huge[0] = 0xff; huge[1] = 0xd8; huge[2] = 0xff;
  const tooBig = await raw(base, 'POST', '/api/player-photo', { cookie: user.cookie, body: huge, type: 'image/jpeg' });
  assert.ok(tooBig.status === 413 || tooBig.status === 400);
  await new Promise((r) => setTimeout(r, 4100));

  const up = await raw(base, 'POST', '/api/player-photo', { cookie: user.cookie, body: pngBytes(), type: 'image/png' });
  assert.strictEqual(up.status, 200, JSON.stringify(up.json));
  const got = await raw(base, 'GET', `/api/player-photo/${user.id}`);
  assert.strictEqual(got.status, 200);
  assert.strictEqual(got.headers.get('content-type'), 'image/jpeg');
  assert.strictEqual(got.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(got.buf[0], 0xff);
  assert.equal(got.buf[1], 0xd8);

  await new Promise((r) => setTimeout(r, 4100));
  const replaced = await raw(base, 'POST', '/api/player-photo', { cookie: user.cookie, body: pngBytes(), type: 'image/png' });
  assert.strictEqual(replaced.status, 200);

  assert.strictEqual((await raw(base, 'POST', '/api/player-photo/remove', { cookie: other.cookie, body: JSON.stringify({ accountId: user.id }), type: 'application/json' })).status, 403);

  const admin = await H.signUp(base, _internals.mailer, 'photo-admin@example.com', 'PhotoAdm');
  adoptAdminAccountId(_internals.accounts, admin);
  const adminCookie = admin.cookie;
  const removed = await H.api(base, 'POST', '/api/player-photo/remove', { accountId: user.id }, adminCookie);
  assert.strictEqual(removed.status, 200);
  assert.strictEqual((await raw(base, 'GET', `/api/player-photo/${user.id}`)).status, 404);

  await new Promise((r) => setTimeout(r, 4100));
  await raw(base, 'POST', '/api/player-photo', { cookie: user.cookie, body: pngBytes(), type: 'image/png' });
  assert.strictEqual((await raw(base, 'DELETE', '/api/player-photo', { cookie: user.cookie })).status, 200);
  assert.strictEqual((await raw(base, 'GET', `/api/player-photo/${user.id}`)).status, 404);
}));

async function seedTie(base) {
  rooms.clear();
  const potm = _internals.playerOfMonth._data();
  potm.crowns = {};
  potm.months = {};
  potm.seen = [];
  potm.freezes = {};
  potm.timeZones = {};
  _internals.playerOfMonth.setNow(() => Date.UTC(2026, 11, 18, 20, 0, 0));
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const a = await H.signUp(base, _internals.mailer, `tie-a-${stamp}@example.com`, `TieA${stamp.slice(-6)}`);
  const b = await H.signUp(base, _internals.mailer, `tie-b-${stamp}@example.com`, `TieB${stamp.slice(-6)}`);
  _internals.accounts.addXp(a.id, 1200, `seed-a-${stamp}`);
  _internals.accounts.addXp(b.id, 3000, `seed-b-${stamp}`);
  _internals.playerOfMonth.recordMatch({
    matchKey: `DEC:${a.id}`,
    at: Date.UTC(2026, 11, 18, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: a.id }, { accountId: b.id }],
    xpByAccount: { [a.id]: 500, [b.id]: 500 },
  });
  // Last day of December, after the 00:00 PT freeze.
  _internals.playerOfMonth.setNow(() => Date.UTC(2026, 11, 31, 20, 0, 0));
  return { a, b };
}

test('Tiebreak: only tied accounts sit, no bot fill, spectators cannot act or see hands', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const { a, b } = await seedTie(base);
  const outsider = await H.signUp(base, _internals.mailer, `tie-out-${Date.now()}@example.com`, `TieO${String(Date.now()).slice(-6)}`);
  let board = (await H.api(base, 'GET', '/api/player-of-month')).json;
  assert.equal(board.tiebreak.status, 'pending');
  assert.equal(board.tiebreak.hostAccountId, b.id);
  const slot = board.tiebreak.slots[0];
  await H.api(base, 'POST', '/api/player-of-month/pick', { slots: [slot] }, a.cookie);
  board = (await H.api(base, 'POST', '/api/player-of-month/pick', { slots: [slot] }, b.cookie)).json;
  assert.equal(board.tiebreak.agreedAt, slot);
  const code = board.tiebreak.roomCode;
  const room = rooms.get(code);
  assert.ok(room && room.potmTiebreak && room.shuffledPlay);
  assert.equal(room.players.filter((p) => p.isBot).length, 0);

  const refused = await H.api(base, 'POST', '/api/player-of-month/sit', { lobbyToken: 'x' }, outsider.cookie);
  assert.equal(refused.status, 403);

  const seatA = (await H.api(base, 'POST', '/api/player-of-month/sit', {}, a.cookie)).json;
  const seatB = (await H.api(base, 'POST', '/api/player-of-month/sit', {}, b.cookie)).json;
  assert.ok(seatA.seatId && seatB.seatId);
  assert.equal(rooms.get(code).hostId, seatB.seatId);

  room.pending.until = Date.now() - 1;
  room.pending.hold = true;
  const waiting = (await H.api(base, 'GET', `/api/state?code=${code}&seat=${seatA.seatId}`)).json;
  assert.equal(waiting.started, false);
  assert.equal(rooms.get(code).players.filter((p) => p.isBot).length, 0);

  const watch = (await H.api(base, 'POST', '/api/player-of-month/watch', { name: 'GuestEye' })).json;
  assert.equal(watch.spectator, true);
  await H.api(base, 'GET', `/api/state?code=${code}&seat=${watch.seatId}`);
  const lobby = (await H.api(base, 'GET', '/api/player-of-month')).json;
  assert.equal(lobby.tiebreak.watchingCount, 1);

  await H.api(base, 'POST', '/api/room/ready', { code, seat: seatA.seatId }, a.cookie);
  const started = await H.api(base, 'POST', '/api/room/ready', { code, seat: seatB.seatId }, b.cookie);
  assert.equal(started.json.started, true);
  const live = rooms.get(code);
  assert.equal(live.state.dealer, live.players.findIndex((p) => p.id === live.hostId));
  assert.notEqual(live.state.turn, live.state.dealer);

  const view = (await H.api(base, 'GET', `/api/state?code=${code}&seat=${watch.seatId}`)).json;
  assert.equal(view.spectator, true);
  assert.equal(view.watchingCount, 1);
  assert.deepEqual(view.yourHand, []);
  assert.equal(view.isYourTurn, false);
  const draw = await H.api(base, 'POST', '/api/draw', { code, seat: watch.seatId, from: 'stock' });
  assert.ok(draw.status >= 400 || draw.json.success === false || draw.json.error);

  await H.api(base, 'POST', '/api/room/leave', { code, seat: watch.seatId });
  const after = (await H.api(base, 'GET', '/api/player-of-month')).json;
  assert.equal(after.tiebreak.watchingCount, 0);
}));

test('Tiebreak winner is crowned and the match writes no monthly XP', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const { a, b } = await seedTie(base);
  let board = (await H.api(base, 'GET', '/api/player-of-month')).json;
  const slot = board.tiebreak.slots[0];
  await H.api(base, 'POST', '/api/player-of-month/pick', { slots: [slot] }, a.cookie);
  board = (await H.api(base, 'POST', '/api/player-of-month/pick', { slots: [slot] }, b.cookie)).json;
  const code = board.tiebreak.roomCode;
  const seatA = (await H.api(base, 'POST', '/api/player-of-month/sit', {}, a.cookie)).json;
  const seatB = (await H.api(base, 'POST', '/api/player-of-month/sit', {}, b.cookie)).json;
  await H.api(base, 'POST', '/api/room/ready', { code, seat: seatA.seatId }, a.cookie);
  await H.api(base, 'POST', '/api/room/ready', { code, seat: seatB.seatId }, b.cookie);
  const room = rooms.get(code);
  const before = _internals.playerOfMonth.monthData('2026-12');
  room.match.gameOver = true;
  room.match.winner = room.players.findIndex((p) => p.accountId === a.id);
  _internals.awardMatchXp(room);
  const after = (await H.api(base, 'GET', '/api/player-of-month')).json;
  assert.equal(after.crowned.accountId, a.id);
  assert.equal(after.crowned.reason, 'tiebreak');
  // The crown is worn during the following PT month, not on Tiebreak day.
  assert.equal(after.reigningAccountId, null);
  _internals.playerOfMonth.setNow(() => Date.UTC(2027, 0, 2, 20, 0, 0));
  const january = (await H.api(base, 'GET', '/api/player-of-month')).json;
  assert.equal(january.reigningAccountId, a.id);
  const me = (await H.api(base, 'GET', '/api/auth/me', null, a.cookie)).json;
  assert.equal(me.account.goldenCrown, true);
  assert.equal(me.goldenCrownAccountId, a.id);
  const month = _internals.playerOfMonth.monthData('2026-12');
  assert.deepEqual(month.accounts, before.accounts || {});
}));
});
