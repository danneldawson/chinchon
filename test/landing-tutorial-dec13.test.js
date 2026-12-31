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

test('the landing tutorial button is not a second primary button', () => {
  const tag = HTML.slice(HTML.indexOf('id="btn-landing-tutorial"') - 60, HTML.indexOf('id="btn-landing-tutorial"') + 60);
  assert.doesNotMatch(tag, /class="[^"]*\bprimary\b/);
  assert.match(HTML, /id="btn-landing-tutorial" class="landing-tutorial-btn"/);
  assert.ok(HTML.includes('id="btn-gameplay-tutorial"'), 'the Rules screen keeps its tutorial button');
});

function exitSource() {
  const a = GT.indexOf('function exit()');
  return GT.slice(a, GT.indexOf('async function act(', a));
}

function runExit(returnToId) {
  const calls = [];
  const mk = (id) => ({
    id,
    classList: {
      add: (cls) => { if (cls === 'hidden') calls.push(id + '-hidden'); },
      remove: (cls) => { if (cls === 'hidden') calls.push(id + '-shown'); },
    },
  });
  const els = {
    guided: mk('guided'),
    globby: mk('globby'),
    'lobby-enter': mk('lobby-enter'),
    gameplay: mk('gameplay'),
  };
  const returnTo = els[returnToId] || els.globby;
  const ctx = {
    clearTimeout: () => {},
    G: { botTimer: 2, returnTo, sel: new Set(), id: 'x', view: {}, loading: false, throwId: null, hint: null, showArrangeHint: false, bot: null, replayOpen: false },
    el: (id) => els[id],
    document: { body: { contains: (node) => Object.values(els).includes(node) } },
  };
  new Function('ctx', 'with (ctx) { ' + exitSource() + '; exit(); }')(ctx);
  return calls;
}

test('leaving a tutorial returns to the panel that was showing when it started', () => {
  const landing = runExit('lobby-enter');
  assert.ok(landing.includes('guided-hidden'));
  assert.ok(landing.includes('lobby-enter-shown'));
  assert.ok(!landing.includes('globby-shown'));

  const lobby = runExit('globby');
  assert.ok(lobby.includes('guided-hidden'));
  assert.ok(lobby.includes('globby-shown'));

  const rules = runExit('gameplay');
  assert.ok(rules.includes('guided-hidden'));
  assert.ok(rules.includes('gameplay-shown'));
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
