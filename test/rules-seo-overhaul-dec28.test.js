'use strict';

// Dec 28, 2026: bilingual /rules SEO, accuracy, tables, illustrated hands,
// tutorial sync, trailing-slash redirect, and sitemap lastmod.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const { createServer } = require('../server');
const { FAQ } = require('../src/rules-page');
const GUIDED_TEXT = require('../public/guided-tutorial-text');
const { isChinchon } = require('../src/scoring');
const { isValidSet } = require('../src/melds');
const modes = require('../src/game-modes');

const ROOT = path.join(__dirname, '..');
const LEGAL_CSS = fs.readFileSync(path.join(ROOT, 'public/legal.css'), 'utf8');

function get(port, pathname, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ method: 'GET', hostname: '127.0.0.1', port, path: pathname, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

function htmlOf(res) {
  return res.body.toString('utf8');
}

function h1Count(html) {
  return (html.match(/<h1[\s>]/g) || []).length;
}

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
}

test('engine: one wild may complete a Chinchón; two substitute wilds may not; duplicate-suit sets are legal', () => {
  const c = (rank, suit, deckId = 0) => ({ rank, suit, deckId, id: `${rank}-${suit}-${deckId}` });
  assert.equal(isChinchon([c(1, 'Oros'), c(2, 'Copas'), c(3, 'Copas'), c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas')]), true);
  assert.equal(isChinchon([c(1, 'Oros', 0), c(1, 'Oros', 1), c(3, 'Copas'), c(4, 'Copas'), c(5, 'Copas'), c(6, 'Copas'), c(7, 'Copas')]), false);
  assert.equal(isValidSet([c(3, 'Oros', 0), c(3, 'Oros', 1), c(3, 'Copas')]), true);
  assert.equal(modes.allowLayoffs('classic'), true);
  assert.equal(modes.allowLayoffs('minus10'), true);
  assert.equal(modes.allowLayoffs('chinchon'), false);
  assert.equal(modes.allowLayoffs('oneKillerRound'), false);
  assert.equal(modes.allowLayoffs('smokingBreak'), true);
  assert.equal(modes.chinchonCloseScore('minus10'), -10);
});

test('HTTP /rules and /rules?lang=es: 200, one h1, titles, canonical, hreflang, OG, JSON-LD', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const en = await get(port, '/rules');
    const es = await get(port, '/rules?lang=es');
    const enLang = await get(port, '/rules?lang=en');
    assert.equal(en.status, 200);
    assert.equal(es.status, 200);
    const enHtml = htmlOf(en);
    const esHtml = htmlOf(es);
    assert.equal(h1Count(enHtml), 1);
    assert.equal(h1Count(esHtml), 1);
    assert.match(enHtml, /<title>Chinchón Rules: How to Play, Close and Score<\/title>/);
    assert.match(enHtml, /<meta name="description" content="Learn how to play Chinchón with an 80-card Spanish deck: runs, sets, closing, scoring and every game mode. Then play in your browser."/);
    assert.match(enHtml, /<h1>How to Play Chinchón<\/h1>/);
    assert.match(esHtml, /<title>Reglas del Chinchón: cómo jugar, cerrar y puntuar<\/title>/);
    assert.match(esHtml, /<meta name="description" content="Aprende a jugar al Chinchón con 80 cartas de la baraja española: escaleras, grupos, cierre y puntuación. Después, juega en tu navegador."/);
    assert.match(esHtml, /<h1>Cómo Jugar al Chinchón<\/h1>/);
    assert.match(enHtml, /rel="canonical" href="https:\/\/playchinchon.com\/rules"/);
    assert.match(htmlOf(enLang), /rel="canonical" href="https:\/\/playchinchon.com\/rules"/);
    assert.match(esHtml, /rel="canonical" href="https:\/\/playchinchon.com\/rules\?lang=es"/);
    for (const html of [enHtml, esHtml]) {
      assert.match(html, /hreflang="en" href="https:\/\/playchinchon.com\/rules"/);
      assert.match(html, /hreflang="es" href="https:\/\/playchinchon.com\/rules\?lang=es"/);
      assert.match(html, /hreflang="x-default" href="https:\/\/playchinchon.com\/rules"/);
      assert.doesNotMatch(html, /hreflang="en" href="https:\/\/playchinchon.com\/"/);
      assert.doesNotMatch(html, /hreflang="es" href="https:\/\/playchinchon.com\/es\/"/);
      assert.match(html, /property="og:title"/);
      assert.match(html, /property="og:description"/);
      assert.match(html, /property="og:url"/);
      assert.match(html, /property="og:type" content="article"/);
      assert.match(html, /property="og:image" content="https:\/\/playchinchon.com\/og-image.jpg"/);
      assert.match(html, /name="twitter:card"/);
      assert.match(html, /name="twitter:title"/);
      assert.match(html, /name="twitter:description"/);
      assert.match(html, /name="twitter:image"/);
      assert.match(html, /<time datetime="2026-12-28">2026-12-28<\/time>/);
      assert.match(html, /id="hand-1"/);
      assert.match(html, /id="hand-7"/);
      assert.match(html, /Classic scoring|Puntuación clásica/);
      assert.match(html, /One Killer Round|Modo Ronda Mortal/);
      assert.match(html, /The Red Table|La Mesa Roja/);
      assert.doesNotMatch(html, /Chin-Poquer|Chin-Póquer|Yearly Pass|Premium Pass|lowest leftover points/);
      const ld = jsonLdBlocks(html)[0];
      const types = ld['@graph'].map((n) => n['@type']);
      assert.deepEqual(types, ['Article', 'BreadcrumbList', 'FAQPage']);
      assert.equal(ld['@graph'][2].mainEntity.length, 6);
    }
    assert.match(enHtml, /property="og:locale" content="en_GB"/);
    assert.match(esHtml, /property="og:locale" content="es_ES"/);
    for (const item of FAQ.en) {
      assert.match(enHtml, new RegExp(item.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.match(enHtml, new RegExp(item.a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    for (const item of FAQ.es) {
      assert.match(esHtml, new RegExp(item.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.match(esHtml, new RegExp(item.a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    assert.match(enHtml, /Play Chinchón now/);
    assert.match(enHtml, /Start the Chinchón tutorial/);
    assert.match(enHtml, /href="\/\?tutorial=1"/);
    assert.match(esHtml, /href="\/es\/\?tutorial=1"/);
    assert.match(LEGAL_CSS, /font-weight:\s*400/);
    assert.match(LEGAL_CSS, /\.legal-page p[\s\S]*font-weight:\s*400/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('/rules/ redirects to /rules and keeps the language query', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const bare = await get(port, '/rules/');
    assert.equal(bare.status, 301);
    assert.equal(bare.headers.location, '/rules');
    const es = await get(port, '/rules/?lang=es');
    assert.equal(es.status, 301);
    assert.equal(es.headers.location, '/rules?lang=es');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('sitemap includes both rules URLs with lastmod', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const sitemap = await get(port, '/sitemap.xml');
    const xml = htmlOf(sitemap);
    assert.match(xml, /<loc>https:\/\/playchinchon.com\/rules<\/loc><lastmod>2026-12-28<\/lastmod>/);
    assert.match(xml, /<loc>https:\/\/playchinchon.com\/rules\?lang=es<\/loc><lastmod>2026-12-28<\/lastmod>/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('gzip HTML compression is available for /rules', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const gz = await get(port, '/rules', { 'Accept-Encoding': 'gzip' });
    assert.equal(gz.status, 200);
    assert.equal(gz.headers['content-encoding'], 'gzip');
    const html = zlib.gunzipSync(gz.body).toString('utf8');
    assert.match(html, /How to Play Chinchón/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('guided tutorial sync: duplicate-suit sets, 7 of a kind, Spanish combinaciones', () => {
  assert.match(GUIDED_TEXT.en.l1SetBody, /duplicate suits and identical cards/);
  assert.doesNotMatch(GUIDED_TEXT.en.l1SetBody, /different suits/);
  assert.match(GUIDED_TEXT.en['L5.intro'], /7 of a kind/);
  assert.match(GUIDED_TEXT.en['L5.intro'], /wild/);
  assert.match(GUIDED_TEXT.es.l1SetBody, /cartas identicas|cartas idénticas/);
  assert.doesNotMatch(JSON.stringify(GUIDED_TEXT.es), /meles/);
  assert.match(JSON.stringify(GUIDED_TEXT.es), /combinacion/);
  assert.match(GUIDED_TEXT.en['L1.intro'], /100 is still in/);
});

test('Spanish homepage rules icon label is translated in the initial HTML', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const es = await get(port, '/es/');
    const html = htmlOf(es);
    assert.match(html, /id="btn-landing-rules"[^>]*aria-label="Cómo jugar al Chinchón"/);
    assert.match(html, /title="Cómo jugar al Chinchón"/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
