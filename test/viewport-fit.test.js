'use strict';

// Oct 5, 2026 (Dannel): the game screen must fit the viewport with NO page
// scrolling, on desktop and on phones in portrait and landscape, for 2-7
// players and a 7- or 8-card hand. Layout/sizing only. These are CSS/JS
// guards in the style of phone-chat.test.js; the real check is a headless
// browser run (scrollHeight <= innerHeight at 390x844, 360x740, 844x390,
// 740x360, 1280x800, 1366x650, 1920x1080).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const pub = path.join(__dirname, '..', 'public');
const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(pub, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(pub, 'style.css'), 'utf8');

// The fit section is appended at the end of style.css so it wins the cascade.
const fit = css.slice(css.indexOf('Fit to the viewport (Oct 5, 2026)'));

function block(src, header) {
  const i = src.indexOf(header);
  assert.ok(i !== -1, `missing block: ${header}`);
  let depth = 0;
  for (let j = src.indexOf('{', i); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1);
  }
  throw new Error('unterminated block ' + header);
}
const rule = (src, sel) => {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = src.match(new RegExp(`(^|\\n)\\s*${esc}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `missing rule ${sel}`);
  return m[2];
};

test('fit section exists and comes after the old phone block (so it overrides it)', () => {
  assert.ok(css.indexOf('Fit to the viewport (Oct 5, 2026)') > css.indexOf('@media (max-width: 640px)'));
});

test('game screen is a viewport-capped column; only the table flexes', () => {
  const game = rule(fit, '#game');
  assert.match(game, /display:\s*flex/);
  assert.match(game, /flex-direction:\s*column/);
  assert.match(game, /height:\s*calc\(100dvh - 16px\)/);
  assert.match(game, /max-height:\s*calc\(100dvh - 16px\)/);
  assert.match(game, /max-height:\s*calc\(100vh - 16px\)/, 'vh fallback for browsers without dvh');
  assert.match(game, /overscroll-behavior:\s*none/);
  assert.match(game, /touch-action:\s*manipulation/);
  assert.match(game, /overflow-x:\s*hidden/);
  assert.match(rule(fit, '#game > *'), /flex-shrink:\s*0/);
  const table = rule(fit, '#game > #table');
  assert.match(table, /flex:\s*1 1 430px/, 'never taller than the old 430px table');
  assert.match(table, /height:\s*auto/);
  assert.match(table, /container:\s*table \/ size/, 'piles and seats scale with the table');
});

test('piles and seats scale with the table, capped so they stay inside the felt', () => {
  assert.match(rule(fit, '#center'), /--pc-h:\s*clamp\(50px, min\(30cqh, 28cqw\), 124px\)/);
  assert.match(fit, /@container table \(max-width: 560px\) or \(max-height: 330px\)/);
});

test('hand is one row; cards size to the row (36-76px) so 8 cards + the arrow fit', () => {
  const hand = rule(fit, '#hand');
  assert.match(hand, /flex-wrap:\s*nowrap/);
  assert.match(hand, /overflow-x:\s*auto/, 'last resort: swipe inside the hand, never the page');
  assert.match(hand, /--hc-w:\s*clamp\(36px, calc\(\(100cqw - 8 \* var\(--hgap\) - 10px\) \/ 8\.4\), 76px\)/, "8 cards + arrow = 8.4 widths, less padding and the drawn outline (Dec 9)");
  const card = rule(fit, '#hand .card');
  assert.match(card, /width:\s*var\(--hc-w\)/);
  assert.match(card, /height:\s*calc\(var\(--hc-w\) \* 1\.4545\)/, 'same 76x110 proportions');
  assert.match(rule(fit, '#your-area'), /container:\s*hand \/ inline-size/);
});

test('phones (portrait): game column capped to the viewport', () => {
  const phone = block(fit, '@media (max-width: 640px)');
  assert.match(rule(phone, '#game'), /height:\s*calc\(100dvh - 8px\)/);
  assert.match(rule(phone, '#game'), /max-height:\s*calc\(100dvh - 8px\)/);
  assert.ok(!/#chat/.test(phone), 'chat is a floating bubble, not part of the column');
});

test('phones (landscape): table left, the rest right', () => {
  const land = block(fit, '@media (orientation: landscape) and (max-height: 500px)');
  const game = rule(land, '#game');
  assert.match(game, /display:\s*grid/);
  assert.match(game, /height:\s*calc\(100dvh - 8px\)/);
  assert.match(game, /grid-template-columns:\s*minmax\(0, 45fr\) minmax\(0, 55fr\)/);
  assert.match(rule(land, '#game > *'), /grid-column:\s*2/);
  assert.match(rule(land, '#game > #table'), /grid-column:\s*1;\s*grid-row:\s*1 \/ -1/);
  assert.ok(!/#chat/.test(land), 'chat is a floating bubble, not in the grid');
});

test('JS: landscape phones count as compact (seat arc)', () => {
  assert.match(js, /const COMPACT_MQ = '\(max-width: 640px\), \(orientation: landscape\) and \(max-height: 500px\)';/);
  assert.match(js, /const narrow = window\.matchMedia && window\.matchMedia\(COMPACT_MQ\)\.matches;/);
});

test('wide desktop: no separate chat float beside the board (same bubble everywhere)', () => {
  assert.ok(!/left:\s*calc\(50% \+ 376px\)/.test(css));
  assert.match(css, /#app \{ max-width: 760px;/);
});

test('lobby fills the viewport; its list and chat log scroll inside their panels', () => {
  assert.match(rule(fit, '#app:has(> #globby:not(.hidden) > #lobby-main:not(.hidden))'), /height:\s*100dvh/);
  assert.match(rule(fit, '#lobby-main #lobby-members'), /overflow-y:\s*auto/);
  assert.match(rule(fit, '#lobby-main #lobby-chat-log'), /overflow-y:\s*auto/);
});

test('layout lock: game is pinned, south slots are reserved, pinch zoom stays available', () => {
  assert.match(html, /width=device-width, initial-scale=1/);
  assert.doesNotMatch(html, /maximum-scale\s*=\s*1/);
  assert.doesNotMatch(html, /user-scalable\s*=\s*no/);
  assert.match(html, /id="south"/);
  assert.match(html, /id="action-slot"/);
  assert.match(html, /id="arrange-row"/);
  assert.ok(html.indexOf('id="action-slot"') < html.indexOf('id="hand"'), 'action slot is above the hand');
  assert.ok(html.indexOf('id="close-options"') < html.indexOf('id="hand"'), 'Confirm/Cancel sit in the reserved row above the hand');
  assert.ok(html.indexOf('id="south"') < html.indexOf('id="your-area"'));
  assert.ok(html.indexOf('id="your-area"') < html.indexOf('id="round-end"'));
  assert.match(rule(fit, '#action-slot'), /min-height:\s*72px/);
  const land = block(fit, '@media (orientation: landscape) and (max-height: 500px)');
  assert.match(rule(land, '#action-slot'), /min-height:\s*52px/);
  assert.match(rule(fit, '#hand'), /min-height:\s*calc\(var\(--hc-w\) \* 1\.4545 \+ 16px\)/);
  assert.match(css, /overscroll-behavior:\s*none/);
  assert.match(css, /html, body \{[^}]*touch-action:\s*manipulation/);
  const reBlock = js.slice(js.indexOf('if (roundEnd) {'), js.indexOf('const finalLo'));
  assert.ok(!/your-area.*hidden/.test(reBlock), 'round-end must not collapse #your-area');
  assert.match(css, /#south:has\(> #round-end:not\(\.hidden\)\) > #round-end/);
  assert.match(rule(fit, '#turn-marker'), /white-space:\s*nowrap/);
  const narrow = block(fit, '@media (max-width: 380px)');
  assert.match(rule(narrow, '#board-top'), /min-height:\s*130px/);
});
