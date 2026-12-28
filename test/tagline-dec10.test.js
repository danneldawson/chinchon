'use strict';
// Dec 10, 2026 (Dannel): the landing subtitle is "Gin Rummy's cousin".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');

test('the subtitle is the browser-play pitch, translated for Spanish', () => {
  assert.match(HTML, /<p id="tagline" class="tagline" data-i18n="tagline">Gin Rummy&rsquo;s Spanish-deck cousin — play free in your browser against bots or with friends, no download needed\.<\/p>/);
  assert.ok(APP.includes("tagline: 'Gin Rummy\\u2019s Spanish-deck cousin — play free in your browser against bots or with friends, no download needed.'"));
  assert.ok(APP.includes("tagline: 'El primo del Gin Rummy con baraja española: juega gratis en el navegador contra bots o con amigos, sin descargar nada.'"));
  assert.doesNotMatch(HTML, /abuela Grisel/);
});
