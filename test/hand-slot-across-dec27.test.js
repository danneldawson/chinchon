'use strict';

// Dec 27, 2026 (Dannel): "Have the 7 cards aligned and have the extra card to
// sit on top of the 7 like we have it for phones lay out" / "Make it like that across".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

test('drawn-card slot sits on top of the 7-card row across all viewports (not phone-only)', () => {
  const idx = css.indexOf('/* Drawn-card slot across all layouts');
  assert.ok(idx !== -1, 'global drawn-card slot section present');
  const block = css.slice(idx, idx + 1200);
  assert.match(block, /#hand \{ position: relative; overflow: visible; \}/);
  assert.match(block, /#hand > :has\(\+ \.hand-sep\) \{ margin-right: auto; \}/, 'keeps the 7 cards centred when the 8th card lifts out of the row');
  assert.match(block, /#hand:has\(> \.drawn-locked\) \.hand-sep \{ display: none; \}/);
  assert.match(block, /#hand > \.card\.drawn-locked \{[\s\S]*?position: absolute; right: 8px; bottom: calc\(100% \+ 6px\);/);
  // Ensure the rule is outside any phone-only @media wrapper
  const before = block.slice(0, block.indexOf('#hand > .card.drawn-locked'));
  assert.doesNotMatch(before, /@media \(max-width: 640px\)/);
});
