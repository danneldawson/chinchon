'use strict';

// Dec 25, 2026: Lobby mobile cleanup. Unclipped header + mode grid, circular
// Red Table info button, yellow/gold outlines on Coming Soon and General chat.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

test('Lobby Coming Soon and General chat use the yellow/gold outline', () => {
  assert.match(CSS, /#lobby-soon \{[^}]*border:\s*1px solid var\(--oros-border\)/);
  assert.match(CSS, /#lobby-main #lobby-chat \{[^}]*border:\s*1px solid var\(--oros-border\)/);
  assert.match(HTML, /id="lobby-soon"/);
  assert.match(HTML, /id="lobby-chat"/);
});

test('Red Table info button stays a 40px circle that cannot shrink', () => {
  assert.match(CSS, /#lobby-table #btn-shuffled-info \{[^}]*flex-shrink:\s*0/);
  assert.match(CSS, /#lobby-table #btn-shuffled-info \{[^}]*width:\s*40px/);
  assert.match(CSS, /#lobby-table #btn-shuffled-info \{[^}]*height:\s*40px/);
  assert.match(CSS, /#lobby-table #btn-shuffled-info \{[^}]*min-width:\s*40px/);
  assert.match(CSS, /#lobby-table #btn-shuffled-info \{[^}]*aspect-ratio:\s*1 \/ 1/);
  assert.match(CSS, /#lobby-table #btn-shuffled-info \{[^}]*border-radius:\s*50%/);
  assert.match(CSS, /#lobby-table #btn-shuffled-info \{[^}]*padding:\s*0/);
  assert.match(CSS, /#lobby-table #btn-shuffled-play \{[^}]*min-width:\s*0/);
  assert.match(HTML, /id="btn-shuffled-info"/);
});

test('Lobby main keeps the header, coin row, and 2x2 grid in view', () => {
  const i = CSS.indexOf('Dec 25, 2026: keep the Lobby header');
  assert.ok(i !== -1, 'Dec 25 lobby clip block missing');
  const block = CSS.slice(i);
  assert.match(block, /overflow-y:\s*auto/);
  assert.match(block, /align-content:\s*start/);
  assert.match(block, /grid-auto-rows:\s*max-content/);
  assert.match(block, /html:has\(#globby:not\(\.hidden\) > #lobby-main:not\(\.hidden\)\)/);
  assert.match(APP, /function showLobbyMain\(\)/);
  assert.match(APP, /main\.scrollTop = 0/);
});
