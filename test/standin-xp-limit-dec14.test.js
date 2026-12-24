'use strict';
// Dec 14, 2026 (Dannel): "put a limit because people could leave their bots just
// to gain XP all the time" -> "The bot keeps playing, but they get no win, XP or
// coins". After a stand-in has covered a seat for 3 rounds of a match, the bot
// plays on but that seat earns nothing for the match, even if the player returns.
// (Matches pay XP only; no coins or win stats are awarded per match.)
delete process.env.CHINCHON_COINS;
const test = require('node:test');
const assert = require('node:assert');
const { rooms, _internals } = require('../server');
const { createRoom, accounts, awardMatchXp, countStandInRounds, lostXpToStandIn, startStandIn, STANDIN_XP_ROUNDS } = _internals;

let n = 0;
function makeAccount(name) {
  n += 1;
  const email = `sx${n}@x.co`;
  const r = accounts.requestCode(email, `ip-${email}`);
  const v = accounts.verifyCode(email, r.code, `ip-${email}`);
  return accounts.claimName(v.token, name, true, { dateOfBirth: '1990-01-15' }).account.id;
}
function table() {
  const room = createRoom({ mode: 'solo', name: 'Away', bots: 2 });
  room.players[1].isBot = false; // a second human in seat 1
  return room;
}
const winBy = (room, seat) => { room.match.gameOver = true; room.match.winner = seat; room.match.xp = null; };

test('the limit is 3 rounds', () => assert.strictEqual(STANDIN_XP_ROUNDS, 3));

test('2 rounds covered by the bot: the player still gets the win XP', () => {
  const room = table();
  const a = makeAccount('Twoaway'); room.players[0].accountId = a;
  startStandIn(room, 0); countStandInRounds(room); countStandInRounds(room);
  assert.strictEqual(lostXpToStandIn(room.match, 0), false);
  winBy(room, 0); awardMatchXp(room);
  assert.strictEqual(accounts.get(a).xp, 500);
  rooms.delete(room.code);
});

test('3 rounds covered: the bot plays on, but no XP, even after coming back; others are unaffected', () => {
  const room = table();
  const a = makeAccount('Threeaway'); const b = makeAccount('Stayer');
  room.players[0].accountId = a; room.players[1].accountId = b;
  startStandIn(room, 0);
  countStandInRounds(room); countStandInRounds(room);
  room.players[0].standIn = false; // back for a moment...
  countStandInRounds(room); // a round the owner played all of
  assert.strictEqual(lostXpToStandIn(room.match, 0), false, 'a round fully played by the owner does not count');
  startStandIn(room, 0); countStandInRounds(room);
  assert.strictEqual(lostXpToStandIn(room.match, 0), true);
  room.players[0].standIn = false; // came back for the end
  winBy(room, 0); awardMatchXp(room);
  assert.strictEqual(accounts.get(a).xp, 0, 'no win XP');
  assert.strictEqual(accounts.get(b).xp, 250, 'the other human still finishes');
  rooms.delete(room.code);
});

test('a round the bot covered only briefly still counts; a new match starts the count again', () => {
  const room = table();
  startStandIn(room, 0); room.players[0].standIn = false; // took one turn, owner back
  countStandInRounds(room);
  assert.strictEqual(room.match.standInRounds[0], 1);
  room.match = require('../src/match').createMatch(room.players.map((p) => p.name));
  assert.strictEqual(lostXpToStandIn(room.match, 0), false);
  rooms.delete(room.code);
});

test('the table is told when a bot takes over: a "standin" notice, EN and ES without accents', () => {
  const fs = require('fs'); const path = require('path');
  const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const room = table();
  room.backNotices = [];
  startStandIn(room, 0);
  const n = room.backNotices[room.backNotices.length - 1];
  assert.strictEqual(n.kind, 'standin');
  assert.strictEqual(n.seat, 0);
  const served = _internals.serialize(room, room.players[1].id).backNotices;
  assert.ok(served.some((x) => x.kind === 'standin' && x.seat === 0), 'served to the others');
  assert.match(APP, /playerStandIn: '\{name\} dropped\. A bot is playing for them\.'/);
  assert.match(APP, /playerStandIn: '\{name\} se desconecto\. Un bot juega en su lugar\.'/);
  assert.match(APP, /n\.kind === 'standin' \? 'playerStandIn' : 'playerBack'/);
  rooms.delete(room.code);
});
