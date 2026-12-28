'use strict';

// Dec 28, 2026 (Dannel): Match over on an iPhone must show the whole board
// (standings, leftover rows, XP, eliminated, Play again / Leave) without an
// inner scrollbar. The phone table is capped near its width, so the overlay
// grows into the spare height under the table. Scroll stays a last resort.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

function phoneGameOverBlock() {
  const marker = 'Dec 28, 2026 (Dannel): "make this board say everything without having to';
  const i = CSS.indexOf(marker);
  assert.ok(i >= 0, 'Dec 28 Match over fit comment missing');
  const start = CSS.indexOf('@media (max-width: 640px)', i);
  assert.ok(start >= 0, 'phone Match over media block missing');
  let depth = 0;
  for (let j = CSS.indexOf('{', start); j < CSS.length; j++) {
    if (CSS[j] === '{') depth++;
    else if (CSS[j] === '}' && --depth === 0) return CSS.slice(start, j + 1);
  }
  throw new Error('unterminated phone Match over block');
}

test('Match over markup still has title, standings, leftover reveal, XP, eliminated, and actions', () => {
  for (const id of ['go-title', 'go-board', 'go-reveal', 'go-xp', 'go-eliminated', 'btn-rematch', 'btn-tolobby']) {
    assert.ok(HTML.includes(`id="${id}"`), id);
  }
});

test('phone Match over overlay uses the spare height under the capped table', () => {
  const block = phoneGameOverBlock();
  assert.match(block, /#game:has\(#table > #gameover:not\(\.hidden\)\) > #south \{[^}]*visibility:\s*hidden;/);
  assert.match(block, /min-height:\s*calc\(100% \+ min\(240px, 30dvh\)\)/);
  assert.match(block, /max-height:\s*calc\(100dvh - 128px\)/);
  assert.match(block, /#table > #gameover \.go-card \{[^}]*overflow-y:\s*auto;/);
  assert.match(block, /#table > #gameover \.re-cards \.card \{[^}]*width:\s*26px;/);
});

test('phone Round over sheet may rise over the felt instead of clipping leftover rows', () => {
  const block = phoneGameOverBlock();
  assert.match(block, /#south:has\(> #round-end:not\(\.hidden\)\) > #round-end \{[^}]*max-height:\s*min\(70dvh, calc\(100dvh - 148px\)\)/);
});

test('Spanish Oros Gold tokens stay on the Match over gold roles', () => {
  assert.match(CSS, /--oros-gold:\s*#F4BE37/);
  assert.match(CSS, /--accent:\s*#F4BE37/);
  assert.match(CSS, /\.go-card h2 \{[^}]*color:\s*var\(--accent\)/);
  assert.match(CSS, /\.go-xp \{[^}]*color:\s*var\(--accent\)/);
});
