'use strict';

// Dec 24, 2026 (Dannel): Match Over Play again / Leave stay under the card
// without scrolling, and Leave from Match Over opens an XP and Level summary.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

function fnSource(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} missing`);
  let i = start + `function ${name}(`.length;
  let paren = 1;
  for (; i < APP.length && paren > 0; i++) {
    if (APP[i] === '(') paren++;
    else if (APP[i] === ')') paren--;
  }
  i = APP.indexOf('{', i);
  let depth = 0;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) break;
  }
  return APP.slice(start, i + 1);
}

function gameOverBlock() {
  const start = HTML.indexOf('<div id="gameover"');
  const end = HTML.indexOf('<!-- Displaced:', start);
  assert.ok(start >= 0 && end > start, 'gameover block missing');
  return HTML.slice(start, end);
}

function table(langKey) {
  const start = APP.indexOf(`  ${langKey}: {`);
  const end = APP.indexOf('\n  },', start);
  return APP.slice(start, end);
}

const postMatchSummaryModel = new Function(`${fnSource('postMatchSummaryModel')}; return postMatchSummaryModel;`)();

test('Match Over buttons sit under the card, outside the scrolling standings', () => {
  const block = gameOverBlock();
  const cardStart = block.indexOf('<div class="go-card">');
  const actions = block.indexOf('<div class="go-actions">');
  assert.ok(block.includes('class="go-stack"'), 'card and buttons share a stack');
  assert.ok(cardStart >= 0 && actions > cardStart, 'Play again / Leave sit after the card');
  assert.ok(block.indexOf('id="btn-rematch"') > actions);
  assert.ok(block.indexOf('id="btn-tolobby"') > actions);
  assert.match(block.slice(cardStart, actions), /id="go-board"/);
  assert.doesNotMatch(block.slice(cardStart, actions), /btn-rematch|btn-tolobby/);
  assert.match(HTML, /id="btn-rematch" class="primary" data-i18n="playAgain">Play again</);
  assert.match(HTML, /id="btn-tolobby" class="small" data-i18n="leave">Leave</);
});

test('Match Over card scrolls inside the stack; the action bar stays visible and opaque', () => {
  assert.match(CSS, /#table > #gameover \.go-stack \{[^}]*max-height:\s*100%;[^}]*min-height:\s*0;/);
  assert.match(CSS, /#table > #gameover \.go-card \{[^}]*overflow-y:\s*auto;[^}]*background:\s*#10131a;/);
  assert.match(CSS, /#table > #gameover \.go-actions \{[^}]*pointer-events:\s*auto;[^}]*flex-shrink:\s*0;/);
  assert.match(CSS, /#table > #gameover \.go-actions button \{[^}]*min-height:\s*44px;/);
});

test('phone Match Over overlay grows into the spare height under the table', () => {
  assert.match(CSS, /#game:has\(#table > #gameover:not\(\.hidden\)\) > #south/);
  assert.match(CSS, /#table > #gameover:not\(\.hidden\) \{[^}]*min-height:\s*calc\(100% \+ min\(240px, 30dvh\)\)/);
  assert.match(CSS, /#table > #gameover:not\(\.hidden\) \{[^}]*max-height:\s*calc\(100dvh - 128px\)/);
});

test('Leave from Match Over opens the XP summary; mid-match Leave still goes to the lobby', () => {
  const leaveOver = APP.slice(APP.indexOf("$('btn-tolobby').onclick"), APP.indexOf("$('btn-tolobby').onclick") + 1600);
  assert.match(leaveOver, /state\.view\.gameOver/);
  assert.match(leaveOver, /\/api\/room\/leave/);
  assert.match(leaveOver, /show\(\$\('postmatch-xp'\)\)/);
  assert.match(leaveOver, /renderPostMatchSummary\(\)/);
  const leaveMatch = APP.slice(APP.indexOf("$('btn-leave-match').onclick"), APP.indexOf("$('btn-leave-match').onclick") + 1400);
  assert.doesNotMatch(leaveMatch, /postmatch-xp/);
  assert.match(leaveMatch, /goToLobby\(\)/);
  assert.match(APP, /\$\('btn-pm-lobby'\)\.onclick = \(\) => \{[\s\S]*goToLobby\(\);/);
});

test('post-match summary markup has XP, level, progress, max-level, and Back to Lobby', () => {
  for (const id of ['postmatch-xp', 'pm-xp-earned', 'pm-xp-reason', 'pm-guest-note', 'pm-level', 'pm-total-xp', 'pm-xp-bar', 'pm-xp-fill', 'pm-max-level', 'pm-level-up', 'btn-pm-lobby']) {
    assert.ok(HTML.includes(`id="${id}"`), id);
  }
  assert.match(HTML, /data-i18n="backToLobbyCta">Back to Lobby</);
  assert.match(CSS, /#postmatch-xp \{[^}]*align-items:\s*center;/);
  assert.match(CSS, /\.pm-card\.level-up/);
  assert.match(CSS, /\.pm-max-level/);
});

test('every new Match Over / summary string exists in English and Spanish, Spanish without accents', () => {
  const keys = ['xpNone', 'postMatchTitle', 'postMatchGuestNote', 'postMatchMaxLevel', 'backToLobbyCta', 'xpWinReason', 'xpFinishReason', 'xpChinchonReason'];
  const en = table('en');
  const es = table('es');
  for (const k of keys) {
    assert.match(en, new RegExp(`\\n    ${k}: '`), `en ${k}`);
    const m = es.match(new RegExp(`\\n    ${k}: '((?:[^'\\\\]|\\\\.)*)'`));
    assert.ok(m, `es ${k}`);
    assert.doesNotMatch(m[1], /[áéíóúüñÁÉÍÓÚÜÑ¿¡]/, `es ${k} has no accents: ${m[1]}`);
  }
  assert.match(en, /backToLobbyCta: 'Back to Lobby'/);
  assert.match(es, /backToLobbyCta: 'Volver al lobby'/);
});

test('summary model: signed-in finish, win, guest, level-up, and max level', () => {
  const finish = postMatchSummaryModel({
    signedIn: true,
    gained: { xp: 250, reason: 'finish', total: 1250, level: 1, levelUp: true },
    account: { xp: 1250, level: 1, intoLevel: 250, perLevel: 1000, nextLevelAt: 2000 },
  });
  assert.deepStrictEqual(
    { xp: finish.xp, reason: finish.reason, level: finish.level, total: finish.total, levelUp: finish.levelUp, guest: finish.guest, maxLevel: finish.maxLevel },
    { xp: 250, reason: 'finish', level: 1, total: 1250, levelUp: true, guest: false, maxLevel: false },
  );

  const win = postMatchSummaryModel({
    signedIn: true,
    gained: { xp: 500, reason: 'win', total: 20500, level: 20, levelUp: false },
    account: { xp: 20500, level: 20, intoLevel: 500, perLevel: 1000, nextLevelAt: 21000 },
  });
  assert.strictEqual(win.xp, 500);
  assert.strictEqual(win.reason, 'win');
  assert.strictEqual(win.level, 20);
  assert.strictEqual(win.total, 20500);

  const guest = postMatchSummaryModel({ signedIn: false, gained: { xp: 500, reason: 'win' }, account: null });
  assert.strictEqual(guest.guest, true);
  assert.strictEqual(guest.xp, 0);
  assert.strictEqual(guest.level, 0);

  const maxed = postMatchSummaryModel({
    signedIn: true,
    gained: { xp: 250, reason: 'finish', total: 99000, level: 99, levelUp: false },
    account: { xp: 99000, level: 99, intoLevel: 0, perLevel: 1000, nextLevelAt: 100000, maxLevel: true },
  });
  assert.strictEqual(maxed.maxLevel, true);
  assert.strictEqual(maxed.levelUp, false);
});
