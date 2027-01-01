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
  assert.strictEqual(CONFIG.topN, 3);
  assert.strictEqual(CONFIG.firstMonth, '2027-01');
  assert.strictEqual(CONFIG.crownPrizeXp, 1500);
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

test('December 2026 is never closed, crowned, or paid', () => {
  const store = createStore();
  const skipped = store.recordMatch({
    matchKey: 'DEC:never',
    at: Date.UTC(2026, 11, 20, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 900, [BEA]: 100 },
  });
  assert.strictEqual(skipped.skipped, 'before-launch');
  const january = store.board({ at: Date.UTC(2027, 0, 12, 20, 0, 0), lookup });
  assert.strictEqual(january.crowned, null);
  assert.strictEqual(january.tiebreak, null);
  assert.strictEqual(january.launchNote, true);
  assert.strictEqual(january.reigningAccountId, null);
  assert.deepStrictEqual(january.podium, { first: null, second: null, third: null });
  assert.strictEqual(store.monthData('2026-12').accounts[ANA], undefined);
  const february = store.board({ at: Date.UTC(2027, 1, 1, 8, 0, 0), lookup });
  assert.strictEqual(february.crowned, null);
  assert.strictEqual(february.tiebreak, null);
  assert.strictEqual(february.launchNote, true);
});

test('the launch note stays until the first crown is awarded', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'JAN:launch',
    at: Date.UTC(2027, 0, 12, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 750, [BEA]: 250 },
  });
  const before = store.board({ at: Date.UTC(2027, 0, 20, 20, 0, 0), lookup });
  assert.strictEqual(before.launchNote, true);
  assert.strictEqual(before.crownPrizeXp, 1500);
  const crowned = store.board({ at: Date.UTC(2027, 1, 1, 8, 0, 0), lookup });
  assert.strictEqual(crowned.crowned.accountId, ANA);
  assert.strictEqual(crowned.launchNote, false);
});

test('last month crowns a winner only after that Pacific month has closed', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'DEC:1',
    at: Date.UTC(2027, 0, 31, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 750, [BEA]: 250 },
  });
  const stillJanuary = store.board({ at: Date.UTC(2027, 1, 1, 7, 0, 0), lookup });
  assert.strictEqual(stillJanuary.month, '2027-01');
  assert.strictEqual(stillJanuary.crowned, null);
  const february = store.board({ at: Date.UTC(2027, 1, 1, 8, 0, 0), lookup });
  assert.strictEqual(february.month, '2027-02');
  assert.strictEqual(february.crowned.accountId, ANA);
  assert.strictEqual(february.crowned.xp, 750);
  assert.strictEqual(february.crowned.month, '2027-01');
});

test('a closed-month XP tie stays pending instead of crowning reached-first', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'DEC:tie',
    at: Date.UTC(2027, 0, 20, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 500, [BEA]: 500 },
  });
  const stillDecember = store.board({ at: Date.UTC(2027, 0, 31, 20, 0, 0), lookup });
  assert.strictEqual(stillDecember.tiebreak, null);
  // 2027-01-01 02:00 PT, after the month closed at 00:00 PT.
  const closed = store.board({
    at: Date.UTC(2027, 1, 1, 10, 0, 0),
    lookup,
    realXpOf: (id) => (id === BEA ? 4000 : 1000),
  });
  assert.strictEqual(closed.crowned, null);
  assert.strictEqual(closed.tiebreak.status, 'pending');
  assert.strictEqual(closed.tiebreak.month, '2027-01');
  assert.deepStrictEqual(closed.tiebreak.players.map((p) => p.accountId).sort(), [ANA, BEA].sort());
  assert.strictEqual(closed.tiebreak.hostAccountId, BEA);
  assert.strictEqual(closed.tiebreak.slots.length, 3);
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

test('last-day XP still counts because the tie uses the whole closed month', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'DEC:early',
    at: Date.UTC(2027, 0, 20, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 500, [BEA]: 500 },
  });
  store.recordMatch({
    matchKey: 'DEC:lastday',
    at: Date.UTC(2027, 0, 31, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: CAI }],
    xpByAccount: { [ANA]: 400, [CAI]: 100 },
  });
  const board = store.board({ at: Date.UTC(2027, 1, 1, 10, 0, 0), lookup, realXpOf: () => 0 });
  assert.strictEqual(board.crowned.accountId, ANA);
  assert.strictEqual(board.crowned.xp, 900);
  assert.strictEqual(board.tiebreak, null);
});

test('slot generation offers 3 next-day times at least 3 hours apart in each zone', () => {
  const { proposeSlots, monthEndMs, nextDayEndMs, monthKey } = require('../src/player-of-month');
  const start = monthEndMs('2027-01');
  const end = nextDayEndMs(start);
  const slots = proposeSlots(start, end, ['America/Los_Angeles', 'America/New_York'], start);
  assert.strictEqual(slots.length, 3);
  assert.ok(slots[1] - slots[0] >= 3 * 60 * 60 * 1000);
  assert.ok(slots[2] - slots[1] >= 3 * 60 * 60 * 1000);
  assert.strictEqual(monthKey(slots[0]), '2027-02');
  assert.ok(slots[2] < end);
  const ptDay = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  for (const slot of slots) assert.strictEqual(ptDay(slot), '2027-02-01');
  for (const slot of slots) {
    for (const tz of ['America/Los_Angeles', 'America/New_York']) {
      const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(slot)));
      assert.ok(hour >= 10 && hour <= 22, `${tz} hour ${hour}`);
    }
  }
});

test('Tiebreak slots stay on the next PT day even when that hour is the next UTC date', () => {
  const { proposeSlots, monthEndMs, nextDayEndMs } = require('../src/player-of-month');
  const start = monthEndMs('2027-02');
  const end = nextDayEndMs(start);
  // 08:00 PT on March 1. A 4:00 PM PT slot is already March 2 in UTC.
  const at = Date.UTC(2027, 2, 1, 16, 0, 0);
  const slots = proposeSlots(start, end, ['America/Los_Angeles', 'America/New_York'], at);
  const ptDay = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  const ptHour = (ms) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms)));
  assert.strictEqual(slots.length, 3);
  assert.ok(slots[1] - slots[0] >= 3 * 60 * 60 * 1000);
  assert.ok(slots[2] - slots[1] >= 3 * 60 * 60 * 1000);
  for (const slot of slots) {
    assert.strictEqual(ptDay(slot), '2027-03-01');
    assert.ok(slot >= start && slot < end);
    assert.notStrictEqual(slot, end);
    assert.ok(ptHour(slot) >= 0 && ptHour(slot) <= 23);
  }
  assert.ok(slots.some((slot) => new Date(slot).getUTCDate() === 2), 'expected a late PT slot that is already the next UTC date');
  assert.ok(!slots.includes(end));
  assert.strictEqual(ptDay(end), '2027-03-02');
});

test('each player chooses exactly 2 slots and the earliest common slot is the match', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'DEC:tie2',
    at: Date.UTC(2027, 0, 18, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 500, [BEA]: 500 },
  });
  const at = Date.UTC(2027, 1, 1, 10, 0, 0);
  const board = store.board({ at, lookup, realXpOf: () => 0 });
  const [a, b, c] = board.tiebreak.slots;
  assert.strictEqual(store.pickTiebreakSlots('2027-01', ANA, [a], at).pickError, 'choose-two');
  store.pickTiebreakSlots('2027-01', ANA, [a, b], at);
  store.pickTiebreakSlots('2027-01', BEA, [b, c], at);
  const agreed = store.board({ at, lookup, realXpOf: () => 0 });
  assert.strictEqual(agreed.tiebreak.agreedAt, b);
  assert.ok(agreed.tiebreak.deadlineAt === a - 60 * 60 * 1000);
});

test('no response by the deadline forfeits and the other player is crowned, forfeiter 2nd', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'DEC:tie-miss',
    at: Date.UTC(2027, 0, 18, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 500, [BEA]: 500 },
  });
  const at = Date.UTC(2027, 1, 1, 10, 0, 0);
  const board = store.board({ at, lookup, realXpOf: () => 0 });
  store.pickTiebreakSlots('2027-01', ANA, board.tiebreak.slots.slice(0, 2), at);
  const after = store.board({ at: board.tiebreak.deadlineAt, lookup, realXpOf: () => 0 });
  assert.strictEqual(after.crowned.accountId, ANA);
  assert.strictEqual(after.crowned.reason, 'forfeit');
  assert.strictEqual(after.crowned.runnerUp.accountId, BEA);
});

test('if every tied player misses the deadline, most wins then reached-first decides', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'DEC:a',
    at: Date.UTC(2027, 0, 10, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: CAI }],
    xpByAccount: { [ANA]: 500, [CAI]: 250 },
  });
  store.recordMatch({
    matchKey: 'DEC:b',
    at: Date.UTC(2027, 0, 12, 20, 0, 0),
    winnerSeat: 1,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 0, [BEA]: 500 },
  });
  const open = store.board({ at: Date.UTC(2027, 1, 1, 10, 0, 0), lookup, realXpOf: () => 0 });
  const after = store.board({ at: open.tiebreak.deadlineAt, lookup, realXpOf: () => 0 });
  assert.strictEqual(after.crowned.accountId, ANA);
  assert.strictEqual(after.crowned.reason, 'fallback');
  assert.strictEqual(after.crowned.runnerUp.accountId, BEA);
});

test('a no-show 10 minutes after the agreed time forfeits and takes 2nd', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'DEC:tie3',
    at: Date.UTC(2027, 0, 18, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }],
    xpByAccount: { [ANA]: 500, [BEA]: 500 },
  });
  const at = Date.UTC(2027, 1, 1, 10, 0, 0);
  const board = store.board({ at, lookup, realXpOf: () => 0 });
  const slots = board.tiebreak.slots;
  store.pickTiebreakSlots('2027-01', ANA, [slots[0], slots[1]], at);
  store.pickTiebreakSlots('2027-01', BEA, [slots[0], slots[2]], at);
  const agreed = store.board({ at, lookup, realXpOf: () => 0 });
  store.noteTiebreakPresence('2027-01', ANA, agreed.tiebreak.agreedAt);
  const crowned = store.board({ at: agreed.tiebreak.agreedAt + 10 * 60 * 1000, lookup, realXpOf: () => 0 });
  assert.strictEqual(crowned.crowned.accountId, ANA);
  assert.strictEqual(crowned.crowned.reason, 'forfeit');
  assert.strictEqual(crowned.crowned.runnerUp.accountId, BEA);
});

test('next month, 2nd wears silver and 3rd wears bronze, keyed by account id', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'JAN:podium',
    at: Date.UTC(2027, 0, 12, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }, { accountId: CAI }],
    xpByAccount: { [ANA]: 900, [BEA]: 500, [CAI]: 250 },
  });
  const february = Date.UTC(2027, 1, 10, 20, 0, 0);
  store.board({ at: february, lookup });
  assert.deepStrictEqual(store.reigningPodium(february), { first: ANA, second: BEA, third: CAI });
});

test('a forfeit that drops a player to 2nd gives that account the silver badge', () => {
  const store = createStore();
  store.recordMatch({
    matchKey: 'DEC:forfeit-podium',
    at: Date.UTC(2027, 0, 18, 20, 0, 0),
    winnerSeat: 0,
    seats: [{ accountId: ANA }, { accountId: BEA }, { accountId: CAI }],
    xpByAccount: { [ANA]: 500, [BEA]: 500, [CAI]: 250 },
  });
  const at = Date.UTC(2027, 1, 1, 10, 0, 0);
  const board = store.board({ at, lookup, realXpOf: () => 0 });
  store.pickTiebreakSlots('2027-01', ANA, board.tiebreak.slots.slice(0, 2), at);
  store.board({ at: board.tiebreak.deadlineAt, lookup, realXpOf: () => 0 });
  const february = Date.UTC(2027, 1, 2, 20, 0, 0);
  const podium = store.reigningPodium(february);
  assert.strictEqual(podium.first, ANA);
  assert.strictEqual(podium.second, BEA);
  assert.strictEqual(podium.third, CAI);
});

test('the board lists only the top 3 players', () => {
  const store = createStore();
  const ids = [ANA, BEA, CAI, 'acc_DeeMonthPlay04'];
  ids.forEach((id, i) => {
    store.recordMatch({
      matchKey: 'TOP:' + id,
      at: Date.UTC(2027, 0, 10 + i, 20, 0, 0),
      winnerSeat: 0,
      seats: [{ accountId: id }, { accountId: ANA === id ? BEA : ANA }],
      xpByAccount: { [id]: 1000 - i * 100, [ANA === id ? BEA : ANA]: 10 },
    });
  });
  const board = store.board({
    at: Date.UTC(2027, 0, 20, 20, 0, 0),
    lookup: (id) => lookup(id) || { name: id, level: 1 },
  });
  assert.strictEqual(board.leaders.length, 3);
  assert.deepStrictEqual(board.leaders.map((r) => r.accountId), [ANA, BEA, CAI]);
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
