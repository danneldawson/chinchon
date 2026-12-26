'use strict';

// Dec 25, 2026: the whole site uses Baloo 2 as the primary UI face.
// Form controls, option lists, mode explanations, the Rules modal, and
// public /rules + legal pages all name that family so browsers cannot
// fall back to a default control font.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createServer } = require('../server');

const ROOT = path.join(__dirname, '..');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');
const LEGAL = fs.readFileSync(path.join(ROOT, 'public/legal.css'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const SUCCESS = fs.readFileSync(path.join(ROOT, 'public/coins-success.html'), 'utf8');
const CANCEL = fs.readFileSync(path.join(ROOT, 'public/coins-cancel.html'), 'utf8');
const PAGES = fs.readFileSync(path.join(ROOT, 'src/public-pages.js'), 'utf8');

const UI = /font-family:\s*"Baloo 2", sans-serif/;

test('game UI form controls, options, and mode explanations use Baloo 2', () => {
  assert.match(CSS, /html, body, button, input, select, option, textarea, h2, h3\s*\{[^}]*font-family:\s*"Baloo 2", sans-serif/);
  assert.match(CSS, /button, input, select, option, textarea\s*\{[^}]*font-family:\s*inherit/);
  assert.match(CSS, /\.room-deck-select \{[^}]*font-family:\s*"Baloo 2", sans-serif/);
  assert.match(CSS, /\.room-deck-select option \{[^}]*font-family:\s*"Baloo 2", sans-serif/);
  assert.match(CSS, /\.game-mode-explain \{[^}]*font-family:\s*"Baloo 2", sans-serif/);
  assert.match(CSS, /#gameplay, #gameplay-rules, \.rules-mode, \.rules-mode-title, \.rule-title, \.rule-body \{[^}]*font-family:\s*"Baloo 2", sans-serif/);
  assert.match(INDEX, /id="create-game-mode"/);
  assert.match(INDEX, /id="create-mode-explain"/);
});

test('legal pages, /rules, and coin result pages use Baloo 2', () => {
  assert.match(LEGAL, /@font-face\s*\{[^}]*font-family:\s*"Baloo 2"/);
  assert.match(LEGAL, /html, body, button, input, select, option, textarea, h1, h2, h3\s*\{[^}]*font-family:\s*"Baloo 2", sans-serif/);
  assert.match(LEGAL, /\.legal-page \.rules-mode[\s\S]*font-family:\s*"Baloo 2", sans-serif/);
  assert.match(PAGES, /baloo2-800-latin\.woff2/);
  assert.match(SUCCESS, UI);
  assert.match(CANCEL, UI);
  assert.doesNotMatch(LEGAL, /font-family:\s*-apple-system/);
  assert.doesNotMatch(SUCCESS, /system-ui/);
  assert.doesNotMatch(CANCEL, /system-ui/);
});

test('HTTP /rules serves Baloo 2 and the same rules-mode blocks', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const html = await new Promise((resolve, reject) => {
      http.get({ hostname: '127.0.0.1', port, path: '/rules' }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      }).on('error', reject);
    });
    const css = await new Promise((resolve, reject) => {
      http.get({ hostname: '127.0.0.1', port, path: '/legal.css' }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      }).on('error', reject);
    });
    assert.match(html, /baloo2-800-latin\.woff2/);
    assert.match(html, /href="\/legal\.css"/);
    assert.match(css, /"Baloo 2"/);
    assert.match(html, /Classic Mode/);
    assert.match(html, /One Killer Round/);
    assert.match(html, /Smoking Break Mode/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
