const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

test('shop support email strings exist in English and Spanish (no accents)', () => {
  const enIdx = APP.indexOf('  en: {');
  const esIdx = APP.indexOf('  es: {');
  assert.ok(enIdx > 0 && esIdx > enIdx);
  const enBlock = APP.slice(enIdx, esIdx);
  const esBlock = APP.slice(esIdx, APP.indexOf('\n};', esIdx));

  assert.match(enBlock, /shopSupportLabel: 'Need help\?'/);
  assert.match(enBlock, /shopSupportEmail: 'support@playchinchon\.com'/);

  const esLabel = esBlock.match(/shopSupportLabel: '([^']+)'/);
  assert.ok(esLabel, 'Spanish shopSupportLabel missing');
  assert.doesNotMatch(esLabel[1], /[áéíóúÁÉÍÓÚüÜ¿¡]/, 'Spanish label must have no accents');
  assert.match(esBlock, /shopSupportEmail: 'soporte@playchinchon\.com'/);
});

test('renderShop displays clickable mailto support address for the active language', () => {
  const start = APP.indexOf('function renderShopFootnotes()');
  const end = APP.indexOf('const DECK_SAMPLE_CARDS', start);
  const body = APP.slice(start, end);
  assert.match(body, /shop-support/);
  assert.match(body, /t\('shopSupportLabel'\)/);
  assert.match(body, /t\('shopSupportEmail'\)/);
  assert.match(body, /mailto:\$\{t\('shopSupportEmail'\)\}/);
  assert.match(CSS, /\.shop-support\s*\{/);
  assert.match(CSS, /\.shop-support-link\s*\{/);
});
