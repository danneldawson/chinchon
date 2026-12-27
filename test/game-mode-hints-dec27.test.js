'use strict';

// Dec 27, 2026 (Dannel): one shop line under Game mode, clean extra-mode
// labels, Premier Pass opens every extra mode, gold select focus.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createServer, rooms, _internals } = require('../server');
const H = require('./coins-helpers');
const HL = require('../src/host-limits');
const pass = require('../src/pass');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

function grantPass(accountId) {
  _internals.coinsRef().savePass({
    accountId,
    customerId: 'cus_gmh_' + accountId,
    subscriptionId: 'sub_gmh_' + accountId,
    status: 'active',
    currentPeriodEnd: Date.now() + 365 * 24 * 60 * 60 * 1000,
    cancelAtPeriodEnd: false,
    stateAt: Date.now(),
  });
}

test('Play solo and Create keep only the Extra Game Modes shop hint', () => {
  const create = HTML.slice(HTML.indexOf('id="create-mode-row"'), HTML.indexOf('id="btn-create-room"'));
  const solo = HTML.slice(HTML.indexOf('id="solo-mode-row"'), HTML.indexOf('id="btn-solo-start"'));
  for (const block of [create, solo]) {
    assert.match(block, /Unlock Extra Game Modes in the lobby shop/);
    assert.doesNotMatch(block, /One Killer Round needs Premier Pass/);
    assert.doesNotMatch(block, /Premier Pass members only/);
  }
  assert.match(HTML, /id="create-modes-shop"/);
  assert.match(HTML, /id="solo-modes-shop"/);
  assert.doesNotMatch(HTML, /id="create-killer-shop"|id="solo-killer-shop"|id="create-smoking-lock"|id="solo-smoking-lock"/);
  assert.match(APP, /modesLockedShop: 'Unlock Extra Game Modes in the lobby shop'/);
  assert.match(APP, /modesLockedShop: 'Desbloquea Modos de Juego en la tienda del lobby'/);
  assert.match(APP, /extraLocked = !open \|\| !passOpen \|\| !killerOpen/);
});

test('extra mode dropdown labels stay clean, including One Killer Round', () => {
  assert.match(HTML, /value="oneKillerRound"[^>]*>One Killer Round</);
  assert.doesNotMatch(HTML, /One Killer Round \(Premier Pass\)/);
  assert.doesNotMatch(APP, /opt\.textContent = killerOpen \? t\('modeOneKillerRound'\) : t\('modeOneKillerRoundLocked'\)/);
  assert.match(APP, /opt\.textContent = t\('modeOneKillerRound'\)/);
  assert.match(APP, /modeOneKillerRound: 'One Killer Round'/);
  assert.match(APP, /modeOneKillerRound: 'Ronda Mortal'/);
});

test('Game mode select focus outline is Spanish Oros Gold', () => {
  assert.match(CSS, /\.room-deck-select:focus,[\s\S]*outline:\s*2px solid #F4BE37/);
  assert.match(CSS, /\.room-deck-select \{ accent-color: #F4BE37; \}/);
  assert.doesNotMatch(CSS, /\.room-deck-select:focus[^{]*\{[^}]*outline[^;]*red/);
});

test('Premier Pass opens every extra mode; the coin pack still opens Minus 10 and Chinchon', () => {
  assert.strictEqual(pass.passCovers('unlock', true), true);
  assert.strictEqual(HL.canExtraModes({ coinsOn: true, owned: [], full: true }), true);
  assert.strictEqual(HL.canExtraModes({ coinsOn: true, owned: ['game-modes'], full: false }), true);
  assert.strictEqual(HL.canHostKillerRound({ coinsOn: true, full: false, pass: true }), true);
  assert.strictEqual(HL.modeNeedsUnlock('minus10'), true);
  assert.strictEqual(HL.modeNeedsUnlock('chinchon'), true);
  assert.strictEqual(HL.modeNeedsPass('smokingBreak'), true);
  assert.strictEqual(HL.modeNeedsPremier('oneKillerRound'), true);
});

test('a Pass holder can host every extra mode without buying the pack; joiners stay free', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  try {
    const host = await H.signUp(base, _internals.mailer, 'gmh-pass@example.com', 'Gmhpass');
    grantPass(host.id);
    const shopView = await H.api(base, 'GET', '/api/coins', null, host.cookie);
    assert.strictEqual(shopView.status, 200, JSON.stringify(shopView.json));
    const pack = (shopView.json.catalog || []).find((x) => x.id === 'game-modes');
    assert.ok(pack && pack.open, 'Pass opens the Extra Game Modes catalog item');
    assert.ok(!((shopView.json.owned || []).includes('game-modes')));

    for (const gameMode of ['minus10', 'chinchon', 'oneKillerRound', 'smokingBreak']) {
      const solo = await H.api(base, 'POST', '/api/room/new', { mode: 'solo', name: 'Gmhpass', gameMode }, host.cookie);
      assert.strictEqual(solo.status, 200, gameMode + ' solo: ' + JSON.stringify(solo.json));
      assert.strictEqual(rooms.get(solo.json.code).gameMode, gameMode);
    }

    const hosted = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'Gmhpass', gameMode: 'minus10' }, host.cookie);
    assert.strictEqual(hosted.status, 200, JSON.stringify(hosted.json));
    const join = await H.api(base, 'POST', '/api/room/join', { code: hosted.json.code, name: 'Gmhjoin' });
    assert.strictEqual(join.status, 200, JSON.stringify(join.json));
  } finally {
    rooms.clear();
  }
}));
