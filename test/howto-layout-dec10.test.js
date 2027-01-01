'use strict';
// Dec 10, 2026: How to play headings ran straight into their text on screens
// wider than 640px, because the rules-page layout CSS lived inside the
// phones-only media query. The layout must apply at every width, and the
// Spanish rules text must follow the no-accents house rule (n-tilde stays).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const pub = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
const css = pub('style.css').replace(/\/\*[\s\S]*?\*\//g, '');
const app = pub('app.js');

// Top-level CSS rules only (rules nested in any @media/@supports block are skipped).
function topLevelRules(src) {
  const out = [];
  let depth = 0, buf = '', sel = '';
  for (const ch of src) {
    if (ch === '{') {
      if (depth === 0) { sel = buf.trim(); buf = ''; } else buf += ch;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) { if (!sel.startsWith('@')) out.push({ sel, body: buf }); buf = ''; }
      else buf += ch;
    } else buf += ch;
  }
  return out;
}
function declsFor(selector) {
  return topLevelRules(css).filter((r) => r.sel.split(',').map((s) => s.trim()).includes(selector)).map((r) => r.body).join('\n');
}

test('How to play section headings are block headings at every screen width', () => {
  const title = declsFor('.rule-block .rule-title');
  assert.ok(title, '.rule-block .rule-title must be styled outside any media query');
  assert.match(title, /display:\s*block/);
  assert.match(title, /font-weight:\s*(700|800|bold)/);
  assert.match(declsFor('.rule-block .rule-body'), /display:\s*block/);
});

test('How to play body has readable line spacing and space between sections at every width', () => {
  const body = declsFor('.rule-block .rule-body') + declsFor('.rule-block');
  const lh = body.match(/line-height:\s*([\d.]+)\s*;/);
  assert.ok(lh && Number(lh[1]) >= 1.4, 'rules body line-height at least 1.4');
  const gap = declsFor('.gameplay-rules').match(/gap:\s*(\d+)px/);
  assert.ok(gap && Number(gap[1]) >= 18, 'space between rules sections');
});

test('How to play overlay is its own scroll pane so a mouse wheel can move through the mode cards', () => {
  const pane = declsFor('#gameplay:not(.hidden)');
  assert.ok(pane, '#gameplay:not(.hidden) must be styled outside any media query');
  assert.match(pane, /overflow-y:\s*auto/);
  assert.match(pane, /max-height:\s*calc\(100dvh - 32px\)/);
  assert.match(pane, /overscroll-behavior:\s*contain/);
  assert.match(app, /pane\.scrollTop = 0/);
  assert.match(app, /pane\.focus\(\{ preventScroll: true \}\)/);
});

test('How to play renders each heading as a real heading element', () => {
  const fn = app.slice(app.indexOf('function renderGameplayRules'), app.indexOf("$('btn-gameplay').onclick"));
  assert.match(fn, /createElement\('h2'\)/);
  assert.match(fn, /createElement\('h3'\)/);
  assert.match(fn, /createElement\('p'\)/);
  assert.match(fn, /rules-mode/);
});

test('Spanish How to play text has no accents (n-tilde kept)', () => {
  const es = app.slice(app.indexOf('const RULES_ES'), app.indexOf('function rulesForLang'));
  const smoking = es.slice(es.indexOf("id: 'smokingBreak'"));
  const rest = es.slice(0, es.indexOf("id: 'smokingBreak'"));
  assert.doesNotMatch(rest, /[áéíóúÁÉÍÓÚüÜ]/);
  assert.match(smoking, /clásicas/);
  assert.match(smoking, /rápido/);
  assert.match(smoking, /invitación/);
  assert.match(smoking, /rápida/);
  assert.match(es, /espanolas|españolas/);
  assert.match(es, /mel[e]s/);
});

test('Dannel\'s Doc edits (Dec 10, 2026): Spanish headings end with a colon; mode cards in each language', () => {
  const en = app.slice(app.indexOf('const RULES_EN'), app.indexOf('const RULES_ES'));
  const es = app.slice(app.indexOf('const RULES_ES'), app.indexOf('function rulesForLang'));
  const titles = (blk) => [...blk.matchAll(/\{ title: '((?:\\'|[^'])*)'/g)].map((m) => m[1]);
  const modes = (blk) => [...blk.matchAll(/mode: '((?:\\'|[^'])*)'/g)].map((m) => m[1]);
  assert.deepEqual(modes(en), ['Classic Mode', 'Minus 10 Mode', 'Chinchon Mode', 'One Killer Round', 'Smoking Break Mode', 'Chin-Poquer']);
  assert.deepEqual(modes(es), ['Modo Clasico:', 'Modo Menos 10:', 'Modo Chinchon:', 'Modo Ronda Mortal:', 'Modo Pausa de Cigarro:', 'Chin-Poquer:']);
  assert.equal(titles(en).filter((t) => t === 'How to win' || t === 'Closing' || t === 'Scoring' || t === 'Out and match').length >= 4, true);
  assert.ok(titles(en).includes('How to win'));
  assert.ok(titles(en).includes('Out and match'));
  for (const t of titles(es)) assert.ok(t.endsWith(':'), `Spanish heading "${t}" ends with a colon`);
  for (const t of modes(es)) assert.ok(t.endsWith(':'), `Spanish mode heading "${t}" ends with a colon`);
});
