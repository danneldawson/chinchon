'use strict';

// Dec 24, 2026: signed-out landing gets Play Now as a Guest. The tap opens a
// zero-typing choice card: Guided hand starts the tutorial, Regular hand
// starts Quick Play with a default guest name.

process.env.CHINCHON_COINS = process.env.CHINCHON_COINS || 'off';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createServer, rooms } = require('../server');
const Names = require('../public/player-names');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

function strings(lang) {
  const start = APP.indexOf('  ' + lang + ': {');
  const body = APP.slice(start, APP.indexOf('\n  },', start));
  return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
}

function fnSource(name) {
  const asyncStart = APP.indexOf(`async function ${name}(`);
  const start = asyncStart >= 0 ? asyncStart : APP.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} missing`);
  let i = APP.indexOf('{', start);
  let depth = 0;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) break;
  }
  return APP.slice(start, i + 1);
}

function classList(el) {
  const set = new Set(el._classes || []);
  return {
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    toggle: (c, force) => {
      const on = force === undefined ? !set.has(c) : !!force;
      if (on) set.add(c); else set.delete(c);
    },
    contains: (c) => set.has(c),
    _set: set,
  };
}

test('signed-out landing shows Play Now as a Guest in English and Spanish', () => {
  const landing = HTML.slice(HTML.indexOf('id="lobby-enter"'), HTML.indexOf('id="guest-choice"'));
  assert.match(landing, /id="btn-play-guest"[^>]*data-i18n="playNowGuest"[^>]*>Play Now as a Guest</);
  assert.ok(landing.indexOf('id="btn-play-guest"') < landing.indexOf('id="btn-go-lobby"'), 'guest play is the first landing action');
  assert.ok(landing.includes('id="btn-go-lobby"'), 'Join lobby stays on the signed-out landing page');
  assert.ok(landing.includes('id="btn-signin"'), 'Sign in stays on the signed-out landing page');
  assert.ok(landing.includes('id="btn-landing-tutorial"'), 'Start tutorial stays on the signed-out landing page');
  assert.ok(landing.includes('id="btn-landing-rules"'), 'Rules stays on the signed-out landing page');
  const en = strings('en');
  const es = strings('es');
  assert.strictEqual(en.get('playNowGuest'), 'Play Now as a Guest');
  assert.strictEqual(es.get('playNowGuest'), 'Jugar ahora como invitado');
  assert.match(CSS, /\.lobby-enter #btn-play-guest/);
  assert.match(APP, /if \(\$\('btn-play-guest'\)\) \$\('btn-play-guest'\)\.onclick = tapPlayAsGuest;/);
  const leaveMatch = APP.slice(APP.indexOf("$('btn-leave-match').onclick"), APP.indexOf("$('btn-leave-match').onclick") + 1400);
  assert.match(leaveMatch, /goToLobby\(\)/, 'leaving a guest Quick Play match returns to the Lobby');
});

test('guest choice card offers Guided hand, Regular hand, and Back in English and Spanish', () => {
  const card = HTML.slice(HTML.indexOf('id="guest-choice"'), HTML.indexOf('id="auth-box"'));
  assert.match(card, /id="guest-choice" class="guest-choice hidden"/);
  assert.match(card, /id="btn-guest-guided"/);
  assert.match(card, /data-i18n="guestGuidedHand">Guided hand</);
  assert.match(card, /data-i18n="guestGuidedHint">Learn as you play</);
  assert.match(card, /id="btn-guest-regular"/);
  assert.match(card, /data-i18n="guestRegularHand">Regular hand</);
  assert.match(card, /data-i18n="guestRegularHint">Jump straight into a match</);
  assert.match(card, /id="btn-guest-choice-back"[^>]*data-i18n="back">Back</);
  const en = strings('en');
  const es = strings('es');
  assert.strictEqual(en.get('guestGuidedHand'), 'Guided hand');
  assert.strictEqual(en.get('guestGuidedHint'), 'Learn as you play');
  assert.strictEqual(en.get('guestRegularHand'), 'Regular hand');
  assert.strictEqual(en.get('guestRegularHint'), 'Jump straight into a match');
  assert.strictEqual(es.get('guestGuidedHand'), 'Mano guiada');
  assert.strictEqual(es.get('guestGuidedHint'), 'Aprende jugando');
  assert.strictEqual(es.get('guestRegularHand'), 'Mano normal');
  assert.strictEqual(es.get('guestRegularHint'), 'Entra directo a jugar');
  assert.strictEqual(es.get('back'), 'Volver');
  assert.match(CSS, /\.guest-choice-card \{/);
  assert.match(CSS, /\.guest-choice-option \{/);
  assert.match(APP, /if \(\$\('btn-guest-guided'\)\) \$\('btn-guest-guided'\)\.onclick = tapGuestGuided;/);
  assert.match(APP, /if \(\$\('btn-guest-regular'\)\) \$\('btn-guest-regular'\)\.onclick = tapGuestRegular;/);
  assert.match(APP, /if \(\$\('btn-guest-choice-back'\)\) \$\('btn-guest-choice-back'\)\.onclick = hideGuestChoice;/);
});

test('Play Now as a Guest is hidden when a player is signed in', () => {
  const btn = { disabled: false, _classes: [], classList: null };
  btn.classList = classList(btn);
  const choice = { classList: classList(['hidden']) };
  const ctx = {
    state: { account: { name: 'Dannel' } },
    nameConfirming: false,
    $: (id) => (id === 'btn-play-guest' ? btn : id === 'guest-choice' ? choice : { classList: classList({}) }),
  };
  new Function('ctx', 'with (ctx) { ' + fnSource('renderGuestPlayButton') + '; renderGuestPlayButton(); }')(ctx);
  assert.ok(btn.classList.contains('hidden'), 'signed-in landing hides the guest button');

  ctx.state.account = null;
  new Function('ctx', 'with (ctx) { ' + fnSource('renderGuestPlayButton') + '; renderGuestPlayButton(); }')(ctx);
  assert.ok(!btn.classList.contains('hidden'), 'signed-out landing shows the guest button');
  assert.match(APP, /renderGuestPlayButton\(\);/);
  assert.match(fnSource('renderAccount'), /renderGuestPlayButton\(\);/);
});

test('tapping Play Now as a Guest opens the choice card and does not start a game yet', () => {
  const enter = { classList: classList({}) };
  const choice = { classList: classList(['hidden']) };
  const calls = [];
  const ctx = {
    state: { account: null },
    hideNameConfirm: () => calls.push('hide-confirm'),
    $: (id) => (id === 'lobby-enter' ? enter : id === 'guest-choice' ? choice : { classList: classList({}) }),
  };
  new Function('ctx', 'with (ctx) { ' + fnSource('showGuestChoice') + '; ' + fnSource('tapPlayAsGuest') + '; tapPlayAsGuest(); }')(ctx);
  assert.deepStrictEqual(calls, ['hide-confirm']);
  assert.ok(enter.classList.contains('hidden'));
  assert.ok(!choice.classList.contains('hidden'));
  assert.doesNotMatch(fnSource('tapPlayAsGuest'), /tapQuickPlay|enterLobby|guided/);
});

test('Guided hand starts the landing tutorial; Back returns to the landing form', () => {
  const calls = [];
  const enter = { classList: classList(['hidden']) };
  const choice = { classList: classList({}) };
  const ctx = {
    state: { account: null },
    nameConfirming: false,
    window: { GuidedTutorial: { start: (from) => calls.push('guided:' + from) } },
    renderGuestPlayButton: () => calls.push('render-guest'),
    $: (id) => (id === 'lobby-enter' ? enter : id === 'guest-choice' ? choice : { classList: classList({}) }),
  };
  new Function('ctx', 'with (ctx) { ' + fnSource('hideGuestChoice') + '; ' + fnSource('tapGuestGuided') + '; tapGuestGuided(); }')(ctx);
  assert.deepStrictEqual(calls, ['render-guest', 'guided:landing']);
  assert.ok(!enter.classList.contains('hidden'));
  assert.ok(choice.classList.contains('hidden'));
});

test('blank guest names use Player / Jugador, which the guest helper can store', () => {
  assert.strictEqual(Names.checkPlayerName('Guest').error, 'name-short');
  assert.strictEqual(Names.checkPlayerName('Invitado').error, 'name-short');
  assert.deepStrictEqual(Names.checkPlayerName('Player'), { name: 'Player' });
  assert.deepStrictEqual(Names.checkPlayerName('Jugador'), { name: 'Jugador' });
  assert.strictEqual(Names.displayName('Player', true, 'en'), 'Guest Player');
  assert.strictEqual(Names.displayName('Jugador', true, 'es'), 'Invitado Jugador');
  const ctxEn = { lang: 'en', t: (k) => (k === 'player' ? 'Player' : k) };
  const ctxEs = { lang: 'es', t: (k) => (k === 'player' ? 'Jugador' : k) };
  const enName = new Function('ctx', 'with (ctx) { ' + fnSource('defaultGuestPlayName') + '; return defaultGuestPlayName(); }')(ctxEn);
  const esName = new Function('ctx', 'with (ctx) { ' + fnSource('defaultGuestPlayName') + '; return defaultGuestPlayName(); }')(ctxEs);
  assert.strictEqual(enName, 'Player');
  assert.strictEqual(esName, 'Jugador');
});

test('Regular hand with an empty name enters the lobby and starts Quick Play', async () => {
  const nameInput = { value: '   ' };
  const msg = { textContent: 'old' };
  const btn = { disabled: false, classList: classList({}) };
  const choice = { classList: classList({}) };
  const calls = [];
  const ctx = {
    guestPlayBusy: false,
    enteringLobby: false,
    quickPlayBusy: false,
    state: { account: null, lobbyToken: null },
    $: (id) => {
      if (id === 'lobby-name') return nameInput;
      if (id === 'lobby-msg') return msg;
      if (id === 'btn-guest-regular') return btn;
      if (id === 'guest-choice') return choice;
      return { classList: classList({}), textContent: '' };
    },
    defaultGuestPlayName: () => 'Player',
    showGuestChoice: () => calls.push('choice'),
    enterLobby: async () => {
      calls.push('enter:' + nameInput.value);
      ctx.state.lobbyToken = 'tok-guest';
    },
    tapQuickPlay: async () => { calls.push('quick-play'); },
  };
  const run = new Function('ctx', 'with (ctx) { ' + fnSource('tapGuestRegular') + '; return tapGuestRegular; }')(ctx);
  await run();
  assert.deepStrictEqual(calls, ['enter:Player', 'quick-play']);
  assert.strictEqual(nameInput.value, 'Player');
  assert.ok(choice.classList.contains('hidden'));
  assert.strictEqual(btn.disabled, false);
  assert.strictEqual(ctx.guestPlayBusy, false);

  calls.length = 0;
  ctx.guestPlayBusy = true;
  await run();
  assert.deepStrictEqual(calls, [], 'a second tap while launching is ignored');
});

let server;
let base;

function api(method, p, body) {
  return fetch(base + p, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
}

test.before(async () => {
  rooms.clear();
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { await new Promise((r) => server.close(r)); });
test.beforeEach(() => { rooms.clear(); });

test('guest Quick Play with the default blank-name Player starts a game cleanly', async () => {
  const entered = await api('POST', '/api/lobby/enter', { name: 'Player' });
  assert.strictEqual(entered.status, 200, JSON.stringify(entered.json));
  assert.strictEqual(entered.json.name, 'Player');
  const join = await api('POST', '/api/lobby/quick-play', { token: entered.json.token, name: entered.json.name });
  assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  assert.strictEqual(join.json.ok, true);
  assert.ok(join.json.code);
  assert.ok(join.json.seatId);
  const room = rooms.get(join.json.code);
  assert.ok(room);
  assert.strictEqual(room.started, true);
  assert.strictEqual(room.players.find((p) => !p.isBot).name, 'Player');
});

test('guided hand endpoint starts a tutorial lesson without a player name', async () => {
  const started = await api('POST', '/api/guided/new', { lesson: 0 });
  assert.strictEqual(started.status, 200, JSON.stringify(started.json));
  assert.ok(started.json.id);
  assert.ok(started.json.view);
});
