'use strict';

// Dec 24, 2026: home footer showed the support email twice — once at the end
// of the legal nav (from legal.js) and again on the line below (from HTML).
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
const LEGAL = fs.readFileSync(path.join(ROOT, 'public/legal.js'), 'utf8');

const SUPPORT_EN = 'support@playchinchon.com';
const SUPPORT_ES = 'soporte@playchinchon.com';

function textOf(html) {
  return html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function countEmail(text, email) {
  const re = new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
  return (String(text).match(re) || []).length;
}

function countMailto(html, email) {
  const re = new RegExp('mailto:' + email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
  return (String(html).match(re) || []).length;
}

function assertFooterEmailOnce(footerHtml, email, label) {
  assert.equal(countMailto(footerHtml, email), 1, label + ' mailto');
  assert.equal(countEmail(textOf(footerHtml), email), 1, label + ' visible');
}

function footerSlice(html) {
  const start = html.indexOf('id="site-footer"');
  assert.ok(start >= 0, 'site-footer present');
  const end = html.indexOf('</footer>', start);
  assert.ok(end > start, 'site-footer closes');
  return html.slice(start, end + '</footer>'.length);
}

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

function renderHomeFooter(lang) {
  const nav = { innerHTML: '' };
  const support = {
    href: 'mailto:' + SUPPORT_EN,
    textContent: SUPPORT_EN,
    setAttribute(name, value) { if (name === 'href') this.href = value; },
  };
  const document = {
    title: '',
    getElementById(id) {
      if (id === 'site-footer-nav') return nav;
      if (id === 'app') return {};
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '.site-footer-support a') return [support];
      if (sel === '.auth-legal') return [];
      return [];
    },
  };
  const ctx = { window: {}, document };
  vm.runInNewContext(LEGAL, ctx);
  ctx.window.ChinchonLegal.renderChrome(lang);
  return `<footer id="site-footer">${nav.innerHTML}<p class="site-footer-support"><a href="${support.href}">${support.textContent}</a></p></footer>`;
}

test('home footer HTML lists the support email once, on its own line', () => {
  const footer = footerSlice(HTML);
  assertFooterEmailOnce(footer, SUPPORT_EN, 'home HTML');
  assert.match(footer, /<nav id="site-footer-nav"/);
  assert.match(footer, /<p class="site-footer-support"><a href="mailto:support@playchinchon\.com"/);
  assert.doesNotMatch(footer.slice(footer.indexOf('<nav'), footer.indexOf('</nav>')), /support@playchinchon\.com/);
});

test('legal.js paints the home footer with the support email once in EN and ES', () => {
  const en = renderHomeFooter('en');
  assertFooterEmailOnce(en, SUPPORT_EN, 'EN render');
  assert.match(textOf(en), /Play Chinchón · Rules · FAQ · Terms · Privacy · Refunds · Cookies/);
  assert.doesNotMatch(textOf(en), /Cookies · support@playchinchon\.com/);

  const es = renderHomeFooter('es');
  assertFooterEmailOnce(es, SUPPORT_ES, 'ES render');
  assert.equal(countEmail(textOf(es), SUPPORT_EN), 0);
  assert.match(textOf(es), /Play Chinchón · Reglas · Preguntas frecuentes · Términos · Privacidad · Reembolsos · Cookies/);
  assert.doesNotMatch(textOf(es), /Cookies · soporte@playchinchon\.com/);
});

test('served home pages and legal pages keep one support email in the footer', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  try {
    const home = await get(port, '/');
    assert.equal(home.status, 200);
    assertFooterEmailOnce(footerSlice(home.body), SUPPORT_EN, 'GET /');

    const es = await get(port, '/es/');
    assert.equal(es.status, 200);
    assertFooterEmailOnce(footerSlice(es.body), SUPPORT_ES, 'GET /es/');
    assert.equal(countEmail(textOf(footerSlice(es.body)), SUPPORT_EN), 0);

    for (const [pathname, email] of [['/faq', SUPPORT_EN], ['/faq?lang=es', SUPPORT_ES], ['/rules', SUPPORT_EN], ['/terms?lang=es', SUPPORT_ES]]) {
      const page = await get(port, pathname);
      assert.equal(page.status, 200, pathname);
      const footer = page.body.slice(page.body.indexOf('<footer'), page.body.indexOf('</footer>') + 9);
      assertFooterEmailOnce(footer, email, pathname);
    }

    const rendered = publicPages.renderPublicPage('/privacy', 'en');
    const privacyFooter = rendered.slice(rendered.indexOf('<footer'), rendered.indexOf('</footer>') + 9);
    assertFooterEmailOnce(privacyFooter, SUPPORT_EN, 'privacy');
  } finally {
    await new Promise((r) => server.close(r));
  }
});
