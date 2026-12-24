'use strict';

// Dec 19, 2026 (Dannel): Minus 10 and Chinchon award 750 XP for a win and
// 250 XP for playing the full match. Dec 20, 2026: Classic is 250 / 500 / 1,000.
// Same hooks as Classic: awarded once at match end, win and finish never stack.
process.env.CHINCHON_COINS = 'off';

const test = require('node:test');
const assert = require('node:assert');
const xp = require('../src/xp');
const { rooms, _internals } = require('../server');
const { createRoom, accounts, awardMatchXp } = _internals;

// Same seat drop as POST /api/room/leave (removePlayer): the leaver is gone
// from the room, so they are not in the award list when the match ends.
function leaveSeat(room, seatIndex) {
  room.players.splice(seatIndex, 1);
  if (room.match) {
    room.match.players.splice(seatIndex, 1);
    room.match.winner = null;
    room.match.chinchonWinner = false;
    room.match.gameOver = room.players.length < 2;
  }
}

let n = 0;
function makeAccount(name) {
  n += 1;
  const email = `mxp${n}@x.co`;
  const r = accounts.requestCode(email, `ip-${email}`);
  const v = accounts.verifyCode(email, r.code, `ip-${email}`);
  return accounts.claimName(v.token, name, true, { dateOfBirth: '1990-01-15' }).account.id;
}

function finished(gameMode, extra = {}) {
  return {
    gameOver: true,
    winner: 0,
    chinchonWinner: false,
    gameMode,
    players: [{}, {}, {}],
    ...extra,
  };
}

const seats3 = [{ accountId: 'a' }, { accountId: 'b' }, { accountId: 'c' }];

test('Classic XP amounts are 250 finish, 500 win, 1,000 Chinchon close', () => {
  assert.strictEqual(xp.XP_FINISH, 250);
  assert.strictEqual(xp.XP_WIN, 500);
  assert.strictEqual(xp.XP_CHINCHON, 1000);
  assert.strictEqual(xp.XP_FINISH_MODES, 250);
  assert.strictEqual(xp.XP_WIN_MODES, 750);
  assert.deepStrictEqual(
    xp.matchAwards(finished('classic'), seats3).map((a) => [a.xp, a.reason]),
    [[500, 'win'], [250, 'finish'], [250, 'finish']],
  );
  assert.deepStrictEqual(
    xp.matchAwards(finished(undefined), seats3).map((a) => a.xp),
    [500, 250, 250],
    'a match with no gameMode stays Classic',
  );
  assert.deepStrictEqual(
    xp.matchAwards(finished('classic', { chinchonWinner: true }), seats3).map((a) => [a.xp, a.reason]),
    [[1000, 'chinchon'], [250, 'finish'], [250, 'finish']],
  );
});

for (const mode of ['minus10', 'chinchon']) {
  test(`${mode}: winner 750, everyone else 250; amounts do not stack`, () => {
    assert.deepStrictEqual(
      xp.matchAwards(finished(mode), seats3).map((a) => [a.accountId, a.xp, a.reason]),
      [['a', 750, 'win'], ['b', 250, 'finish'], ['c', 250, 'finish']],
    );
    const winnerOnly = xp.matchAwards(finished(mode), seats3).find((a) => a.reason === 'win');
    assert.strictEqual(winnerOnly.xp, 750, 'the winner gets 750, not 750+250');
  });

  test(`${mode}: a 7-card close is a normal 750 win, not Classic 1,000`, () => {
    assert.deepStrictEqual(
      xp.matchAwards(finished(mode, { chinchonWinner: true }), seats3).map((a) => [a.xp, a.reason]),
      [[750, 'win'], [250, 'finish'], [250, 'finish']],
    );
  });

  test(`${mode}: an eliminated player who stays to the end still gets 250`, () => {
    const match = finished(mode, { players: [{}, { out: true }, {}] });
    assert.deepStrictEqual(
      xp.matchAwards(match, seats3).map((a) => a.xp),
      [750, 250, 250],
    );
  });

  test(`${mode}: guests, bots, spectators, tutorials, unfinished and winnerless games get nothing`, () => {
    const done = finished(mode);
    const awards = xp.matchAwards(done, [
      { accountId: 'a' },
      { name: 'guest' },
      { isBot: true, accountId: 'x' },
    ]);
    assert.deepStrictEqual(awards.map((a) => a.accountId), ['a']);
    assert.deepStrictEqual(xp.matchAwards(done, [{ accountId: 'a', spectator: true }, { accountId: 'b' }, { accountId: 'c' }]).map((a) => a.accountId), ['b', 'c']);
    assert.deepStrictEqual(xp.matchAwards({ ...done, gameOver: false }, seats3), []);
    assert.deepStrictEqual(xp.matchAwards({ ...done, winner: null }, seats3), [], 'away auto-end');
    assert.deepStrictEqual(xp.matchAwards(done, seats3, { tutorial: true }), []);
  });
}

test('server: Classic awardMatchXp pays 500 / 250', () => {
  const room = createRoom({ mode: 'solo', name: 'ClassicWin', bots: 2 });
  const w = makeAccount('ClWin');
  const l = makeAccount('ClLose');
  room.players[0].accountId = w;
  room.players[1].isBot = false;
  room.players[1].accountId = l;
  room.match.gameOver = true;
  room.match.winner = 0;
  awardMatchXp(room);
  assert.strictEqual(accounts.get(w).xp, 500);
  assert.strictEqual(accounts.get(l).xp, 250);
  rooms.delete(room.code);
});

test('server: Classic Chinchon close pays 1,000 to the closer and 250 to a finisher', () => {
  const room = createRoom({ mode: 'solo', name: 'ClassicChin', bots: 2 });
  const w = makeAccount('ClChin');
  const l = makeAccount('ClChinLose');
  room.players[0].accountId = w;
  room.players[1].isBot = false;
  room.players[1].accountId = l;
  room.match.gameOver = true;
  room.match.winner = 0;
  room.match.chinchonWinner = true;
  awardMatchXp(room);
  assert.strictEqual(accounts.get(w).xp, 1000);
  assert.strictEqual(accounts.get(l).xp, 250);
  rooms.delete(room.code);
});

test('server: Classic player who leaves mid-game still earns nothing', () => {
  const room = createRoom({ mode: 'solo', name: 'ClStay', bots: 2 });
  const stay = makeAccount('ClStayer');
  const quit = makeAccount('ClQuit');
  room.players[0].accountId = stay;
  room.players[1].isBot = false;
  room.players[1].accountId = quit;
  leaveSeat(room, 1);
  room.match.gameOver = true;
  room.match.winner = 0;
  room.match.xp = null;
  awardMatchXp(room);
  assert.strictEqual(accounts.get(quit).xp, 0);
  assert.strictEqual(accounts.get(stay).xp, 500);
  rooms.delete(room.code);
});

for (const mode of ['minus10', 'chinchon']) {
  test(`server: ${mode} awardMatchXp pays 750 to the winner and 250 to a finisher`, () => {
    const room = createRoom({ mode: 'solo', name: 'ModeWin', bots: 2, gameMode: mode });
    const w = makeAccount(mode === 'minus10' ? 'M10Win' : 'ChWin');
    const l = makeAccount(mode === 'minus10' ? 'M10Lose' : 'ChLose');
    room.players[0].accountId = w;
    room.players[1].isBot = false;
    room.players[1].accountId = l;
    assert.strictEqual(room.match.gameMode, mode);
    room.match.gameOver = true;
    room.match.winner = 0;
    awardMatchXp(room);
    assert.strictEqual(accounts.get(w).xp, 750);
    assert.strictEqual(accounts.get(l).xp, 250);
    awardMatchXp(room);
    assert.strictEqual(accounts.get(w).xp, 750, 'counted once');
    rooms.delete(room.code);
  });

  test(`server: ${mode} player who leaves mid-game earns nothing; the stayer still finishes`, () => {
    const room = createRoom({ mode: 'solo', name: 'Stay', bots: 2, gameMode: mode });
    const stay = makeAccount(mode === 'minus10' ? 'M10Stay' : 'ChStay');
    const quit = makeAccount(mode === 'minus10' ? 'M10Quit' : 'ChQuit');
    room.players[0].accountId = stay;
    room.players[1].isBot = false;
    room.players[1].accountId = quit;
    leaveSeat(room, 1);
    assert.strictEqual(room.players.length, 2, 'the match can still finish');
    room.match.gameOver = true;
    room.match.winner = 0;
    room.match.xp = null;
    awardMatchXp(room);
    assert.strictEqual(accounts.get(quit).xp, 0, 'leaving before the end pays nothing');
    assert.strictEqual(accounts.get(stay).xp, 750);
    rooms.delete(room.code);
  });

  test(`server: ${mode} stand-in for 3 rounds still earns no XP; others keep the new amounts`, () => {
    const room = createRoom({ mode: 'solo', name: 'Away3', bots: 1, gameMode: mode });
    const away = makeAccount(mode === 'minus10' ? 'M10Away' : 'ChAway');
    const stay = makeAccount(mode === 'minus10' ? 'M10Keep' : 'ChKeep');
    room.players[0].accountId = away;
    room.players[1].isBot = false;
    room.players[1].accountId = stay;
    _internals.startStandIn(room, 0);
    _internals.countStandInRounds(room);
    _internals.countStandInRounds(room);
    _internals.countStandInRounds(room);
    assert.strictEqual(_internals.lostXpToStandIn(room.match, 0), true);
    room.match.gameOver = true;
    room.match.winner = 0;
    awardMatchXp(room);
    assert.strictEqual(accounts.get(away).xp, 0);
    assert.strictEqual(accounts.get(stay).xp, 250);
    rooms.delete(room.code);
  });
}

test('table win XP comes from the same award amounts as matchAwards', () => {
  assert.strictEqual(xp.amountsFor('classic').win, 500);
  assert.strictEqual(xp.amountsFor('classic').finish, 250);
  assert.strictEqual(xp.amountsFor('classic').chinchon, 1000);
  assert.strictEqual(xp.amountsFor('minus10').win, 750);
  assert.strictEqual(xp.amountsFor('minus10').finish, 250);
  assert.strictEqual(xp.amountsFor('chinchon').win, 750);
  assert.strictEqual(xp.amountsFor('chinchon').finish, 250);
  assert.strictEqual(xp.amountsFor(undefined).win, 500);
  assert.strictEqual(xp.extraMode('classic'), false);
  assert.strictEqual(xp.extraMode('minus10'), true);
  assert.strictEqual(xp.extraMode('chinchon'), true);
});

test('Classic table header copy is 500 XP to win / 500 XP por ganar from the win amount', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const labels = [...APP.matchAll(/xpToWin: '([^']+)'/g)].map((m) => m[1]);
  assert.deepStrictEqual(labels, ['{n} XP to win', '{n} XP por ganar']);
  assert.strictEqual(labels[0].replace('{n}', String(xp.amountsFor('classic').win)), '500 XP to win');
  assert.strictEqual(labels[1].replace('{n}', String(xp.amountsFor('classic').win)), '500 XP por ganar');
  assert.strictEqual(labels[0].replace('{n}', String(xp.amountsFor('minus10').win)), '750 XP to win');
  assert.strictEqual(labels[1].replace('{n}', String(xp.amountsFor('minus10').win)), '750 XP por ganar');
  assert.strictEqual(labels[0].replace('{n}', String(xp.amountsFor('chinchon').win)), '750 XP to win');
  assert.strictEqual(labels[1].replace('{n}', String(xp.amountsFor('chinchon').win)), '750 XP por ganar');
  assert.doesNotMatch(labels[1], /[áéíóúÁÉÍÓÚüÜ]/);
});

test('family bots use the same Minus 10 / Chinchon amounts', () => {
  const { createBotRecords, findFamilyBot } = require('../src/family-bots');
  const recs = createBotRecords();
  const sun = findFamilyBot('Sunilde.Bot');
  const gri = findFamilyBot('Grisel.Bot');
  const seats = [
    { isBot: true, bot: sun },
    { isBot: true, bot: gri },
  ];
  recs.recordMatch({ gameOver: true, winner: 0, chinchonWinner: false, gameMode: 'minus10', players: [{}, {}] }, seats);
  assert.strictEqual(recs.get(sun.name).xp, 750);
  assert.strictEqual(recs.get(gri.name).xp, 250);
  recs.recordMatch({ gameOver: true, winner: 1, chinchonWinner: false, gameMode: 'chinchon', players: [{}, {}] }, seats);
  assert.strictEqual(recs.get(sun.name).xp, 1000);
  assert.strictEqual(recs.get(gri.name).xp, 1000);
  recs.recordMatch({ gameOver: true, winner: 0, chinchonWinner: true, gameMode: 'classic', players: [{}, {}] }, seats);
  assert.strictEqual(recs.get(sun.name).xp, 2000, 'Classic Chinchon close pays 1,000');
  assert.strictEqual(recs.get(gri.name).xp, 1250, 'Classic finisher after the extra-mode games gets 250');
});
