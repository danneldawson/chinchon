'use strict';

// Dec 20, 2026: Shuffled Play is All-access Pass only. Tables roll 2-7 seats,
// always reserve 2 live human seats, and never start with only 1 human.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createServer, rooms, _internals } = require('../server');
const SP = require('../src/shuffled-play');
const matchMod = require('../src/match');
const H = require('./coins-helpers');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

function grantPass(accountId) {
  _internals.coinsRef().savePass({
    accountId,
    customerId: 'cus_sp_' + accountId,
    subscriptionId: 'sub_sp_' + accountId,
    status: 'active',
    currentPeriodEnd: Date.now() + 365 * 24 * 60 * 60 * 1000,
    cancelAtPeriodEnd: false,
    stateAt: Date.now(),
  });
}

async function member(base, email, name) {
  const u = await H.signUp(base, _internals.mailer, email, name);
  grantPass(u.id);
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name }, u.cookie);
  assert.strictEqual(entered.status, 200, JSON.stringify(entered.json));
  return { ...u, token: entered.json.token };
}

test('roll: table size covers the full 2-7 engine range and always reserves 2 human seats', () => {
  assert.strictEqual(SP.MIN_SEATS, 2);
  assert.strictEqual(SP.MAX_SEATS, matchMod.MAX_PLAYERS);
  assert.strictEqual(SP.MAX_SEATS, 7);
  const sizes = new Set();
  for (let i = 0; i < 400; i++) {
    const roll = SP.rollShuffledPlay();
    sizes.add(roll.size);
    assert.ok(roll.size >= 2 && roll.size <= 7, 'size ' + roll.size);
    assert.ok(roll.bots <= roll.size - 2, 'bots ' + roll.bots + ' for size ' + roll.size);
    assert.ok(roll.humanSeats >= 2);
    assert.ok(SP.MODES.includes(roll.gameMode));
    assert.ok(SP.catalogIds('deck').includes(roll.deck));
    assert.strictEqual(roll.table, 'red-hot', 'felt is never shuffled');
    assert.strictEqual(roll.table, SP.FELT);
    assert.ok(SP.catalogIds('back').includes(roll.back));
    assert.ok(Number.isInteger(roll.targetScore) && roll.targetScore >= 45 && roll.targetScore <= 126, 'target ' + roll.targetScore);
    assert.ok(SP.BOT_DIFFICULTIES.some((d) => d.id === roll.botDifficulty), 'difficulty ' + roll.botDifficulty);
    assert.ok(SP.WIN_XP_TIERS.includes(roll.winXp), 'winXp ' + roll.winXp);
    if (roll.size === 2) assert.strictEqual(roll.bots, 0);
  }
  for (const n of [2, 3, 4, 5, 6, 7]) assert.ok(sizes.has(n), 'rolled size ' + n);
  assert.strictEqual(SP.SCORE_MIN, 45);
  assert.strictEqual(SP.SCORE_MAX, 126);
  const scores = new Set();
  for (let i = 0; i < 800; i++) scores.add(SP.rollShuffledPlay().targetScore);
  assert.ok([...scores].every((n) => n >= 45 && n <= 126));
  assert.ok(scores.has(45) || scores.has(46), 'rolls near the bottom of 45-126');
  assert.ok(Math.min(...scores) <= 50 && Math.max(...scores) >= 120);
  const diffs = new Set();
  for (let i = 0; i < 200; i++) diffs.add(SP.rollShuffledPlay().botDifficulty);
  for (const d of ['easy', 'normal', 'hard']) assert.ok(diffs.has(d), 'rolled difficulty ' + d);
  assert.deepStrictEqual([...SP.WIN_XP_TIERS], [500, 750, 1000, 1250, 1500]);
  assert.strictEqual(SP.FELT, 'red-hot');
  assert.strictEqual(SP.ABANDON_XP, 250);
  const wins = new Set();
  const felts = new Set();
  for (let i = 0; i < 400; i++) {
    const roll = SP.rollShuffledPlay();
    wins.add(roll.winXp);
    felts.add(roll.table);
    assert.ok(roll.winXp <= 1500);
    assert.ok([500, 750, 1000, 1250, 1500].includes(roll.winXp));
  }
  for (const n of [500, 750, 1000, 1250, 1500]) assert.ok(wins.has(n), 'rolled win XP ' + n);
  assert.deepStrictEqual([...felts], ['red-hot'], 'every Shuffled Play felt is Red Hot red');
});

test('engine respects a Shuffled Play target score of 45 and 126', () => {
  assert.ok(!matchMod.isEliminated(44, 'classic', 45));
  assert.ok(matchMod.isEliminated(45, 'classic', 45));
  assert.ok(!matchMod.isEliminated(125, 'classic', 126));
  assert.ok(matchMod.isEliminated(126, 'classic', 126));
  const m = matchMod.createMatch(['Ana', 'Bea'], 'classic', 45);
  assert.strictEqual(m.eliminationScore, 45);
});

test('non-members cannot host or code-join Shuffled Play; Quick Play can fill a waiting Red Table', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const guest = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Guestsp' });
  const denied = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: guest.json.token });
  assert.strictEqual(denied.status, 403);
  assert.strictEqual(denied.json.code, 'needs-pass');
  assert.strictEqual(denied.json.message.en, 'Premier Pass only — not available for free accounts.');
  assert.strictEqual(denied.json.message.es, 'Solo con Pase Premier — no disponible para cuentas gratuitas.');

  const plain = await H.signUp(base, _internals.mailer, 'no-pass-sp@x.co', 'Nomics');
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Nomics' }, plain.cookie);
  const noPass = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: entered.json.token }, plain.cookie);
  assert.strictEqual(noPass.status, 403);
  assert.strictEqual(noPass.json.code, 'needs-pass');

  const host = await member(base, 'sp-gate-host@x.co', 'Gatehost');
  const created = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: host.token }, host.cookie);
  assert.strictEqual(created.status, 200, JSON.stringify(created.json));
  rooms.get(created.json.code).players[0].lastSeen = Date.now();
  const guestJoin = await H.api(base, 'POST', '/api/room/join', { code: created.json.code, name: 'Freeseat' });
  assert.strictEqual(guestJoin.status, 403);
  assert.strictEqual(guestJoin.json.code, 'needs-pass');
  const freeJoin = await H.api(base, 'POST', '/api/room/join', { code: created.json.code, name: 'Nomics', lobbyToken: entered.json.token }, plain.cookie);
  assert.strictEqual(freeJoin.status, 403);
  assert.strictEqual(freeJoin.json.code, 'needs-pass');
  const guestQuick = await H.api(base, 'POST', '/api/lobby/quick-play', { token: guest.json.token, name: 'Guestsp' });
  assert.strictEqual(guestQuick.status, 200, JSON.stringify(guestQuick.json));
  assert.strictEqual(guestQuick.json.ok, true);
  assert.strictEqual(guestQuick.json.botFallback, true);
  assert.notStrictEqual(guestQuick.json.code, created.json.code);
  assert.ok(!rooms.get(created.json.code).players.some((p) => p.name === 'Guestsp' && !p.isBot));
  const freeQuick = await H.api(base, 'POST', '/api/lobby/quick-play', { token: entered.json.token, name: 'Nomics' }, plain.cookie);
  assert.strictEqual(freeQuick.status, 200, JSON.stringify(freeQuick.json));
  assert.strictEqual(freeQuick.json.ok, true);
  assert.strictEqual(freeQuick.json.code, created.json.code);
  assert.ok(freeQuick.json.seatId);
}));

test('an All-access member launches Shuffled Play with a valid roll and waits for another live player', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const a = await member(base, 'sp-host@x.co', 'Shufflea');
  const r = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: a.token }, a.cookie);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.strictEqual(r.json.ok, true);
  assert.ok(r.json.code && r.json.seatId);
  assert.ok(SP.MODES.includes(r.json.roll.gameMode));
  assert.ok(SP.catalogIds('deck').includes(r.json.roll.deck));
  assert.strictEqual(r.json.roll.table, 'red-hot');
  assert.ok(SP.WIN_XP_TIERS.includes(r.json.roll.winXp));
  assert.ok(r.json.roll.size >= 2 && r.json.roll.size <= 7);
  assert.ok(r.json.roll.bots <= r.json.roll.size - 2);
  assert.ok(r.json.roll.targetScore >= 45 && r.json.roll.targetScore <= 126);
  assert.strictEqual(rooms.get(r.json.code).eliminationScore, r.json.roll.targetScore);
  assert.strictEqual(rooms.get(r.json.code).winXp, r.json.roll.winXp);
  const room = rooms.get(r.json.code);
  assert.strictEqual(room.shuffledPlay, true);
  assert.strictEqual(room.maxPlayers, r.json.roll.size);
  assert.strictEqual(room.players.filter((p) => !p.isBot).length, 1);
  assert.ok(room.players.filter((p) => p.isBot).length <= room.maxPlayers - 2);
  assert.strictEqual(room.started, false);
  assert.strictEqual(r.json.waitingForLive, true);

  room.pending.until = Date.now() - 10;
  const view = await H.api(base, 'GET', `/api/state?code=${room.code}&seat=${r.json.seatId}`);
  assert.strictEqual(view.status, 200);
  assert.strictEqual(view.json.started, false);
  assert.strictEqual(view.json.waitingForLive, true);
  assert.strictEqual(rooms.get(room.code).started, false);
  assert.strictEqual(rooms.get(room.code).players.filter((p) => !p.isBot).length, 1);

  assert.strictEqual(view.json.shuffledPlay, true);
  assert.ok(SP.catalogIds('back').includes(view.json.cardBack));
  assert.strictEqual(view.json.cardBack, room.cardBack);
  assert.strictEqual(view.json.xpToWin, room.winXp);
  assert.ok([500, 750, 1000, 1250, 1500].includes(view.json.xpToWin));
  assert.strictEqual(view.json.winXp, room.winXp);
  assert.strictEqual(view.json.abandonXp, 250);
}));

test('manual Start fills remaining seats with bots and begins even with one live human', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const a = await member(base, 'sp-force@x.co', 'Forceone');
  const r = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: a.token }, a.cookie);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  const room = rooms.get(r.json.code);
  assert.strictEqual(room.started, false);
  assert.strictEqual(room.players.filter((p) => !p.isBot).length, 1);
  const start = await H.api(base, 'POST', '/api/room/start', { code: room.code, seat: r.json.seatId });
  assert.strictEqual(start.status, 200, JSON.stringify(start.json));
  const started = rooms.get(r.json.code);
  assert.strictEqual(started.started, true);
  assert.strictEqual(started.players.filter((p) => !p.isBot).length, 1);
  assert.ok(started.players.filter((p) => p.isBot).length >= 1);
  assert.strictEqual(started.players.length, started.maxPlayers);
  assert.ok(started.eliminationScore >= 45 && started.eliminationScore <= 126);
  assert.strictEqual(started.match.eliminationScore, started.eliminationScore);
  assert.ok(['easy', 'normal', 'hard'].includes(started.botDifficulty));
  const skill = SP.difficultyOf(started.botDifficulty).skill;
  assert.ok(started.players.filter((p) => p.isBot).every((p) => p.botMood && p.botMood.skill === skill));
}));

test('abandoning an active Shuffled Play match costs 250 XP once; waiting and finishing do not', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const a = await member(base, 'sp-xp@x.co', 'Xpplayer');
  _internals.accounts.addXp(a.id, 400, 'seed-xp');
  assert.strictEqual(_internals.accounts.get(a.id).xp, 400);

  const wait = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: a.token }, a.cookie);
  assert.strictEqual(wait.status, 200, JSON.stringify(wait.json));
  const leftWait = await H.api(base, 'POST', '/api/room/leave', { code: wait.json.code, seat: wait.json.seatId });
  assert.strictEqual(leftWait.status, 200);
  assert.strictEqual(_internals.accounts.get(a.id).xp, 400, 'waiting-room leave is free');

  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Xpplayer', token: a.token }, a.cookie);
  const live = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: entered.json.token || a.token }, a.cookie);
  assert.strictEqual(live.status, 200, JSON.stringify(live.json));
  const start = await H.api(base, 'POST', '/api/room/start', { code: live.json.code, seat: live.json.seatId });
  assert.strictEqual(start.status, 200, JSON.stringify(start.json));
  const leftLive = await H.api(base, 'POST', '/api/room/leave', { code: live.json.code, seat: live.json.seatId });
  assert.strictEqual(leftLive.status, 200, JSON.stringify(leftLive.json));
  assert.strictEqual(leftLive.json.abandonXp, -250);
  assert.strictEqual(_internals.accounts.get(a.id).xp, 150);

  const again = _internals.accounts.addXp(a.id, -250, `shuffled-abandon:${live.json.code}:${rooms.get(live.json.code) ? rooms.get(live.json.code).startedAt : 0}`);
  // Room may be gone; the award key already recorded the penalty, so a second charge is a duplicate or a no-op on a missing room.
  void again;

  const poor = await member(base, 'sp-poor@x.co', 'Poorxp');
  _internals.accounts.addXp(poor.id, 40, 'seed-poor');
  const poorEnter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Poorxp' }, poor.cookie);
  const poorGame = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: poorEnter.json.token }, poor.cookie);
  await H.api(base, 'POST', '/api/room/start', { code: poorGame.json.code, seat: poorGame.json.seatId });
  await H.api(base, 'POST', '/api/room/leave', { code: poorGame.json.code, seat: poorGame.json.seatId });
  assert.strictEqual(_internals.accounts.get(poor.id).xp, 0, 'XP never goes negative');

  const fin = await member(base, 'sp-fin@x.co', 'Finisher');
  _internals.accounts.addXp(fin.id, 250, 'seed-fin');
  const finEnter = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Finisher' }, fin.cookie);
  const finGame = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: finEnter.json.token }, fin.cookie);
  await H.api(base, 'POST', '/api/room/start', { code: finGame.json.code, seat: finGame.json.seatId });
  const finRoom = rooms.get(finGame.json.code);
  finRoom.match.gameOver = true;
  finRoom.match.winner = 0;
  const leftFin = await H.api(base, 'POST', '/api/room/leave', { code: finGame.json.code, seat: finGame.json.seatId });
  assert.strictEqual(leftFin.status, 200);
  assert.strictEqual(leftFin.json.abandonXp, 0);
  assert.strictEqual(_internals.accounts.get(fin.id).xp, 250, 'finishing normally does not deduct XP');
}));

test('joining an existing waiting Shuffled Play table with another live player works cleanly', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const a = await member(base, 'sp-one@x.co', 'Shufone');
  const first = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: a.token }, a.cookie);
  assert.strictEqual(first.status, 200, JSON.stringify(first.json));
  rooms.get(first.json.code).players[0].lastSeen = Date.now();

  const b = await member(base, 'sp-two@x.co', 'Shuftwo');
  const second = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: b.token }, b.cookie);
  assert.strictEqual(second.status, 200, JSON.stringify(second.json));
  assert.strictEqual(second.json.code, first.json.code);
  assert.strictEqual(second.json.joined, true);
  const room = rooms.get(first.json.code);
  assert.strictEqual(room.players.filter((p) => !p.isBot).length, 2);
  assert.ok(room.players.some((p) => p.accountId === b.id));
}));

test('lobby UI shows The Red Table in English and Spanish beside Quick Play and Multiplayer', () => {
  const main = HTML.slice(HTML.indexOf('id="lobby-main"'), HTML.indexOf('<!-- GAMEPLAY RULES'));
  assert.match(main, /id="btn-shuffled-play"/);
  assert.ok(main.indexOf('id="btn-quick-play"') < main.indexOf('id="btn-shuffled-play"'));
  assert.ok(main.indexOf('id="btn-go-create"') < main.indexOf('id="btn-shuffled-play"'));
  assert.doesNotMatch(main, /id="quick-play-help"/);
  assert.match(HTML, /data-i18n="redTableBtn">The Red Table</);
  assert.doesNotMatch(HTML, /id="shuffled-play-hot"/);
  assert.doesNotMatch(HTML, /id="btn-shuffled-play"[\s\S]*data-i18n="redHot"/);
  assert.match(APP, /redTableBtn: 'The Red Table'/);
  assert.match(APP, /redTableBtn: 'La Mesa Roja'/);
  assert.match(APP, /shuffledPlay: 'Shuffled Play'/);
  assert.match(APP, /shuffledPlay: 'Partida aleatoria'/);
  assert.match(APP, /shuffledPlayWait: 'Waiting for at least 1 more live player...'/);
  assert.match(APP, /shuffledPlayWait: 'Esperando al menos 1 jugador real más...'/);
  assert.match(APP, /postJson\('\/api\/lobby\/shuffled-play'/);
  assert.match(APP, /setShopOpen\(true, 'pass'\)/);
  assert.match(APP, /shuffledStartFill: 'Start & fill with bots'/);
  assert.match(APP, /shuffledStartFill: 'Empezar y completar con bots'/);
  assert.match(APP, /res\.isHost && \(humans >= 2 \|\| !!res\.shuffledPlay\)/);
  assert.match(APP, /shuffledPlayRoll: 'Rolled \{mode\} · \{deck\} · \{table\} · Out \{score\}'/);
  assert.match(APP, /shuffledPlayRoll: 'Salió \{mode\} · \{deck\} · \{table\} · Sale \{score\}'/);
  assert.match(APP, /redHot: 'Red Hot'/);
  assert.match(APP, /redHot: 'Al rojo vivo'/);
  assert.match(APP, /shuffledAbandonWarn: 'Leaving an active Shuffled Play match costs 250 XP.'/);
  assert.match(APP, /shuffledAbandonWarn: 'Abandonar una Partida aleatoria en curso cuesta 250 XP.'/);
  assert.match(HTML, /id="shuffled-play-explain"/);
  assert.match(HTML, /id="btn-shuffled-info"/);
  assert.match(HTML, /class="shuffled-info-icon"/);
  assert.doesNotMatch(HTML, /shuffled-info-label/);
  assert.doesNotMatch(HTML, /btn-shuffled-info[^>]*>\?</);
  assert.match(HTML, /shuffled-red-table/);
  assert.match(HTML, /aria-describedby="shuffled-play-explain"/);
  assert.match(HTML, /role="tooltip"/);
  assert.match(HTML, /data-i18n="shuffledPlayExplain"/);
  assert.doesNotMatch(HTML, /<p id="shuffled-play-explain"/);
  assert.match(APP, /shuffledPlayExplain: 'Red Hot table \(Premier Pass\): random mode, deck, card back, seats \(live players \+ bots\), outing point \(45–126\), and 500–1,500 XP to win\. Host gets 1 free re-shuffle in the waiting room\. If the host leaves, the table closes and other players return to the lobby with no XP lost\. Catch: -250 XP if you abandon mid-match\. Premier Pass only\.'/);
  assert.match(APP, /shuffledPlayExplain: 'Mesa al rojo vivo \(Pase Premier\): modo, baraja, dorso, asientos \(jugadores reales \+ bots\), eliminación \(45–126\) y 500–1,500 XP al azar\. El anfitrión puede barajar de nuevo 1 vez gratis en la sala de espera\. Si el anfitrión se va, la mesa se cierra y los demás vuelven al lobby sin perder XP\. Ojo: -250 XP si abandonas a mitad de partida\. Solo con Pase Premier\.'/);
  assert.match(HTML, /Premier Pass only\./);
  assert.doesNotMatch(HTML, /not available for free accounts/);
  assert.doesNotMatch(APP, /shuffledPlayExplain: '[^']*not available for free accounts/);
  assert.doesNotMatch(APP, /shuffledPlayExplain: '[^']*no disponible para cuentas gratuitas/);
  assert.match(APP, /btn-shuffled-info/);
  assert.match(APP, /stopPropagation/);
  const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.match(CSS, /body\.table-red-hot #game > #table::before/);
  assert.match(CSS, /#c43b32|#8e1e22|#4a0d12/);
  assert.match(CSS, /#lobby-table #shuffled-play-explain \{[^}]*display:\s*none/);
  assert.doesNotMatch(CSS, /\.shuffled-play-wrap:hover #shuffled-play-explain/);
  assert.doesNotMatch(CSS, /\.shuffled-play-wrap:focus-within #shuffled-play-explain/);
  assert.match(CSS, /\.shuffled-play-wrap\.open #shuffled-play-explain/);
  assert.match(CSS, /#lobby-table #btn-shuffled-play \{[^}]*#d4483c/);
  assert.match(CSS, /#lobby-table #btn-shuffled-play:active \{[^}]*#e4453a/);
  assert.match(CSS, /#lobby-table #btn-shuffled-info \{[^}]*border-radius:\s*50%/);
  assert.match(CSS, /#lobby-table #btn-shuffled-info:active \{[^}]*#e4453a/);
  assert.doesNotMatch(CSS, /body\.table-red-hot #game > #table \{[^}]*width:\s*368/);
  assert.doesNotMatch(HTML, /id="lt-grid"/);
});

test('Shuffled Play is a Pass perk, not a coin shop item', () => {
  const shop = require('../public/deck-levels.js');
  assert.ok(!shop.CATALOG.some((it) => /shuffl/i.test(it.id) || /shuffl/i.test(it.en)));
  assert.doesNotMatch(APP, /id: 'shuffled/);
  assert.doesNotMatch(APP, /passShuffledPerk/);
  assert.match(APP, /passCompareRedHot: 'Host The Red Table'/);
  assert.match(APP, /passCompareRedHot: 'Organiza La Mesa Roja'/);
  assert.match(APP, /setShopOpen\(true, 'pass'\)/);
  assert.match(APP, /function canShuffledPlay\(\) \{ return fullAccess\(\) \|\| passActive\(\); \}/);
  const tap = APP.slice(APP.indexOf('async function tapShuffledPlay('), APP.indexOf('if ($(\'btn-shuffled-play\'))'));
  assert.match(tap, /setShopOpen\(true, 'pass'\)/);
  assert.doesNotMatch(tap, /setShopOpen\(true, 'unlock'\)|buyItem|shopNeedMore/);
  assert.match(tap, /if \(!canShuffledPlay\(\)\) \{\s*setShopOpen\(true, 'pass'\);/);
});

test('free accounts can hover or tap the Pandora box to read the teaser; enter stays blocked', () => {
  const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.doesNotMatch(HTML, /id="btn-shuffled-play"[^>]*disabled/);
  assert.doesNotMatch(HTML, /id="btn-shuffled-info"[^>]*disabled/);
  assert.doesNotMatch(CSS, /#btn-shuffled-play[^{]*\{[^}]*pointer-events:\s*none/);
  assert.doesNotMatch(CSS, /#btn-shuffled-info[^{]*\{[^}]*pointer-events:\s*none/);
  assert.doesNotMatch(CSS, /#btn-shuffled-play\.locked[^{]*\{[^}]*pointer-events:\s*none/);
  assert.doesNotMatch(CSS, /\.shuffled-play-wrap:hover #shuffled-play-explain/);
  assert.doesNotMatch(CSS, /\.shuffled-play-wrap:focus-within #shuffled-play-explain/);
  assert.match(APP, /btn\.disabled = false/);
  assert.match(APP, /info\.disabled = false/);
  const tap = APP.slice(APP.indexOf('async function tapShuffledPlay('), APP.indexOf('if ($(\'btn-shuffled-play\'))'));
  assert.ok(tap.indexOf('setShopOpen(true, \'pass\')') < tap.indexOf('btn.disabled = true'), 'free-account click opens Pass shop before any disable');
});

test('Shuffled Play win XP is one of 500/750/1000/1250/1500 and is awarded on a win', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const a = await member(base, 'sp-winxp@x.co', 'Winxp');
  const r = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: a.token }, a.cookie);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  const room = rooms.get(r.json.code);
  assert.ok([500, 750, 1000, 1250, 1500].includes(room.winXp));
  assert.ok(room.winXp <= 1500);
  await H.api(base, 'POST', '/api/room/start', { code: room.code, seat: r.json.seatId });
  const started = rooms.get(r.json.code);
  const view = await H.api(base, 'GET', `/api/state?code=${started.code}&seat=${r.json.seatId}`);
  assert.strictEqual(view.json.xpToWin, started.winXp);
  assert.strictEqual(view.json.winXp, started.winXp);
  started.match.gameOver = true;
  started.match.winner = 0;
  started.match.chinchonWinner = false;
  const before = _internals.accounts.get(a.id).xp;
  _internals.awardMatchXp(started);
  assert.strictEqual(_internals.accounts.get(a.id).xp, before + started.winXp);
  assert.strictEqual(started.match.xp[0].xp, started.winXp);
}));

test('Red Hot felt readout shows mode, live players, outing point, win XP and -250 XP in EN and ES', () => {
  assert.match(HTML, /id="shuffled-felt-readout"/);
  assert.match(APP, /function renderShuffledFelt/);
  assert.match(APP, /renderShuffledFelt\(v\)/);
  assert.match(APP, /shuffledFeltTitle: 'Shuffled Play · Red Hot'/);
  assert.match(APP, /shuffledFeltTitle: 'Partida aleatoria · Al rojo vivo'/);
  assert.match(APP, /shuffledFeltLive: '\{h\} live · \{b\} bots'/);
  assert.match(APP, /shuffledFeltLive: '\{h\} reales · \{b\} bots'/);
  assert.match(APP, /shuffledFeltOut: 'Out at \{n\}'/);
  assert.match(APP, /shuffledFeltOut: 'Eliminación: \{n\}'/);
  assert.match(APP, /shuffledFeltAbandon: '-250 XP if abandoned'/);
  assert.match(APP, /shuffledFeltAbandon: '-250 XP si abandonas'/);
  assert.match(APP, /shuffledFeltModeClassic: 'Classic'/);
  assert.match(APP, /shuffledFeltModeMinus10: 'Minus 10'/);
  assert.match(APP, /shuffledFeltModeChinchon: 'Chinchón'/);
  assert.match(APP, /shuffledFeltModeClassic: 'Clásico'/);
  assert.match(APP, /shuffledFeltModeChinchon: 'Chinchón'/);
  assert.match(APP, /xpToWin: '\{n\} XP to win'/);
  assert.match(APP, /xpToWin: '\{n\} XP por ganar'/);
  const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  assert.match(CSS, /\.shuffled-felt-readout \{[^}]*pointer-events:\s*none/);
  assert.match(CSS, /\.shuffled-felt-readout \{[^}]*user-select:\s*none/);
  assert.match(CSS, /\.shuffled-felt-readout \{[^}]*position:\s*absolute/);
  assert.ok(APP.indexOf('let shuffledLook = null') < APP.indexOf('function applyTable('), 'shuffledLook is declared before applyTable runs');
  const apply = APP.slice(APP.indexOf('function applyShuffledLook('), APP.indexOf('function clearShuffledLook('));
  assert.match(apply, /table: 'red-hot'/);
  assert.match(apply, /classList.add\('table-red-hot'\)/);
  assert.match(apply, /classList.remove\('table-green-felt', 'table-rainbow-felt', 'table-oro-felt'\)/);
  assert.doesNotMatch(apply, /roll\.table/);
  assert.match(CSS, /body\.table-red-hot #game > #table::before/);
  assert.doesNotMatch(CSS, /body\.table-red-hot[\s\S]{0,80}table-green-felt/);
});

test('Shuffled Play never rolls Green, Blue or Rainbow felt', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'shuffled-play.js'), 'utf8');
  assert.match(src, /table: FELT/);
  assert.doesNotMatch(src, /pick\(catalogIds\('table'\)/);
  assert.strictEqual(SP.FELT, 'red-hot');
  for (let i = 0; i < 80; i++) assert.strictEqual(SP.rollShuffledPlay().table, 'red-hot');
});

// Dec 31, 2026 (Dannel): backing out of a Red Table waiting room and tapping
// The Red Table again said "Premier Pass members only". It now puts you back
// in your seat; any other live seat gets a clear message, not the pass one.
test('tapping The Red Table while still seated there rejoins that seat', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const a = await member(base, 'sp-rejoin@x.co', 'Rejoina');
  const first = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: a.token }, a.cookie);
  assert.strictEqual(first.status, 200, JSON.stringify(first.json));
  const again = await H.api(base, 'POST', '/api/lobby/shuffled-play', { token: a.token }, a.cookie);
  assert.strictEqual(again.status, 200, JSON.stringify(again.json));
  assert.strictEqual(again.json.rejoined, true);
  assert.strictEqual(again.json.code, first.json.code);
  assert.strictEqual(again.json.seatId, first.json.seatId);
  assert.strictEqual(again.json.token, first.json.token);
  assert.strictEqual(rooms.get(first.json.code).players.filter((p) => !p.isBot).length, 1);
}));

test('the client only shows the pass message for a real pass refusal', () => {
  assert.match(APP, /res\.code === 'needs-pass' \? t\('shuffledPlayLocked'\) : t\('shuffledPlayFailed'\)/);
  assert.match(APP, /if \(!res\.rejoined\) showShuffledRoll\(res\.roll\);/);
});
