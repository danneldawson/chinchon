'use strict';

// Chin-Poquer Phase 1 server: tickets, guests, chips, knockouts, leaderboard.

delete process.env.CHINCHON_COINS;

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');
const poker = require('../src/poker');

test('guests cannot start Chin-Poquer; signed-up accounts get 3 daily tickets separate from coins', async () => {
  await H.withServer(createServer, async (base) => {
    rooms.clear();
    const guest = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Guestpk', gameMode: 'poker' });
    assert.strictEqual(guest.status, 403);
    assert.strictEqual(guest.json.code, 'needs-account');
    assert.match(guest.json.message.en, /Sign up for a free account to play Chin-Poquer/);

    const host = await H.signUp(base, _internals.mailer, 'poker-host@example.com', 'Pokerhost');
    const me = await H.api(base, 'GET', '/api/auth/me', null, host.cookie);
    assert.strictEqual(me.json.poker.tickets, 3);
    assert.strictEqual(me.json.poker.ticketsMax, 3);
    const coinsBefore = me.json.coins;

    const solo = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Pokerhost', gameMode: 'poker', lobbyToken: 'tok-pk' }, host.cookie);
    assert.strictEqual(solo.status, 200, JSON.stringify(solo.json));
    const view = await H.api(base, 'GET', `/api/state?code=${solo.json.code}&seat=${solo.json.seatId}`, null, host.cookie);
    assert.strictEqual(view.json.gameMode, 'poker');
    assert.strictEqual(view.json.gameModeLabel.en, 'Chin-Poquer');
    assert.ok(view.json.poker);
    assert.deepStrictEqual(view.json.poker.chips.slice(0, 1).map((n) => n <= 1000), [true]);
    assert.ok(view.json.poker.chips.every((n) => n <= 1000));
    assert.ok(view.json.poker.pot >= 50);

    const me2 = await H.api(base, 'GET', '/api/auth/me', null, host.cookie);
    assert.strictEqual(me2.json.poker.tickets, 2);
    assert.strictEqual(me2.json.coins, coinsBefore);
  });
});

test('opening Chin-Poquer table accepts check/call and bots finish betting without hanging', async () => {
  await H.withServer(createServer, async (base) => {
    rooms.clear();
    const host = await H.signUp(base, _internals.mailer, 'poker-bet@example.com', 'Pokerbet');
    const solo = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Pokerbet', gameMode: 'poker', bots: 1 }, host.cookie);
    assert.strictEqual(solo.status, 200, JSON.stringify(solo.json));
    let view = (await H.api(base, 'GET', `/api/state?code=${solo.json.code}&seat=${solo.json.seatId}`)).json;
    let guard = 0;
    while (view.poker && view.poker.betting && guard < 12) {
      guard++;
      if (view.poker.yourAction) {
        const legal = view.poker.legal || [];
        const action = legal.includes('check') ? 'check' : (legal.includes('call') ? 'call' : legal[0]);
        const acted = await H.api(base, 'POST', '/api/poker/act', { code: solo.json.code, seat: solo.json.seatId, action });
        assert.strictEqual(acted.status, 200, JSON.stringify(acted.json));
        view = acted.json;
      } else {
        view = (await H.api(base, 'GET', `/api/state?code=${solo.json.code}&seat=${solo.json.seatId}`)).json;
      }
    }
    assert.ok(guard < 12, 'betting hung');
    assert.ok(!view.poker.betting || view.poker.stage === 'play' || view.poker.stage === 'showdown' || view.roundEnd);
  });
});

test('Chin-Poquer always deals 5, even if the client sends handSize 7', async () => {
  await H.withServer(createServer, async (base) => {
    rooms.clear();
    const host = await H.signUp(base, _internals.mailer, 'poker-hand@example.com', 'Pokerhand');
    const plain = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Pokerhand', gameMode: 'poker', bots: 1 }, host.cookie);
    assert.strictEqual(plain.status, 200, JSON.stringify(plain.json));
    const plainView = await H.api(base, 'GET', `/api/state?code=${plain.json.code}&seat=${plain.json.seatId}`, null, host.cookie);
    assert.strictEqual(plainView.json.handSize, 5);
    assert.strictEqual(plainView.json.yourHand.length, 5);
    assert.strictEqual(rooms.get(plain.json.code).pokerHandSize, 5);

    const forced = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Pokerhand', gameMode: 'poker', bots: 1, handSize: 7 }, host.cookie);
    assert.strictEqual(forced.status, 200, JSON.stringify(forced.json));
    const forcedView = await H.api(base, 'GET', `/api/state?code=${forced.json.code}&seat=${forced.json.seatId}`, null, host.cookie);
    assert.strictEqual(forcedView.json.handSize, 5);
    assert.strictEqual(forcedView.json.yourHand.length, 5);
    assert.strictEqual(forcedView.json.poker.handSize, 5);
    assert.strictEqual(rooms.get(forced.json.code).state.hands[0].length, 5);
    assert.strictEqual(rooms.get(forced.json.code).cardDeck, 'classic');
  });
});

test('Chin-Poquer forces the Classic deck even when an art deck is requested', async () => {
  await H.withServer(createServer, async (base) => {
    rooms.clear();
    const host = await H.signUp(base, _internals.mailer, 'poker-deck@example.com', 'Dannel');
    const solo = await H.api(base, 'POST', '/api/room/new', {
      mode: 'solo', name: 'Dannel', gameMode: 'poker', deck: 'stained-glass',
    }, host.cookie);
    assert.strictEqual(solo.status, 200, JSON.stringify(solo.json));
    assert.strictEqual(rooms.get(solo.json.code).cardDeck, 'classic');
    const view = await H.api(base, 'GET', `/api/state?code=${solo.json.code}&seat=${solo.json.seatId}`);
    assert.strictEqual(view.json.gameMode, 'poker');
    assert.strictEqual(view.json.cardDeck, 'classic');

    const hosted = await H.api(base, 'POST', '/api/room/new', {
      mode: 'multi', name: 'Dannel', gameMode: 'poker', deck: 'americana',
    }, host.cookie);
    assert.strictEqual(hosted.status, 200, JSON.stringify(hosted.json));
    assert.strictEqual(rooms.get(hosted.json.code).cardDeck, 'classic');
    const waiting = await H.api(base, 'GET', `/api/state?code=${hosted.json.code}&seat=${hosted.json.seatId}`);
    assert.strictEqual(waiting.json.cardDeck, 'classic');
    const swapped = await H.api(base, 'POST', '/api/room/deck', {
      code: hosted.json.code, seat: hosted.json.seatId, deck: 'stained-glass',
    }, host.cookie);
    assert.strictEqual(swapped.status, 200);
    assert.strictEqual(swapped.json.cardDeck, 'classic');
    assert.strictEqual(rooms.get(hosted.json.code).cardDeck, 'classic');
  });
});

test('weekly Chin-Poquer leaderboard records a finishing stack', () => {
  const { createPokerStore } = require('../src/poker-store');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poker-week-'));
  const store = createPokerStore({ file: path.join(dir, 'poker-week.json'), now: () => Date.UTC(2026, 11, 28) });
  store.recordFinish({ accountId: 'a1', name: 'Ana', stack: 1400 });
  store.recordFinish({ accountId: 'a2', name: 'Beto', stack: 900 });
  store.recordFinish({ accountId: 'a1', name: 'Ana', stack: 1100 });
  const top = store.top();
  assert.strictEqual(top.entries[0].name, 'Ana');
  assert.strictEqual(top.entries[0].stack, 1400);
  assert.strictEqual(poker.weekId(Date.UTC(2026, 11, 28)), top.week);
});

test('three ticket consumes empty the day; coins stay untouched', async () => {
  await H.withServer(createServer, async (base) => {
    rooms.clear();
    const host = await H.signUp(base, _internals.mailer, 'poker-tix@example.com', 'Pokertix');
    for (let i = 0; i < 3; i++) {
      const solo = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Pokertix', gameMode: 'poker' }, host.cookie);
      assert.strictEqual(solo.status, 200, JSON.stringify(solo.json));
    }
    const blocked = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Pokertix', gameMode: 'poker' }, host.cookie);
    assert.strictEqual(blocked.status, 403);
    assert.strictEqual(blocked.json.code, 'no-tickets');
    const me = await H.api(base, 'GET', '/api/poker/me', null, host.cookie);
    assert.strictEqual(me.json.tickets, 0);
  });
});
