'use strict';

// Dec 27, 2026 (Dannel): Spanish Oros Gold, Option 2. Primary #F4BE37, body
// #F7DC8C, muted #C9951E, borders #D4A12A. Red Table, gold-button dark text,
// and card/felt contrast stay as they are.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const LEGAL = fs.readFileSync(path.join(__dirname, '..', 'public', 'legal.css'), 'utf8');

test('Spanish Oros Gold tokens are exact on the app and legal stylesheets', () => {
  for (const src of [CSS, LEGAL]) {
    assert.match(src, /--oros-gold:\s*#F4BE37/);
    assert.match(src, /--oros-body:\s*#F7DC8C/);
    assert.match(src, /--oros-muted:\s*#C9951E/);
    assert.match(src, /--oros-border:\s*#D4A12A/);
    assert.match(src, /--accent:\s*#F4BE37/);
    assert.match(src, /--ink:\s*#F7DC8C/);
    assert.match(src, /--dim:\s*#C9951E/);
    assert.match(src, /--border:\s*#D4A12A/);
  }
  assert.doesNotMatch(CSS, /--ink:\s*#e8e8ea/);
  assert.doesNotMatch(CSS, /--dim:\s*#8a8f98/);
});

test('Play solo, Rules, shop, lobby chat and board use the Oros Gold roles', () => {
  assert.match(CSS, /h2, h3 \{ color: var\(--accent\); \}/);
  assert.match(CSS, /label \{[^}]*color: var\(--accent\)/);
  assert.match(CSS, /\.rule-block \.rule-body \{[^}]*color:\s*var\(--ink\)/);
  assert.match(CSS, /\.game-mode-explain \{[^}]*color:\s*var\(--ink\)/);
  assert.match(CSS, /\.gameplay-screen \{[^}]*color:\s*var\(--ink\)/);
  assert.match(CSS, /\.shop-sheet \.shop-desc[\s\S]*color:\s*var\(--ink\)/);
  assert.match(CSS, /input::placeholder[\s\S]*color:\s*var\(--oros-muted\)/);
  assert.match(CSS, /#lobby-soon \{[^}]*border:\s*1px solid var\(--oros-border\)/);
  assert.match(CSS, /#lobby-main #lobby-chat \{[^}]*border:\s*1px solid var\(--oros-border\)/);
  assert.match(CSS, /input:focus,[\s\S]*border-color:\s*#F4BE37/);
  assert.match(CSS, /\.room-deck-select:focus,[\s\S]*outline:\s*2px solid #F4BE37/);
});

test('exceptions stay readable: Red Table red, dark text on gold, felt cream', () => {
  assert.match(CSS, /#lobby-table #btn-shuffled-play \{[^}]*color:\s*#ff8a78/);
  assert.match(CSS, /button\.primary \{ background: var\(--accent\); color: #111317/);
  assert.match(CSS, /\.seat \{[^}]*color:\s*#f3efe2/);
  assert.match(CSS, /#table \.pile-label \{ color: #f3efe2; \}/);
  assert.match(CSS, /\.card\.oros\s*\{\s*color:\s*var\(--oros\)/);
});
