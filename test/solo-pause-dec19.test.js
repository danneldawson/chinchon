'use strict';

// Solo pause (Dec 19, 2026): a human vs bots game can be paused for 24 hours.
// Turn/bot/idle clocks freeze; multiplayer rooms cannot use this path.

process.env.CHINCHON_COINS = 'off';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer, rooms, _internals } = require('../server');

const {
  CLEANUP, SOLO_PAUSE_MS, sweepRooms, runCleanup, saveRooms, loadRooms,
  runBotTurns, evaluateWaiting, evaluateStandIn, serialize,
} = _internals;

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

let server;
let base;

function api(method, p, body) {
  return fetch(base + p, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
}
const state = (code, seat) => api('GET', `/api/state?code=${code}&seat=${seat}`);

test.before(async () => {
  rooms.clear();
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => new Promise((r) => server.close(r)));

async function soloGame(name, gameMode) {
  const created = await api('POST', '/api/room/new', { mode: 'solo', name, bots: 1, gameMode });
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  const room = rooms.get(created.json.code);
  const view = (await state(created.json.code, created.json.seatId)).json;
  return { ...created.json, room, view };
}

async function startedMulti() {
  const host = (await api('POST', '/api/room/new', { mode: 'multi', name: 'HostP' })).json;
  const guest = (await api('POST', '/api/room/join', { code: host.code, name: 'GuestP' })).json;
  assert.strictEqual((await api('POST', '/api/room/start', { code: host.code, seat: host.seatId })).status, 200);
  return { host, guest, room: rooms.get(host.code) };
}

function snapshotPlay(room) {
  return JSON.stringify({
    turn: room.state.turn,
    phase: room.state.phase,
    stock: room.state.stock.length,
    discard: room.state.discard.map((c) => c.id),
    hands: room.state.hands.map((h) => h.map((c) => c.id)),
  });
}

test('pause window is 24 hours', () => {
  assert.strictEqual(SOLO_PAUSE_MS, 24 * 60 * 60 * 1000);
  assert.strictEqual(CLEANUP.SOLO_PAUSE_MS, SOLO_PAUSE_MS);
});

test('pausing a solo game freezes bot turns, play actions, and idle cleanup', async () => {
  const g = await soloGame('PauseA', 'classic');
  const paused = await api('POST', '/api/room/pause', { code: g.code, seat: g.seatId });
  assert.strictEqual(paused.status, 200, JSON.stringify(paused.json));
  assert.strictEqual(paused.json.paused, true);
  assert.strictEqual(paused.json.canPause, false);
  assert.ok(paused.json.pausedAt > 0);
  assert.strictEqual(paused.json.pauseExpiresAt, paused.json.pausedAt + SOLO_PAUSE_MS);
  assert.strictEqual(paused.json.isYourTurn, false);

  const savedTurn = g.room.state.turn;
  const savedPhase = g.room.state.phase;
  g.room.state.turn = g.room.players.findIndex((p) => p.isBot);
  g.room.state.phase = 'draw';
  const frozen = snapshotPlay(g.room);
  runBotTurns(g.room);
  assert.strictEqual(snapshotPlay(g.room), frozen, 'bots do not play while paused');
  g.room.state.turn = savedTurn;
  g.room.state.phase = savedPhase;
  const live = rooms.get(g.code);
  const draw = await api('POST', '/api/draw', { code: g.code, seat: g.seatId, from: 'stock' });
  assert.strictEqual(draw.status, 409);
  assert.strictEqual(draw.json.code, 'solo-paused');

  live.players[0].lastSeen = Date.now() - 31 * MIN;
  live.players[0].lastActive = Date.now() - 31 * MIN;
  sweepRooms(Date.now());
  assert.ok(rooms.has(g.code), 'paused solo room survives the 30 min solo idle sweep');

  live.players[0].lastSeen = Date.now() - 9 * MIN;
  evaluateWaiting(live, Date.now());
  evaluateStandIn(live, Date.now());
  assert.strictEqual(live.match.gameOver, false, 'away-end does not fire while paused');
  assert.ok(!live.players[0].standIn, 'stand-in does not start while paused');
});

test('resume before 24 hours restores play, including after disconnect/rejoin', async () => {
  const g = await soloGame('PauseB', 'minus10');
  const token = (await state(g.code, g.seatId)).json.sessionToken;
  await api('POST', '/api/room/pause', { code: g.code, seat: g.seatId });
  g.room.pausedAt = Date.now() - 2 * HOUR;
  g.room.players[0].lastSeen = Date.now() - 10 * MIN;

  const reclaim = await api('POST', '/api/room/reclaim', {
    code: g.code, seatId: g.seatId, token,
  });
  assert.strictEqual(reclaim.status, 200, JSON.stringify(reclaim.json));
  const still = (await state(g.code, g.seatId)).json;
  assert.strictEqual(still.paused, true, 'rejoin lands back in the paused game');

  const resumed = await api('POST', '/api/room/resume', { code: g.code, seat: g.seatId });
  assert.strictEqual(resumed.status, 200, JSON.stringify(resumed.json));
  assert.strictEqual(resumed.json.paused, false);
  assert.strictEqual(resumed.json.canPause, true);
  const after = (await state(g.code, g.seatId)).json;
  assert.strictEqual(after.paused, false);
  if (after.isYourTurn && after.phase === 'draw') {
    const draw = await api('POST', '/api/draw', { code: g.code, seat: g.seatId, from: 'stock' });
    assert.strictEqual(draw.status, 200, JSON.stringify(draw.json));
  }
});

test('expiry after 24 hours cleans up the paused solo room', async () => {
  const g = await soloGame('PauseC', 'chinchon');
  await api('POST', '/api/room/pause', { code: g.code, seat: g.seatId });
  g.room.pausedAt = Date.now() - (SOLO_PAUSE_MS - MIN);
  sweepRooms(Date.now());
  assert.ok(rooms.has(g.code), 'kept just inside 24 hours');

  g.room.pausedAt = Date.now() - SOLO_PAUSE_MS;
  const swept = sweepRooms(Date.now());
  assert.ok(swept.rooms.includes(g.code));
  assert.ok(!rooms.has(g.code), 'removed at 24 hours');

  const g2 = await soloGame('PauseC2', 'classic');
  await api('POST', '/api/room/pause', { code: g2.code, seat: g2.seatId });
  rooms.get(g2.code).pausedAt = Date.now() - SOLO_PAUSE_MS - 1;
  const gone = await state(g2.code, g2.seatId);
  assert.strictEqual(gone.status, 410);
  assert.ok(!rooms.has(g2.code));
});

test('multiplayer games cannot pause with the solo-pause mechanism', async () => {
  const { host, room } = await startedMulti();
  const r = await api('POST', '/api/room/pause', { code: host.code, seat: host.seatId });
  assert.strictEqual(r.status, 403);
  assert.strictEqual(r.json.code, 'solo-pause-only');
  assert.ok(!room.pausedAt);
  const view = (await state(host.code, host.seatId)).json;
  assert.strictEqual(view.paused, false);
  assert.strictEqual(view.canPause, false);

  room.players.forEach((p) => { if (!p.isBot) { p.lastSeen = Date.now() - 16 * MIN; p.lastActive = Date.now() - 16 * MIN; } });
  sweepRooms(Date.now());
  assert.ok(!rooms.has(host.code), 'multiplayer idle timer is unchanged');
});

test('Classic, Minus 10 and Chinchon solo games can all pause', async () => {
  for (const mode of ['classic', 'minus10', 'chinchon']) {
    const g = await soloGame('Mode' + mode, mode);
    const paused = await api('POST', '/api/room/pause', { code: g.code, seat: g.seatId });
    assert.strictEqual(paused.status, 200, mode + ' ' + JSON.stringify(paused.json));
    assert.strictEqual(paused.json.gameMode, mode);
    assert.strictEqual(paused.json.paused, true);
    const resumed = await api('POST', '/api/room/resume', { code: g.code, seat: g.seatId });
    assert.strictEqual(resumed.json.paused, false, mode);
  }
});

test('paused solo state persists across save/load and lobby reports it', async () => {
  const entered = await api('POST', '/api/lobby/enter', { name: 'PauseD' });
  const created = await api('POST', '/api/room/new', {
    mode: 'solo', name: 'PauseD', bots: 1, lobbyToken: entered.json.token, gameMode: 'classic',
  });
  await api('POST', '/api/room/pause', { code: created.json.code, seat: created.json.seatId });
  const lobby = await api('GET', `/api/lobby/state?token=${entered.json.token}`);
  assert.strictEqual(lobby.json.pausedSolo.code, created.json.code);
  assert.strictEqual(lobby.json.pausedSolo.seatId, created.json.seatId);

  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-pause-')), 'rooms.json');
  saveRooms(file);
  const pausedAt = rooms.get(created.json.code).pausedAt;
  rooms.clear();
  loadRooms(file);
  const restored = rooms.get(created.json.code);
  assert.ok(restored, 'paused room restored');
  assert.ok(Math.abs(restored.pausedAt - pausedAt) < 50, 'pause timestamp survives the snapshot');
  const view = serialize(restored, created.json.seatId);
  assert.strictEqual(view.paused, true);
});

test('cleanup writes an expired paused room out of the state file', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-pause-clean-')), 'rooms.json');
  const g = await soloGame('PauseE', 'classic');
  await api('POST', '/api/room/pause', { code: g.code, seat: g.seatId });
  rooms.get(g.code).pausedAt = Date.now() - SOLO_PAUSE_MS;
  saveRooms(file);
  const r = runCleanup(Date.now(), {}, file);
  assert.ok(r.rooms.includes(g.code));
  const codes = JSON.parse(fs.readFileSync(file, 'utf8')).rooms.map((x) => x.code);
  assert.ok(!codes.includes(g.code));
});

test('UI: Pause/Resume copy is EN/ES with no Spanish accents, overlay does not resize the table', () => {
  assert.match(HTML, /id="btn-pause-match"/);
  assert.match(HTML, /id="solo-pause"/);
  assert.match(HTML, /id="paused-solo-banner"/);
  assert.match(HTML, /id="btn-resume-solo"/);
  assert.match(APP, /\/api\/room\/pause/);
  assert.match(APP, /\/api\/room\/resume/);
  assert.match(APP, /if \(v\.paused\)/);
  assert.match(APP, /pauseSolo: 'Pause'/);
  assert.match(APP, /pauseSolo: 'Pausar'/);
  assert.match(APP, /soloPausedNote: 'Puedes reanudar esta partida en solitario durante 24 horas.'/);
  assert.match(APP, /pausedSoloBanner: 'Tu partida en solitario esta en pausa.'/);
  assert.doesNotMatch(APP.match(/pauseSolo: 'Pausar'/)[0] + APP.match(/soloPausedTitle: '([^']+)'/g).join(' '), /[áéíóúÁÉÍÓÚüÜ]/);
  const esBits = [
    APP.match(/pauseSolo: '([^']+)'/g).pop(),
    APP.match(/resumeSolo: '([^']+)'/g).pop(),
    APP.match(/soloPausedTitle: '([^']+)'/g).pop(),
    APP.match(/soloPausedNote: '([^']+)'/g).pop(),
    APP.match(/pauseToLobby: '([^']+)'/g).pop(),
    APP.match(/pausedSoloBanner: '([^']+)'/g).pop(),
  ].join(' ');
  assert.doesNotMatch(esBits, /[áéíóúÁÉÍÓÚüÜ]/);
  assert.match(CSS, /#solo-pause\.solo-pause \{[^}]*position:\s*fixed/);
  assert.doesNotMatch(CSS, /#solo-pause[^{]*\{[^}]*#table/);
});
