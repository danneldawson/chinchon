'use strict';

// Player of the Month ranking (Jan 1, 2027): monthly play XP in Pacific time,
// owner and bots excluded, test-level boosts ignored, first to the total wins ties.

const test = require('node:test');
const assert = require('node:assert/strict');
const { ADMIN_ACCOUNT_ID } = require('../src/accounts');
const {
  createStore, monthKey, previousMonthKey, rankMonth, CONFIG,
} = require('../src/player-of-month');

const ANA = 'acc_AnaMonthPlay01';
const BEA = 'acc_BeaMonthPlay02';
const CAI = 'acc_CaiMonthPlay03';
const BOT = 'acc_BotShouldSkip';

function lookup(id) {
  const names = {
    [ANA]: { name: 'Ana', handle: 'ana', level: 4 },
    [BEA]: { name: 'Bea', handle: 'bea', level: 7 },
    [CAI]: { name: 'Cai', handle: 'cai', level: 2 },
    [ADMIN_ACCOUNT_ID]: { name: 'RenamedOwner', handle: 'dan', level: 22 },
  };
  return names[id] || null;
}

test('config ranks by monthly play XP and excludes the owner by account id', () => {
  assert.strictEqual(CONFIG.timeZone, 'America/Los_Angeles');
  assert.strictEqual(CONFIG.rankBy, 'monthlyPlayXp');
  assert.strictEqual(CONFIG.topN, 5);
  assert.deepStrictEqual(CONFIG.excludeAccountIds, [ADMIN_ACCOUNT_ID]);
});

test('Pacific month boundary: 07:59 UTC on Feb 1 is still January in PT', () => {
  // 2027-02-01 07:59:59 UTC = 2027-01-31 23:59:59 PST
  assert.strictEqual(monthKey(Date.UTC(2027, 1, 1, 7, 59, 59)), '2027-01');
  assert.strictEqual(monthKey(Date.UTC(2027, 1, 1, 8, 0, 0)), '2027-02');
  assert.strictEqual(previousMonthKey('2027-01'), '2026-12');
});

test('ranking uses monthly play XP, then whoever reached that total first', () => {
  const ranked = rankMonth({
    accounts: {
      [ANA]: { xp: 1000, wins: 2, games: 4, reachedAt: 200 },
      [BEA]: { xp: 1250, wins: 1, games: 5, reachedAt: 300 },
      [CAI]: { xp: 1000, wins: 3, games: 3, reachedAt: 100 },
    },
  }, { lookup });
  assert.deepStrictEqual(ranked.map((r) => r.accountId), [BEA, CAI, ANA]);
  assert.strictEqual(ranked[0].xp, 1250);
  assert.strictEqual(ranked[1].name, 'Cai');
});

test('owner account id, missing accounts, and zero-XP rows stay off the board', () => {
  const ranked = rankMonth({
    accounts: {
      [ADMIN_ACCOUNT_ID]: { xp: 9000, wins: 20, games: 20, reachedAt: 1 },
      [ANA]: { xp: 500, wins: 1, games: 2, reachedAt: 10 },
      [BEA]: { xp: 0, wins: 0, games: 3, reachedAt: 11 },
      acc_MissingPerson99: { xp: 800, wins: 2, games: 2, reachedAt: 12 },
    },
  }, { lookup, requireAccount: true });
  assert.deepStrictEqual(ranked.map((r) => r.accountId), [ANA]);
});

test('bots, guests, excluded owner, and duplicate match keys are not counted', () => {
  const store = createStore({ now: () => Date.UTC(2027, 0, 15, 20, 0, 0) });
  const first = store.recordMatch({
    matchKey: 'ROOM:1',
    at: Date.UTC(2027, 0, 15, 20, 0, 0),
    winnerSeat: 0,
    seats: [
      { accountId: ANA },
      { accountId: BEA },
      { isBot: true, accountId: BOT },
      { accountId: null },
      { accountId: ADMIN_ACCOUNT_ID },
    ],
    xpByAccount: { [ANA]: 500, [BEA]: 250, [BOT]: 500, [ADMIN_ACCOUNT_ID]: 500 },
  });
  assert.strictEqual(first.counted, 2);
  const dup = store.recordMatch({
    matchKey: 'ROOM:1',
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 500, [BEA]: 250 },
  });
  assert.strictEqual(dup.duplicate, true);
  const month = store.monthData('2027-01');
  assert.strictEqual(month.accounts[ANA].xp, 500);
  assert.strictEqual(month.accounts[BEA].xp, 250);
  assert.strictEqual(month.accounts[ANA].wins, 1);
  assert.strictEqual(month.accounts[BEA].games, 1);
  assert.strictEqual(month.accounts[ADMIN_ACCOUNT_ID], undefined);
  assert.strictEqual(month.accounts[BOT], undefined);
});

test('a later match that raises XP updates reachedAt; a test boost is never added', () => {
  let t = Date.UTC(2027, 0, 10, 18, 0, 0);
  const store = createStore({ now: () => t });
  store.recordMatch({
    matchKey: 'A:1',
    at: t,
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 500, [BEA]: 250 },
  });
  t = Date.UTC(2027, 0, 11, 18, 0, 0);
  store.recordMatch({
    matchKey: 'A:2',
    at: t,
    winnerSeat: 1,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 250, [BEA]: 500 },
  });
  const board = store.board({ at: t, lookup });
  assert.strictEqual(board.month, '2027-01');
  assert.strictEqual(board.leaders[0].accountId, ANA);
  assert.strictEqual(board.leaders[0].xp, 750);
  assert.strictEqual(board.leaders[1].xp, 750);
  assert.strictEqual(board.leaders[1].accountId, BEA);
  // 20 test levels would be +20,000 displayed XP; ranking must ignore that.
  assert.ok(board.leaders.every((r) => r.xp < 20000));
});

test('last month crowns a winner only after that Pacific month has closed', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'DEC:1',
    at: Date.UTC(2026, 11, 31, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 750, [BEA]: 250 },
  });
  const stillDecember = store.board({ at: Date.UTC(2027, 0, 1, 7, 0, 0), lookup });
  assert.strictEqual(stillDecember.month, '2026-12');
  assert.strictEqual(stillDecember.crowned, null);
  const january = store.board({ at: Date.UTC(2027, 0, 1, 8, 0, 0), lookup });
  assert.strictEqual(january.month, '2027-01');
  assert.strictEqual(january.crowned.accountId, ANA);
  assert.strictEqual(january.crowned.xp, 750);
  assert.strictEqual(january.crowned.month, '2026-12');
});

test('a closed-month XP tie stays pending instead of crowning reached-first', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'DEC:tie',
    at: Date.UTC(2026, 11, 20, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 500, [BEA]: 500 },
  });
  const january = store.board({
    at: Date.UTC(2027, 0, 2, 8, 0, 0),
    lookup,
    realXpOf: (id) => (id === BEA ? 4000 : 1000),
  });
  assert.strictEqual(january.crowned, null);
  assert.strictEqual(january.tiebreak.status, 'pending');
  assert.deepStrictEqual(january.tiebreak.players.map((p) => p.accountId).sort(), [ANA, BEA].sort());
  assert.strictEqual(january.tiebreak.hostAccountId, BEA);
});

test('the January winner wears the crown through February, keyed by account id', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'JAN:1',
    at: Date.UTC(2027, 0, 12, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 750, [BEA]: 250 },
  });
  const february = Date.UTC(2027, 1, 10, 20, 0, 0);
  store.board({ at: february, lookup });
  assert.strictEqual(store.reigningAccountId(february), ANA);
  store.recordMatch({
    matchKey: 'FEB:1',
    at: Date.UTC(2027, 1, 12, 20, 0, 0),
    winnerSeat: 1,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 250, [BEA]: 750 },
  });
  const march = Date.UTC(2027, 2, 10, 20, 0, 0);
  store.board({ at: march, lookup });
  assert.strictEqual(store.reigningAccountId(march), BEA);
});

test('after 7 days a pending tie falls back to whoever reached the monthly XP first', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'DEC:a',
    at: Date.UTC(2026, 11, 10, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: CAI }],
    xpByAccount: { [ANA]: 500, [CAI]: 250 },
  });
  store.recordMatch({
    matchKey: 'DEC:b',
    at: Date.UTC(2026, 11, 12, 20, 0, 0),
    winnerSeat: 1,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 0, [BEA]: 500 },
  });
  const late = store.board({ at: Date.UTC(2027, 0, 9, 8, 0, 0), lookup, realXpOf: () => 0 });
  assert.strictEqual(late.crowned.accountId, ANA);
  assert.strictEqual(late.crowned.reason, 'fallback');
});

test('abandon penalties reduce monthly play XP and persist across reload', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'potm-')), 'player-of-month.json');
  const store = createStore({ file, now: () => Date.UTC(2027, 0, 20, 12, 0, 0) });
  store.recordMatch({
    matchKey: 'M:1',
    at: Date.UTC(2027, 0, 20, 12, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 500, [BEA]: 250 },
  });
  store.recordPlayXp({ accountId: ANA, delta: -250, at: Date.UTC(2027, 0, 20, 13, 0, 0), key: 'abandon:1' });
  const again = createStore({ file });
  assert.strictEqual(again.load(), true);
  assert.strictEqual(again.monthData('2027-01').accounts[ANA].xp, 250);
});
