'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PUB = path.join(__dirname, '..', 'public');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');

function loadBadgeFns() {
  const start = APP.indexOf('function levelBadgeBand(level)');
  const end = APP.indexOf('function renderFeltRules(v)');
  assert.ok(start !== -1 && end > start, 'badge helpers found in app.js');
  const snippet = APP.slice(start, end);
  const ctx = {
    t: (k) => (k === 'levelWord' ? 'Level' : k),
    escapeHtml: (s) => String(s),
  };
  vm.runInNewContext(snippet, ctx);
  return ctx;
}

test('levelBadgeBand maps all 5 locked bands with exact Version 2 hexes', () => {
  const { levelBadgeBand } = loadBadgeFns();
  assert.deepStrictEqual(
    [0, 9, 10, 24, 25, 49, 50, 99, 100, 250].map((n) => {
      const b = levelBadgeBand(n);
      return [b.band, b.fill, b.stroke, b.rim, b.dbl, b.dots];
    }),
    [
      ['bastos', '#025b28', '#f4f1ea', true, false, false],
      ['bastos', '#025b28', '#f4f1ea', true, false, false],
      ['copas', '#6e0006', '#f4f1ea', false, true, false],
      ['copas', '#6e0006', '#f4f1ea', false, true, false],
      ['espadas', '#002e72', '#f4f1ea', false, true, true],
      ['espadas', '#002e72', '#f4f1ea', false, true, true],
      ['oros', '#735308', '#f4f1ea', false, true, true],
      ['oros', '#735308', '#f4f1ea', false, true, true],
      ['chinchon', '#1a1d24', '#F4BE37', false, true, true],
      ['chinchon', '#1a1d24', '#F4BE37', false, true, true],
    ],
  );
});

test('levelBadgeSvg renders horizontal 96x60 viewBox at 38x24 and 96x60 with dynamic numbers', () => {
  const { levelBadgeSvg, seatLevelHtml } = loadBadgeFns();
  const s4 = levelBadgeSvg(4);
  assert.match(s4, /viewBox="0 0 96 60"/);
  assert.match(s4, /width="38" height="24"/);
  assert.match(s4, /fill="#f4f1ea".*fill="#025b28"/);
  assert.match(s4, />4<\/text>/);

  const s100 = levelBadgeSvg(100, { large: true });
  assert.match(s100, /width="96" height="60"/);
  assert.match(s100, /level-badge-lg/);
  assert.match(s100, /fill="#1a1d24"/);
  assert.match(s100, /stroke="#F4BE37" stroke-width="2\.2"/);
  assert.match(s100, />100<\/text>/);

  const seat = seatLevelHtml({ level: 37 }, 'div');
  assert.match(seat, /^<div class="seat-level" aria-label="Level 37" title="Level 37"><svg /);
  assert.match(seat, /fill="#002e72"/);
  assert.match(seat, />37<\/text>/);
  assert.strictEqual(seatLevelHtml({ level: null }, 'div'), '');
  const crowned = levelBadgeSvg(4, { crown: true });
  assert.match(crowned, /golden-crown-mark/);
  assert.match(crowned, /level-badge-crown/);
  assert.doesNotMatch(levelBadgeSvg(4), /golden-crown-mark/);
});

test('CSS sizes horizontal badges at 38x24 and 96x60 for level-up banners', () => {
  assert.match(CSS, /\.level-badge-svg\s*\{[^}]*width:\s*38px;\s*height:\s*24px;/);
  assert.match(CSS, /\.level-badge-svg\.level-badge-lg\s*\{[^}]*width:\s*96px;\s*height:\s*60px;/);
  assert.match(APP, /levelBadgeSvg\(me\.level/);
  assert.match(APP, /levelBadgeSvg\(c\.level/);
  assert.match(APP, /levelBadgeSvg\(model\.level, \{ large: true \}\)/);
});

test('the level 0 badge is transparent: no background, outline and number only (Dec 31)', () => {
  const { levelBadgeSvg } = loadBadgeFns();
  const zero = levelBadgeSvg(0);
  assert.match(zero, /level-badge-zero/);
  assert.doesNotMatch(zero, /fill="#025b28"/);
  assert.doesNotMatch(zero, /fill="#f4f1ea"\/>/);
  assert.match(zero, />0<\/text>/);
  const one = levelBadgeSvg(1);
  assert.doesNotMatch(one, /level-badge-zero/);
  assert.match(one, /fill="#025b28"/);
  const solidZero = levelBadgeSvg(0, { solid: true, crown: true });
  assert.doesNotMatch(solidZero, /level-badge-zero/);
  assert.match(solidZero, /fill="#025b28"/);
  assert.match(solidZero, /golden-crown-mark/);
  const silver = levelBadgeSvg(4, { medal: 'silver' });
  const bronze = levelBadgeSvg(0, { medal: 'bronze' });
  assert.match(silver, /level-badge-silver/);
  assert.match(silver, /fill="#e4e7ec"/);
  assert.match(silver, /fill="#111317".*>4<\/text>/);
  assert.match(bronze, /level-badge-bronze/);
  assert.match(bronze, /fill="#e0a36a"/);
  assert.doesNotMatch(bronze, /level-badge-zero/);
  assert.match(bronze, /fill="#111317".*>0<\/text>/);
});
