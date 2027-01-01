'use strict';

// R40 (Oct 2, 2026): the pre-start countdown for a new multi room is 60s,
// public or private. The rematch window is a separate timer (R66, 15s).

const assert = require('node:assert');
const test = require('node:test');
const { createServer, rooms } = require('../server');

let server;
let base;

function post(path, body) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => r.json());
}

test.before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { if (server) server.close(); });

for (const visibility of ['public', 'private']) {
  test(`R40: a new ${visibility} room counts down from 60s`, async () => {
    const before = Date.now();
    const created = await post('/api/room/new', { mode: 'multi', name: 'Host', visibility });
    assert.ok(created.pending, 'room is waiting on a countdown');
    assert.strictEqual(created.pending.secondsLeft, 60);
    const room = rooms.get(created.code);
    const ms = room.pending.until - before;
    assert.ok(ms > 59000 && ms <= 60000 + 1000, `countdown is ~60000ms, got ${ms}`);
  });
}

test('R66: post-game rematch wait is 15000ms', async () => {
  const created = await post('/api/room/new', { mode: 'solo', name: 'You', bots: 1 });
  const room = rooms.get(created.code);
  room.match.gameOver = true; // end the match so Play again can be called
  const before = Date.now();
  const rematch = await post('/api/room/rematch', { code: created.code, seat: created.seatId });
  assert.ok(rematch.pending, 'rematch opened a pending window');
  const ms = room.pending.until - before;
  assert.ok(ms > 14000 && ms <= 15000 + 1000, `rematch wait is ~15000ms, got ${ms}`);
  const state = await fetch(`${base}/api/state?code=${created.code}&seat=${created.seatId}`).then((r) => r.json());
  assert.ok(state.pending, 'client view includes the rematch countdown');
  assert.strictEqual(state.pending.secondsLeft, 15);
  assert.ok(state.gameOver, 'scores stay on the results screen during the wait');
});
