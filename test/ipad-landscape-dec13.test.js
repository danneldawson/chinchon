'use strict';

// Dec 13, 2026 (Dannel): "The table when I put it in landscape mode on the
// iPad looks so small. A fix is to put landscape mode with the table on one
// side and the cards next to it." CSS-only change: on landscape screens from
// 960px wide (up to 1440px) the felt takes the left side and the right column
// is a slim strip with the scores, the action buttons and the hand, which
// wraps into rows of four. Checked in headless Chrome at 1024x768, 1180x820 and
// 1366x1024 (table 664 / 778 / 910px wide, up from 481 / 559 / 652). These
// guards stop the block being dropped or leaking into portrait and phones.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

const HEADER = '@media (orientation: landscape) and (min-width: 760px) and (max-width: 1440px) and (min-height: 520px) and (min-aspect-ratio: 1.15/1) {';

function blockAt(src, header) {
  const i = src.indexOf(header);
  assert.ok(i !== -1, 'missing media block: ' + header);
  let depth = 0;
  for (let j = i + header.length - 1; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1);
  }
  throw new Error('unterminated block');
}

const block = blockAt(css, HEADER);

test('tablet landscape block exists, is landscape-only and sits after the older two-column rules', () => {
  assert.ok(css.lastIndexOf(HEADER) === css.indexOf(HEADER), 'declared once');
  const old = css.indexOf('@media (min-width: 760px) and (min-height: 520px) and (min-aspect-ratio: 1.15/1) {');
  assert.ok(old !== -1 && css.indexOf(HEADER) > old, 'comes after the 960px desktop two-column block so it wins');
  assert.ok(css.indexOf(HEADER) > css.indexOf('@media (max-width: 640px) {'), 'after the phone blocks');
  assert.match(HEADER, /orientation: landscape/);
  assert.match(HEADER, /max-width: 1440px/, 'wide desktops keep their layout');
});

test('the table keeps the wide column and the right strip is a fixed slim width', () => {
  assert.match(block, /#game \{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) clamp\(330px, 32vw, 440px\)/);
  assert.ok(!/#game > #table \{/.test(block), 'the table box itself is not resized, only the columns');
});

test('the hand and the lay-off hand wrap into rows of four big cards', () => {
  const rule = block.slice(block.indexOf('#hand, #layoff-hand {'));
  const body = rule.slice(0, rule.indexOf('}'));
  assert.match(body, /flex-wrap:\s*wrap/);
  assert.match(body, /justify-content:\s*center/);
  assert.match(body, /--hc-w:\s*clamp\(62px, calc\(\(100cqw - 3 \* var\(--hgap\) - 10px\) \/ 4\), 100px\)/, 'four cards per row, 62 to 100px wide');
  assert.match(body, /overflow:\s*visible/, 'no sideways swipe in the grid');
  assert.match(block, /#hand \{ min-height: calc\(var\(--hc-w\) \* 2\.9091/, 'two rows are reserved so the hand never jumps');
  assert.match(block, /#hand \.hand-sep \{ display: none; \}/, 'the arrow is dropped; the dashed outline still marks the drawn card');
});

test('piles grow with the felt but stay capped', () => {
  assert.match(block, /#center \{ --pc-h: clamp\(50px, min\(30cqh, 28cqw\), 144px\); \}/);
});

test('portrait and phone-landscape rules are untouched', () => {
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: 500px\) \{\n  #app:has\(> #game:not\(\.hidden\)\) \{/, 'phone landscape block still present');
  assert.match(css, /@media \(max-width: 640px\) \{\n  #app:has\(> #game:not\(\.hidden\)\) \{ padding: 4px;/, 'phone portrait block still present');
  assert.match(css, /--hc-w: clamp\(36px, calc\(\(100cqw - 8 \* var\(--hgap\) - 10px\) \/ 8\.4\), 76px\);/, 'the one-row hand sizing is still the default');
  // Nothing in the new block can reach a phone: phones in landscape are at
  // most 500px tall (Dec 15: widened to 760x520 for zoomed or split iPads).
  assert.match(HEADER, /min-width: 760px/);
  assert.match(HEADER, /min-height: 520px/);
});

// v2 (Dec 13, 2026, Dannel): "Put the cards mid section and move the player
// name on the table towards where the cards are and rearrange the rest of the
// players accordingly."
const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const MQ = '(orientation: landscape) and (min-width: 760px) and (max-width: 1440px) and (min-height: 520px) and (min-aspect-ratio: 1.15/1)';

test('v2: the hand block is centred on the screen height in the right column', () => {
  assert.match(block, /#game > #south \{[^}]*position: absolute; grid-row: 1 \/ -1; top: 50%; transform: translateY\(-50%\)/);
  assert.match(block, /#game > #south \{[^}]*top: max\(9\.75rem, calc\(50% - 16rem\)\);[^}]*transform: none;/, 'short landscape windows keep it below the header');
});

test('v2: your seat plate sits on the right rim, facing the hand, inside the felt', () => {
  assert.match(block, /#game > #table #me-seat \{ left: calc\(50% \+ 50cqmin\); top: 50%; transform: translate\(-100%, -50%\); \}/);
});

test('v2: opponents rotate by -90 degrees with the same media query, and only there', () => {
  assert.ok(js.includes("const SIDE_SEAT_MQ = '" + MQ + "';"), 'JS uses the same query as the CSS block');
  assert.match(js, /seatAngle\(i, others\.length, narrow \? 140 : 160\) - \(sideSeat \? 90 : 0\)/);
  assert.match(js, /const sideSeat = window\.matchMedia && window\.matchMedia\(SIDE_SEAT_MQ\)\.matches;/);
  assert.match(js, /mq\.addEventListener\('change', again\)/, 'seats are re-placed when the iPad is rotated');
  // seatAngle itself is unchanged, so portrait, phones and desktop keep their seats.
  const src = js.slice(js.indexOf('function seatAngle('), js.indexOf('function isClosingSeat('));
  const seatAngle = new Function(src + '; return seatAngle;')();
  assert.strictEqual(seatAngle(0, 1), 270);
  assert.strictEqual(seatAngle(0, 2) - 90, 125, 'next player moves from upper left to bottom left, your left');
});
