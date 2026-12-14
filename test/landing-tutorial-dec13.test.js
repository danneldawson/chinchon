'use strict';

// Dec 13, 2026 (Dannel): "make this tutorial button available at the landing
// page too" and "Drop the separate practice match".
// The landing page (the first screen: title, language, name, Join lobby) gets
// a "Start tutorial" / "Empezar tutorial" button that opens the same guided
// tutorial as the Rules screen. The old practice match (tutorial rooms, the
// rule-by-rule pauses, /api/tutorial/ack) is gone.

const fs = require('fs');
const path = require('path');
const http = require('http');
const test = require('node:test');
const assert = require('node:assert');

const PUB = path.join(__dirname, '..', 'public');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const GT = fs.readFileSync(path.join(PUB, 'guided-tutorial.js'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'guided-tutorial.css'), 'utf8');
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('the landing page has one Start tutorial button, after the name and Join lobby, before the account sign-in', () => {
  const landingStart = HTML.indexOf('id="lobby-enter"');
  const landingEnd = HTML.indexOf('id="lobby-main"');
  const landing = HTML.slice(landingStart, landingEnd);
  assert.strictEqual([...HTML.matchAll(/id="btn-landing-tutorial"/g)].length, 1, 'exactly one landing tutorial button');
  const btn = landing.indexOf('id="btn-landing-tutorial"');
  assert.ok(btn > 0, 'button is on the landing page');
  assert.ok(btn > landing.indexOf('id="btn-go-lobby"'), 'after Join lobby, so the main button stays first');
  assert.ok(btn < landing.indexOf('id="account-bar"'), 'before the account sign-in');
  assert.match(landing.slice(btn - 120, btn + 160), /data-i18n="startTutorialMatch"/, 'shares the Rules button labels');
  assert.match(APP, /startTutorialMatch: 'Start tutorial'/);
  assert.match(APP, /startTutorialMatch: 'Empezar tutorial'/);
});

test('tapping the landing tutorial button starts the guided tutorial from the landing page', () => {
  const key = "$('btn-landing-tutorial').onclick";
  const start = APP.indexOf(key);
  assert.ok(start >= 0);
  const src = APP.slice(start, APP.indexOf('\n};', start) + 3);
  const calls = [];
  const btn = {}; const ctx = { $: () => btn, window: { GuidedTutorial: { start: (from) => calls.push(from) } }, createRoom: () => calls.push('createRoom') };
  new Function('ctx', 'with (ctx) { ' + src + ' }')(ctx);
  btn.onclick();
  assert.deepStrictEqual(calls, ['landing']);
});

test('the landing button is a quiet outlined pill in the game font, not a second primary button', () => {
  const rule = CSS.slice(CSS.indexOf('.landing-tutorial-btn {'));
  const body = rule.slice(0, rule.indexOf('}'));
  assert.match(body, /font-family: "Baloo 2"/);
  assert.match(body, /background: transparent/);
  const tag = HTML.slice(HTML.indexOf('id="btn-landing-tutorial"') - 60, HTML.indexOf('id="btn-landing-tutorial"') + 60);
  assert.doesNotMatch(tag, /class="[^"]*\bprimary\b/);
  assert.ok(HTML.includes('id="btn-gameplay-tutorial"'), 'the Rules screen keeps its tutorial button');
});

function exitSource() {
  const a = GT.indexOf('function exit()');
  return GT.slice(a, GT.indexOf('async function act(', a));
}

function runExit({ from, token, saved }) {
  const calls = [];
  const mk = () => ({ classList: { add: () => {}, remove: () => {} } });
  const els = { guided: mk(), globby: { id: 'globby' }, 'lobby-enter': { classList: { remove: () => calls.push('enter-shown'), add() {} } }, 'lobby-main': { classList: { add: () => calls.push('main-hidden'), remove() {} } } };
  const ctx = {
    clearTimeout: () => {}, G: { from, exitTimer: 1, botTimer: 2 }, el: (id) => els[id], resetLocal: () => {},
    document: { documentElement: { classList: { remove() {} } } },
    state: { lobbyToken: token }, loadLobby: () => saved,
    show: (p) => calls.push('show:' + p.id), goToLobby: () => calls.push('lobby'),
  };
  new Function('ctx', 'with (ctx) { ' + exitSource() + '; exit(); }')(ctx);
  return calls;
}

test('leaving a tutorial opened on the landing page goes back to the landing page if the player has not joined the lobby', () => {
  const calls = runExit({ from: 'landing', token: null, saved: null });
  assert.ok(calls.includes('show:globby') && calls.includes('enter-shown') && calls.includes('main-hidden'));
  assert.ok(!calls.includes('lobby'));
});

test('leaving a tutorial goes to the lobby once the player is in the lobby, and always from the Rules screen', () => {
  assert.ok(runExit({ from: 'landing', token: 'tok', saved: null }).includes('lobby'));
  assert.ok(runExit({ from: 'landing', token: null, saved: { token: 'tok' } }).includes('lobby'));
  assert.ok(runExit({ from: 'rules', token: null, saved: null }).includes('lobby'));
});

test('the old practice match is gone from the client and the server', () => {
  for (const s of ['tutorial-rule', 'btn-tutorial-continue', '/api/tutorial/ack', 'btn-go-learn', 'res.learning', 'v.learning', 'tutorialContinue']) {
    assert.ok(!APP.includes(s), 'app.js has no ' + s);
    assert.ok(!HTML.includes(s), 'index.html has no ' + s);
  }
  for (const s of ['/api/tutorial/ack', 'maybePauseForTutorial', 'room.tutorial', 'room.learning', 'body.learning', 'Pro.Bot', 'Dee.Bot']) {
    if (s === '/api/tutorial/ack') { assert.ok(!SERVER.includes("p === '/api/tutorial/ack'"), 'route gone'); continue; }
    assert.ok(!SERVER.includes(s), 'server.js has no ' + s);
  }
});

const { createServer, rooms } = require('../server');
// These games are 3-player solo games: allow 2 bots (Dec 14, 2026: solo is 1 bot
// unless the player has the 'more-bots' unlock).
require('../src/host-limits').canMoreBots = () => true;
let server; let port;
function post(p, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body || {});
    const req = http.request({ method: 'POST', hostname: '127.0.0.1', port, path: p, headers: { 'Content-Type': 'application/json' } }, (res) => {
      let buf = ''; res.on('data', (c) => (buf += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(buf); } catch (_) {} resolve({ status: res.statusCode, json: j }); });
    });
    req.on('error', reject); req.write(data); req.end();
  });
}
test.before(async () => { server = createServer(); await new Promise((r) => server.listen(0, r)); port = server.address().port; });
test.after(() => server && server.close());

test('HTTP: /api/tutorial/ack answers 404, and old learning/tutorial flags create ordinary rooms', async () => {
  const ack = await post('/api/tutorial/ack', {});
  assert.strictEqual(ack.status, 404);
  const solo = await post('/api/room/new', { mode: 'solo', name: 'Soloist', bots: 2, learning: true, tutorial: true });
  const room = rooms.get(solo.json.code);
  assert.strictEqual(room.tutorial, undefined);
  assert.deepStrictEqual(room.players.filter((p) => p.isBot).map((p) => p.name).length, 2, 'solo still seats 2 family bots');
  assert.ok(room.players.filter((p) => p.isBot).every((p) => !/^(Pro|Dee)\.Bot$/.test(p.name)));
  const multi = await post('/api/room/new', { mode: 'multi', name: 'Hosty', learning: true, tutorial: true });
  const start = await post('/api/room/start', { code: multi.json.code, seat: multi.json.seatId });
  assert.strictEqual(start.status, 400, 'a lone host still cannot start (R48)');
});
