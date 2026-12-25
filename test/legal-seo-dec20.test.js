'use strict';

// Dec 20, 2026: footer, sign-in and shop notices, crawlable public pages,
// Spanish entry route, robots/sitemap, canonical/hreflang, and pinch-to-zoom.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { createServer } = require('../server');
const publicPages = require('../src/public-pages');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const LEGAL = fs.readFileSync(path.join(ROOT, 'public/legal.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

const EN_FOOTER = 'Play Chinchón · Rules · FAQ · Terms · Privacy · Refunds · Cookies · support@playchinchon.com';
const ES_FOOTER = 'Play Chinchón · Reglas · Preguntas frecuentes · Términos · Privacidad · Reembolsos · Cookies · soporte@playchinchon.com';
const EN_SIGNIN = 'By continuing, you agree to our Terms and acknowledge our Privacy Policy. Player names are permanent; contact support@playchinchon.com if you hit a typo.';
const ES_SIGNIN = 'Al continuar, aceptas nuestros Términos y reconoces nuestra Política de Privacidad. Los nombres de jugador son permanentes; escríbenos a soporte@playchinchon.com si cometiste un error tipográfico.';
const EN_BILLING = 'Payments, receipts, and applicable taxes are processed securely by Stripe on behalf of Play Chinchón. Coins never expire, cannot be cashed out or transferred, and unused coin packs are refundable within 14 days. The Premier Pass is $8.99 one-time · Lifetime access.';
const ES_BILLING = 'Los pagos, recibos e impuestos aplicables son procesados de forma segura por Stripe en nombre de Play Chinchón. Las monedas no vencen, no son transferibles ni canjeables por efectivo, y los paquetes sin usar tienen reembolso dentro de 14 días. El Pase Premier es $8.99 pago único · Acceso de por vida.';

function textOf(html) {
  return html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function get(port, pathname, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ method: 'GET', hostname: '127.0.0.1', port, path: pathname, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('PAYMENT_PROCESSOR_NAME is Stripe and both billing notices name Stripe', () => {
  assert.equal(publicPages.PAYMENT_PROCESSOR_NAME, 'Stripe');
  assert.match(LEGAL, /PAYMENT_PROCESSOR_NAME = 'Stripe'/);
  assert.match(LEGAL, /processed securely by \$\{PAYMENT_PROCESSOR_NAME\}/);
  assert.match(LEGAL, /procesados de forma segura por \$\{PAYMENT_PROCESSOR_NAME\}/);
  assert.equal(EN_BILLING.includes('Stripe'), true);
  assert.equal(ES_BILLING.includes('Stripe'), true);
  assert.match(HTML, /processed securely by Stripe on behalf of Play Chinchón/);
});

test('landing HTML has crawlable EN footer links, sign-in notice, and shop Stripe billing notice', () => {
  const footer = HTML.slice(HTML.indexOf('id="site-footer"'), HTML.indexOf('id="gameplay"'));
  assert.match(footer, /<a href="\/rules"/);
  assert.match(footer, /<a href="\/faq"/);
  assert.match(footer, /<a href="\/terms"/);
  assert.match(footer, /<a href="\/privacy"/);
  assert.match(footer, /<a href="\/refunds"/);
  assert.match(footer, /<a href="\/cookies"/);
  assert.match(footer, /mailto:support@playchinchon\.com/);
  assert.equal(textOf(footer).includes('Play Chinchón'), true);
  assert.match(textOf(footer), /Play Chinchón · Rules · FAQ · Terms · Privacy · Refunds · Cookies[\s\S]*support@playchinchon\.com/);

  const send = HTML.indexOf('id="btn-auth-send"');
  const afterSend = HTML.slice(send, HTML.indexOf('id="auth-code"'));
  assert.match(afterSend, /class="auth-legal"/);
  assert.match(afterSend, /<a href="\/terms">Terms<\/a>/);
  assert.match(afterSend, /<a href="\/privacy">Privacy Policy<\/a>/);
  assert.equal(textOf(afterSend).includes(EN_SIGNIN), true);

  for (const id of ['btn-auth-name', 'btn-auth-confirm', 'btn-auth-appear-continue']) {
    const i = HTML.indexOf(`id="${id}"`);
    assert.ok(i > 0, id);
    assert.match(HTML.slice(i, i + 700), /class="auth-legal"/);
  }

  const coinRow = HTML.indexOf('id="shop-coin-row"');
  const billing = HTML.indexOf('id="shop-billing"');
  assert.ok(billing > coinRow, 'billing notice sits under the Buy buttons');
  assert.equal(textOf(HTML.slice(billing, HTML.indexOf('id="guided"'))).includes(EN_BILLING), true);
  assert.doesNotMatch(HTML.slice(HTML.indexOf('id="shop-panel"')), /id="shop-footer-nav"/);
});

test('legal.js holds the exact EN/ES footer, sign-in, and Stripe billing strings', () => {
  assert.match(LEGAL, /rules: 'Rules'/);
  assert.match(LEGAL, /faq: 'FAQ'/);
  assert.match(LEGAL, /rules: 'Reglas'/);
  assert.match(LEGAL, /faq: 'Preguntas frecuentes'/);
  assert.match(LEGAL, /terms: 'Términos'/);
  assert.match(LEGAL, /privacy: 'Privacidad'/);
  assert.match(LEGAL, /refunds: 'Reembolsos'/);
  assert.match(LEGAL, /Al continuar, aceptas nuestros <a href="\/terms\?lang=es">Términos<\/a>/);
  assert.match(LEGAL, /Política de Privacidad/);
  const ctx = { window: {} };
  vm.runInNewContext(LEGAL, ctx);
  assert.equal(ctx.window.ChinchonLegal.COPY.en.billing, EN_BILLING);
  assert.equal(ctx.window.ChinchonLegal.COPY.es.billing, ES_BILLING);
  assert.match(ctx.window.ChinchonLegal.COPY.en.billing, /Stripe/);
  assert.match(ctx.window.ChinchonLegal.COPY.es.billing, /Stripe/);
  assert.match(ctx.window.ChinchonLegal.COPY.en.signInHtml, /<a href="\/terms">Terms<\/a>/);
  assert.match(ctx.window.ChinchonLegal.COPY.es.signInHtml, /Términos/);
  assert.match(LEGAL, /soporte@playchinchon\.com/);
  assert.match(APP, /ChinchonLegal\.renderChrome/);
  assert.match(APP, /\/es\\\/\?\$/);
});

test('footer is outside the game table and table CSS is unchanged', () => {
  const game = HTML.slice(HTML.indexOf('<section id="game"'), HTML.indexOf('<div id="shop-panel"'));
  assert.doesNotMatch(game, /site-footer/);
  assert.doesNotMatch(game, /shop-billing/);
  assert.match(CSS, /#game > #table/);
  assert.doesNotMatch(CSS, /#game > #table \{[^}]*site-footer/);
});

test('viewport allows pinch zoom on every public HTML page', () => {
  const pages = ['index.html', 'coins-success.html', 'coins-cancel.html'];
  for (const f of pages) {
    const html = fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
    assert.match(html, /width=device-width/);
    assert.match(html, /initial-scale=1/);
    assert.doesNotMatch(html, /maximum-scale\s*=\s*1/);
    assert.doesNotMatch(html, /user-scalable\s*=\s*no/);
  }
});

test('home page has canonical host, hreflang, and a descriptive title', () => {
  assert.match(HTML, /<title>Play Chinchón — Spanish Card Game Online<\/title>/);
  assert.match(HTML, /<link rel="canonical" href="https:\/\/playchinchon.com\/"/);
  assert.match(HTML, /hreflang="en" href="https:\/\/playchinchon.com\/"/);
  assert.match(HTML, /hreflang="es" href="https:\/\/playchinchon.com\/es\/"/);
  assert.match(HTML, /hreflang="x-default" href="https:\/\/playchinchon.com\/"/);
  assert.match(HTML, /<meta name="description" content="Play Chinchón online:/);
  assert.doesNotMatch(HTML, /<title>CHINCHON<\/title>/);
  assert.doesNotMatch(HTML, /<title>Chinchon<\/title>/);
});

test('public GET routes return 200 HTML or text, with SEO tags and accurate copy', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  try {
    const home = await get(port, '/');
    assert.equal(home.status, 200);
    assert.match(home.headers['content-type'], /text\/html/);
    assert.match(home.body, /<html lang="en">/);
    assert.match(home.body, /Play Chinchón — Spanish Card Game Online/);
    assert.match(home.body, /rel="canonical" href="https:\/\/playchinchon.com\/"/);
    assert.match(home.body, /href="\/rules"/);
    assert.doesNotMatch(home.body, /maximum-scale=1/);
    assert.doesNotMatch(home.body, /user-scalable=no/);

    const es = await get(port, '/es/');
    assert.equal(es.status, 200);
    assert.match(es.body, /<html lang="es">/);
    assert.match(es.body, /Play Chinchón — Juego de Cartas Español Online/);
    assert.match(es.body, /rel="canonical" href="https:\/\/playchinchon.com\/es\/"/);
    assert.match(es.body, /hreflang="es" href="https:\/\/playchinchon.com\/es\/"/);
    assert.match(es.body, /Juego de Cartas Español Online/);
    assert.match(textOf(es.body), /Play Chinchón · Reglas · Preguntas frecuentes · Términos · Privacidad · Reembolsos · Cookies[\s\S]*soporte@playchinchon\.com/);
    assert.match(es.body, /Al continuar, aceptas nuestros/);
    assert.match(es.body, /procesados de forma segura por Stripe/);
    assert.match(es.body, /\$8\.99 pago único · Acceso de por vida/);
    assert.match(es.body, /href="\/es\/"/);

    const esBare = await get(port, '/es');
    assert.equal(esBare.status, 301);
    assert.equal(esBare.headers.location, '/es/');

    for (const p of ['/rules', '/faq', '/privacy', '/terms', '/refunds', '/cookies']) {
      const r = await get(port, p);
      assert.equal(r.status, 200, p);
      assert.match(r.headers['content-type'], /text\/html/);
      assert.match(r.body, new RegExp(`rel="canonical" href="https://playchinchon.com${p}"`));
      assert.match(r.body, /hreflang="en"/);
      assert.match(r.body, /href="\/"/);
      assert.match(r.body, /\?lang=es/);
      assert.doesNotMatch(r.body, /maximum-scale=1/);
      assert.doesNotMatch(r.body, /user-scalable=no/);
      assert.doesNotMatch(r.body, /\[Merchant of Record/);
      const esPage = await get(port, p + '?lang=es');
      assert.equal(esPage.status, 200, p + ' es');
      assert.match(esPage.body, /<html lang="es">/);
      assert.match(esPage.body, /soporte@playchinchon\.com/);
    }

    const rules = await get(port, '/rules');
    assert.match(rules.body, /How to win/);
    assert.match(rules.body, /1 of Oros is wild/);
    const faq = await get(port, '/faq');
    assert.match(faq.body, /permanent/);
    assert.match(faq.body, /Stripe/);
    assert.match(faq.body, /support@playchinchon\.com/);
    const refunds = await get(port, '/refunds');
    assert.match(refunds.body, /14 days/);
    assert.match(refunds.body, /Stripe/);
    assert.match(refunds.body, /\$8\.99 one-time · Lifetime access/);
    const refundsEs = await get(port, '/refunds?lang=es');
    assert.match(refundsEs.body, /\$8\.99 pago único · Acceso de por vida/);
    const privacy = await get(port, '/privacy');
    assert.match(privacy.body, /6-digit/);
    const cookies = await get(port, '/cookies');
    assert.match(cookies.body, /chinchon_sid/);
    const terms = await get(port, '/terms');
    assert.match(terms.body, /permanent/);
    assert.match(terms.body, /\$8\.99 one-time · Lifetime access/);
    assert.match(terms.body, /Lifetime access to Premier Pass lasts for as long as the website playchinchon\.com exists and remains in operation\./);
    const termsEs = await get(port, '/terms?lang=es');
    assert.match(termsEs.body, /\$8\.99 pago único · Acceso de por vida/);
    assert.match(termsEs.body, /El acceso de por vida al Pase Premier dura mientras el sitio web playchinchon\.com exista y siga en funcionamiento\./);
    assert.doesNotMatch(faq.body, /123 Main|Inc\.|LLC|S\.L\./);

    const robots = await get(port, '/robots.txt');
    assert.equal(robots.status, 200);
    assert.match(robots.body, /User-agent: \*/);
    assert.match(robots.body, /Allow: \//);
    assert.match(robots.body, /Sitemap: https:\/\/playchinchon.com\/sitemap.xml/);

    const sitemap = await get(port, '/sitemap.xml');
    assert.equal(sitemap.status, 200);
    for (const p of ['https://playchinchon.com/', 'https://playchinchon.com/es/', 'https://playchinchon.com/rules', 'https://playchinchon.com/faq', 'https://playchinchon.com/privacy', 'https://playchinchon.com/terms', 'https://playchinchon.com/refunds', 'https://playchinchon.com/cookies']) {
      assert.match(sitemap.body, new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }

    const www = await get(port, '/faq', { Host: 'www.playchinchon.com' });
    assert.equal(www.status, 301);
    assert.equal(www.headers.location, 'https://playchinchon.com/faq');
    const local = await get(port, '/', { Host: 'localhost:' + port });
    assert.equal(local.status, 200);
    const railway = await get(port, '/', { Host: 'chinchon-production.up.railway.app' });
    assert.equal(railway.status, 200);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('Spanish footer and notice strings keep the requested accents', () => {
  assert.equal(ES_FOOTER.includes('Términos'), true);
  assert.equal(ES_FOOTER.includes('Preguntas frecuentes'), true);
  assert.equal(ES_SIGNIN.includes('tipográfico'), true);
  assert.equal(ES_BILLING.includes('único'), true);
  assert.equal(ES_BILLING.includes('días'), true);
  assert.ok(EN_FOOTER);
});
