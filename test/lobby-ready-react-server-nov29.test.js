'use strict';
// Waiting room over HTTP (Nov 29, 2026, Dannel): /api/room/ready and
// /api/room/react are server-authoritative, and the pre-start state carries
// seat cards, ready counts, join toasts and reactions.

const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createServer, rooms } = require('../server');

let server; let port;
function api(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ method, hostname: '127.0.0.1', port, path, headers: data ? { 'Content-Type': 'application/json' } : {} }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => { let json = {}; try { json = JSON.parse(buf); } catch { /* keep {} */ } resolve({ status: res.statusCode, json }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const post = (p, b) => api('POST', p, b);
const view = (code, seat) => api('GET', `/api/state?code=${code}&seat=${seat}`).then((r) => r.json);

test.before(async () => { server = createServer(); await new Promise((r) => server.listen(0, r)); port = server.address().port; });
test.after(() => { if (server) server.close(); });

async function twoHumans(visibility = 'private') {
  const a = await post('/api/room/new', { mode: 'multi', name: 'Dannel', visibility, bots: 0 });
  const b = await post('/api/room/join', { code: a.json.code, name: 'Marisol' });
  return { code: a.json.code, host: a.json.seatId, guest: b.json.seatId };
}

test('state shows seat cards, the join toast and nobody ready yet', async () => {
  const { code, host } = await twoHumans();
  const v = await view(code, host);
  assert.strictEqual(v.started, false);
  assert.deepStrictEqual(v.seatCards.map((c) => [c.name, c.isHost, c.ready]), [['Dannel', true, false], ['Marisol', false, false]]);
  assert.deepStrictEqual(v.joinNotices.map((n) => n.name), ['Marisol']);
  assert.strictEqual(v.readyCount, 0);
  assert.strictEqual(v.humanCount, 2);
  assert.ok(!('level' in v.seatCards[0]), 'guests (no accounts yet) carry no level');
});

test('one ready lights that seat; the countdown keeps running (R40 unchanged)', async () => {
  const { code, host, guest } = await twoHumans();
  const before = rooms.get(code).pending.until;
  const r = await post('/api/room/ready', { code, seat: guest });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.ready, true);
  assert.strictEqual(r.json.started, false);
  const v = await view(code, host);
  assert.strictEqual(v.seatCards[1].ready, true);
  assert.strictEqual(v.readyCount, 1);
  assert.strictEqual(rooms.get(code).pending.until, before, 'ready never touches the 60s timer');
  const g = await view(code, guest);
  assert.strictEqual(g.youReady, true);
});

test('when every seated human is ready the match starts at once', async () => {
  const { code, host, guest } = await twoHumans('public');
  await post('/api/room/ready', { code, seat: host });
  const r = await post('/api/room/ready', { code, seat: guest });
  assert.strictEqual(r.json.allReady, true);
  assert.strictEqual(r.json.started, true);
  const room = rooms.get(code);
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.pending, null, 'pending cleared so the countdown cannot restart the match');
  assert.ok(room.players.every((p) => !p.isBot), 'a multi room never gets bots');
  const again = await post('/api/room/ready', { code, seat: host });
  assert.strictEqual(again.status, 400, 'ready is closed once started');
});

test('un-ready, and a lone host readying alone never starts', async () => {
  const a = await post('/api/room/new', { mode: 'multi', name: 'Lonely', visibility: 'private', bots: 0 });
  const r = await post('/api/room/ready', { code: a.json.code, seat: a.json.seatId });
  assert.strictEqual(r.json.started, false);
  assert.strictEqual(rooms.get(a.json.code).started, false);
  const off = await post('/api/room/ready', { code: a.json.code, seat: a.json.seatId, ready: false });
  assert.strictEqual(off.json.ready, false);
});

test('ready from a seat that is not in the room is refused', async () => {
  const { code } = await twoHumans();
  const r = await post('/api/room/ready', { code, seat: '999999' });
  assert.strictEqual(r.status, 403);
});

test('reactions pop for everyone and are rate limited per player', async () => {
  const { code, host, guest } = await twoHumans();
  const ok = await post('/api/room/react', { code, seat: host, reaction: 'ole' });
  assert.strictEqual(ok.status, 200);
  const fast = await post('/api/room/react', { code, seat: host, reaction: 'vamos' });
  assert.strictEqual(fast.status, 429);
  const other = await post('/api/room/react', { code, seat: guest, reaction: 'heart' });
  assert.strictEqual(other.status, 200);
  const bad = await post('/api/room/react', { code, seat: guest, reaction: 'hello there' });
  assert.strictEqual(bad.status, 400, 'no free text');
  const stranger = await post('/api/room/react', { code, seat: 'nobody', reaction: 'ole' });
  assert.strictEqual(stranger.status, 403);
  const v = await view(code, guest);
  assert.deepStrictEqual(v.reactions.map((x) => [x.seat, x.id]), [[0, 'ole'], [1, 'heart']]);
});
