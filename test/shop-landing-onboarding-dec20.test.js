'use strict';
// Dec 20, 2026: Coin Shop previews, All-access pass comparison, tutorial first
// paint, and landing Rules + table preview.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const shop = require('../public/deck-levels.js');
const pass = require('../src/pass');
const { createServer } = require('../server');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');
const GT = fs.readFileSync(path.join(ROOT, 'public/guided-tutorial.js'), 'utf8');
const GTCSS = fs.readFileSync(path.join(ROOT, 'public/guided-tutorial.css'), 'utf8');
const SERVER = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');

function src(file, decl) {
  const start = file.indexOf(decl);
  assert.ok(start >= 0, decl + ' missing');
  let i = file.indexOf('{', start);
  let depth = 0;
  for (; i < file.length; i++) {
    if (file[i] === '{') depth++;
    else if (file[i] === '}' && --depth === 0) break;
  }
  return file.slice(start, i + 1);
}

function paidPassItems() {
  return shop.CATALOG.filter((it) => pass.COVERED_KINDS.includes(it.kind) && it.price > 0);
}

test('shop deck thumbs use real Stained Glass and Birra card art, not blank cream tiles', () => {
  const card = src(APP, 'function shopItemCard(');
  assert.match(card, /\/decks\/\$\{it\.id\}\/01-oros\.webp/, 'art-deck thumbs load the real 1 de Oros face');
  assert.match(card, /\/decks\/\$\{it\.id\}\/preview\.webp/, 'preview.webp remains the fallback');
  assert.match(card, /deck-thumb-art/);
  assert.match(CSS, /\.deck-thumb-art img \{ object-fit: cover; \}/);
  for (const deck of ['stained-glass', 'birra', 'hispania']) {
    const face = path.join(ROOT, 'public/decks', deck, '01-oros.webp');
    const preview = path.join(ROOT, 'public/decks', deck, 'preview.webp');
    assert.ok(fs.existsSync(face), face);
    assert.ok(fs.statSync(face).size > 2000, deck + ' 01-oros.webp is a real image');
    assert.ok(fs.existsSync(preview) && fs.statSync(preview).size > 1000, deck + ' preview.webp');
    for (const sample of ['01-oros', '01-bastos', '07-copas', '12-espadas']) {
      const f = path.join(ROOT, 'public/decks', deck, sample + '.webp');
      assert.ok(fs.existsSync(f) && fs.statSync(f).size > 2000, deck + '/' + sample);
    }
  }
  const faceHtml = src(APP, 'function deckFaceHtml(');
  assert.match(faceHtml, /\/decks\/\$\{deck\}\/\$\{nn\}-\$\{suit\}\.webp/);
  assert.match(card, /sample\.innerHTML = DECK_SAMPLE_CARDS\.map/);
});

test('every catalog card back and felt has a real swatch and EN/ES description', () => {
  const card = src(APP, 'function shopItemCard(');
  assert.match(card, /shop-back-swatch shop-back-\$\{it\.id\}/);
  assert.match(card, /shop-felt-swatch shop-felt-\$\{it\.id\}/);
  assert.match(card, /shopItemDesc\(it\)/);
  const backs = {
    'dos-esquinas': '/card-back.webp',
    horizonte: '/card-back-horizonte.webp',
    negro: '/card-back-negro.webp',
    rosa: '/card-back-rosa.webp',
  };
  for (const [id, file] of Object.entries(backs)) {
    assert.ok(shop.item(id), id);
    assert.match(CSS, new RegExp('\\.shop-back-' + id + ' \\{ background-image: url\\("' + file.replace('.', '\\.') + '"\\)'));
    assert.ok(fs.existsSync(path.join(ROOT, 'public', file.slice(1))), file);
  }
  for (const id of ['blue', 'green-felt', 'rainbow-felt']) {
    assert.ok(shop.item(id), id);
    assert.match(CSS, new RegExp('\\.shop-felt-' + id + ' \\{'));
  }
  assert.match(CSS, /\.shop-felt-blue \{ background: radial-gradient\(circle at 50% 42%, #2f6aa8/);
  assert.match(CSS, /body\.table-green-felt #game > #table::before/);
  assert.match(CSS, /\.shop-felt-green-felt \{[\s\S]*?#2f8a52/);
  assert.match(CSS, /\.shop-felt-rainbow-felt \{[\s\S]*?linear-gradient\(115deg/);
  const descKeys = [
    'shopDesc_dos_esquinas', 'shopDesc_horizonte', 'shopDesc_negro', 'shopDesc_rosa',
    'shopDesc_blue', 'shopDesc_green_felt', 'shopDesc_rainbow_felt',
  ];
  for (const k of descKeys) {
    const hits = [...APP.matchAll(new RegExp(k + ": '([^']*)'", 'g'))].map((m) => m[1]);
    assert.strictEqual(hits.length, 2, k + ' EN and ES');
    assert.ok(hits[0] && hits[1] && hits[0] !== hits[1], k + ' translated');
  }
  assert.match(APP, /shopDesc_dos_esquinas: 'Reverso clásico/);
  assert.match(APP, /shopDesc_blue: 'Paño azul/);
  assert.match(APP, /shopDesc_rainbow_felt: 'Paño arcoíris/);
});

test('All-access pass comparison uses the real catalog coin total, never a made-up number', () => {
  const paid = paidPassItems();
  const coins = paid.reduce((s, it) => s + it.price, 0);
  assert.strictEqual(coins, 2000, 'decks 800 + backs 300 + felts 100 + unlocks 800');
  assert.deepStrictEqual(paid.map((it) => it.id), [
    'stained-glass', 'birra', 'hispania', 'americana', 'horizonte', 'negro', 'rosa',
    'green-felt', 'rainbow-felt', 'bigger-rooms', 'more-bots', 'game-modes',
  ]);
  const compare = src(APP, 'function passBuySeparately(');
  assert.match(compare, /PASS_COVERED_KINDS/);
  assert.match(compare, /Number\(it\.price\)/);
  assert.doesNotMatch(compare, /1600|1100|7\.01/, 'totals come from the catalog, not literals');
  const render = src(APP, 'function renderPassCompare(');
  assert.match(render, /passCompareModes/);
  assert.doesNotMatch(render, /shopTabCoins/);
  assert.doesNotMatch(render, /toLocaleString/);
  assert.match(src(APP, 'function renderPassTab('), /renderPassCompare\(c\)/);
  assert.doesNotMatch(APP, /passCompareSave/);
  assert.doesNotMatch(src(APP, 'function renderPassCompare('), /pass-compare-save/);
  assert.match(APP, /passCompareIncludes: 'All decks, card backs, felt tables, Extra Game Modes/);
  assert.match(CSS, /\.pass-compare \{/);
  assert.strictEqual(pass.PASS.cents, 899);
});

test('tutorial start holds the empty coach pill and unlabeled Skip until the lesson hydrates', () => {
  assert.match(HTML, /id="gt-coach" class="gt-coach hidden"/);
  assert.match(HTML, /id="gt-done-btn"[^>]*>Back to lobby</);
  const start = src(GT, 'async function start(');
  assert.ok(start.indexOf("leave.textContent = tr('skip')") < start.indexOf('await open(0)'), 'Skip is labelled before the lesson request');
  assert.ok(start.indexOf('await open(0)') < start.indexOf("classList.remove('hidden')"), 'guided stays hidden until the lesson loads');
  assert.match(start, /gt-pending/);
  assert.match(start, /tr\('skip'\)/);
  assert.match(GT, /coachBox\.classList\.toggle\('hidden', !coachBox\.textContent\)/);
  assert.match(GTCSS, /#guided\.gt-pending \.gt-coach/);
  assert.match(GTCSS, /#guided:not\(\.gt-ready\) \.gt-coach:empty/);
});

test('landing page has a Rules link and a Spanish card preview, without touching the phone table', () => {
  const landing = HTML.slice(HTML.indexOf('id="lobby-enter"'), HTML.indexOf('id="lobby-main"'));
  assert.match(landing, /id="btn-landing-rules"[^>]*href="\/rules"[^>]*aria-label="Rules"/);
  assert.match(landing, /id="landing-preview"/);
  assert.match(landing, /id="landing-cards"/);
  assert.doesNotMatch(landing, /id="table"/, 'landing preview is not the phone card table');
  assert.match(APP, /rules: 'Rules'/);
  assert.match(APP, /rules: 'Reglas'/);
  assert.match(APP, /function paintLandingPreview\(/);
  assert.match(APP, /function openRules\(/);
  assert.match(APP, /\/rules/);
  assert.match(SERVER, /publicPages\.renderPublicPage/);
  assert.match(CSS, /\.landing-felt \{/);
  assert.match(CSS, /\.landing-card\.card \{/);
  // Active phone table lock stays in the existing fit CSS; this change does not restyle #table.
  assert.match(CSS, /#game > #table \{/);
  assert.doesNotMatch(CSS, /#landing-preview[^{]*#table/);
});

test('HTTP: /rules is the crawlable rules page, and deck/back preview assets are real images', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const get = (p) => new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: p }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
  try {
    const rules = await get('/rules');
    assert.strictEqual(rules.status, 200);
    assert.match(rules.type, /text\/html/);
    assert.match(rules.body.toString(), /How to Play Chinchón/);
    assert.match(rules.body.toString(), /rel="canonical" href="https:\/\/playchinchon.com\/rules"/);
    const home = await get('/');
    assert.match(home.body.toString(), /id="btn-landing-rules"/);
    assert.match(home.body.toString(), /id="landing-preview"/);
    for (const p of [
      '/decks/stained-glass/01-oros.webp',
      '/decks/birra/01-oros.webp',
      '/decks/hispania/01-oros.webp',
      '/decks/stained-glass/preview.webp',
      '/decks/birra/preview.webp',
      '/decks/hispania/preview.webp',
      '/decks/hispania/backs/madrid.webp',
      '/card-back.webp',
      '/card-back-horizonte.webp',
      '/card-back-negro.webp',
      '/card-back-rosa.webp',
    ]) {
      const r = await get(p);
      assert.strictEqual(r.status, 200, p);
      assert.match(r.type, /image\/webp/, p);
      assert.ok(r.body.length > 1000, p + ' is not an empty placeholder');
    }
  } finally {
    server.close();
  }
});
