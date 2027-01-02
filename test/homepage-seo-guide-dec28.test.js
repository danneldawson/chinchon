'use strict';

// Dec 28, 2026: homepage SEO refresh — one H1, crawlable newcomer guide,
// JSON-LD, /es/ English return link, and FAQ coin wording aligned with /terms.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createServer } = require('../server');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

function get(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.request({ method: 'GET', hostname: '127.0.0.1', port, path: pathname }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
}

test('homepage has a single H1, the new title, and the new meta description', () => {
  const h1s = [...HTML.matchAll(/<h1\b[^>]*>[\s\S]*?<\/h1>/g)].map((m) => m[0]);
  assert.equal(h1s.length, 1);
  assert.match(h1s[0], /<h1 id="title">Play Chinchón Online<\/h1>/);
  assert.match(HTML, /<title>Play Chinchón Online — Spanish Card Game in Your Browser<\/title>/);
  assert.match(HTML, /<meta name="description" content="Play Chinchón in your browser against bots or with friends\. Start as a guest with no account, or learn the Spanish card game with a guided tutorial\." \/>/);
  assert.doesNotMatch(HTML, /Yearly Pass|Premium Pass|Yearly/);
  const guide = HTML.slice(HTML.indexOf('id="home-guide"'), HTML.indexOf('</article>', HTML.indexOf('id="home-guide"')));
  assert.doesNotMatch(guide, /\$8\.99/);
  assert.doesNotMatch(guide, /Chin-Poquer/);
  assert.doesNotMatch(h1s[0], /Chin-Poquer/);
  assert.doesNotMatch(HTML, /<title>[^<]*Chin-Poquer/);
  assert.doesNotMatch(HTML, /<meta name="description"[^>]*Chin-Poquer/);
});

test('crawlable guide is in the initial HTML, not hidden by CSS or JS, and includes the annotated hand plus real links', () => {
  const start = HTML.indexOf('<article id="home-guide"');
  const end = HTML.indexOf('</article>', start);
  assert.ok(start > 0 && end > start, 'home-guide article is in index.html');
  const guide = HTML.slice(start, end);
  assert.doesNotMatch(guide, /class="[^"]*\bhidden\b/);
  assert.doesNotMatch(guide, /display:\s*none/);
  assert.doesNotMatch(HTML.slice(HTML.indexOf('<article id="home-guide"'), HTML.indexOf('<article id="home-guide"') + 80), /hidden/);
  assert.match(guide, /<h2[^>]*>What is Chinchón\?<\/h2>/);
  assert.match(guide, /<h2[^>]*>How to play Chinchón online on Play Chinchón<\/h2>/);
  assert.match(guide, /You win a game of Chinchón on Play Chinchón/);
  assert.match(guide, /6-7-10/);
  assert.match(guide, /aria-label="6 of Copas"/);
  assert.match(guide, /aria-label="7 of Copas"/);
  assert.match(guide, /aria-label="10 of Copas"/);
  assert.match(guide, /1 of Oros, wild/);
  assert.match(guide, /<a href="\/rules">/);
  assert.match(guide, /<a href="\/faq">/);
  assert.match(guide, /<a href="\/es\/">/);
  assert.match(guide, /<a href="\/terms">/);
  assert.match(HTML, /How to play Chinchón/);
  const text = guide.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const words = text.split(' ').length;
  assert.ok(words >= 600 && words <= 850, `guide word count ${words} is outside 600–850`);
  assert.match(CSS, /#globby:has\(> #lobby-main:not\(\.hidden\)\) > #home-guide/);
});

test('homepage JSON-LD is valid WebSite plus VideoGame / WebApplication data', () => {
  const blocks = jsonLdBlocks(HTML);
  assert.equal(blocks.length, 1);
  const data = blocks[0];
  assert.equal(data['@context'], 'https://schema.org');
  const graph = data['@graph'];
  assert.ok(Array.isArray(graph));
  const types = graph.flatMap((node) => Array.isArray(node['@type']) ? node['@type'] : [node['@type']]);
  assert.ok(types.includes('WebSite'));
  assert.ok(types.includes('VideoGame'));
  assert.ok(types.includes('WebApplication'));
  assert.ok(graph.some((node) => node.url === 'https://playchinchon.com/'));
});

test('served /es/ includes a real link back to the English homepage', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const es = await get(port, '/es/');
    assert.equal(es.status, 200);
    assert.match(es.body, /<html lang="es">/);
    assert.match(es.body, /<a href="\/">Play in English<\/a>/);
    const home = await get(port, '/');
    assert.match(home.body, /<h1 id="title">Play Chinchón Online<\/h1>/);
    assert.match(home.body, /application\/ld\+json/);
    const rules = await get(port, '/rules');
    assert.match(rules.body, /href="\/"/);
    assert.match(rules.body, /last player remaining under 101/);
    assert.match(rules.body, /1 lay-off pass/);
    const faq = await get(port, '/faq');
    assert.match(faq.body, /href="\/"/);
    assert.doesNotMatch(faq.body, /bought only/);
    assert.match(faq.body, /purchases and from free or promotional bonuses/);
    assert.match(faq.body, /Finished matches award XP, never coins/);
    const faqEs = await get(port, '/faq?lang=es');
    assert.doesNotMatch(faqEs.body, /solo se compran/);
    assert.match(faqEs.body, /compras y de bonos gratuitos o promocionales/);
    const terms = await get(port, '/terms');
    assert.match(terms.body, /Free and promotional coins/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
