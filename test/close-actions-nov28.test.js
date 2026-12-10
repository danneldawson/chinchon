'use strict';

// Nov 28, 2026 (Dannel): Discard and Close sit in a bar above the hand (big,
// labelled, well separated, 44px tap targets), not floating on the card.
// Close is the first action: it sets the card aside, then the player builds
// melds, with Cancel to go back. The server is only called on Confirm.
// The discard top stays in full colour even when the pile is not tappable.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const pub = path.join(__dirname, '..', 'public');
const APP = fs.readFileSync(path.join(pub, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(pub, 'style.css'), 'utf8');
const HTML = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');

test('Discard and Close live in a bar above the hand, not on the card', () => {
  assert.match(HTML, /id="close-actions"/);
  assert.match(HTML, /id="closing-aside"/);
  assert.ok(HTML.indexOf('id="close-actions"') < HTML.indexOf('id="hand"'), 'the bar is above the hand');
  assert.match(CSS, /#close-actions \.close-plain,\s*#close-actions \.close-btn/);
  assert.match(CSS, /min-height: 44px/);
  assert.match(CSS, /#close-actions \.close-btn \{\s*background: var\(--bastos\)/);
  assert.ok(!/#hand \.close-act \{[^}]*position:\s*absolute/.test(CSS), 'no longer floated over the card');
  const ctrl = APP.slice(APP.indexOf('function closeThrowControl('), APP.indexOf('function startPendingClose('));
  assert.match(ctrl, /plain\.textContent = t\('discardPlain'\)/);
  assert.match(ctrl, /go\.textContent = t\('close'\)/);
  assert.match(ctrl, /go\.disabled = !ok/);
  assert.match(ctrl, /if \(ok\) startPendingClose\(card\)/);
  assert.ok(!/doDiscard\(card, true\)/.test(ctrl), 'Close does not commit the throw itself');
});

test('Close sets the card aside, then Confirm sends the existing API; Cancel goes back', () => {
  assert.match(APP, /function startPendingClose\(/);
  assert.match(APP, /pendingDiscard: card\.id/);
  assert.match(APP, /function cancelPendingClose\(/);
  assert.match(APP, /state\.closeMode = null;/);
  const confirm = APP.slice(APP.indexOf('async function confirmArrange('), APP.indexOf('function closeDiscardFor('));
  assert.match(confirm, /cm\.pendingDiscard/);
  assert.match(confirm, /await doDiscard\(card, true\)/);
  assert.match(confirm, /\/api\/close-confirm/);
});

test('the discard top stays full colour when the pile is not tappable', () => {
  assert.match(CSS, /#discard\.disabled-pile \{ opacity: 1; \}/);
  assert.match(CSS, /\.pile\.disabled-pile \.discard-top \{ opacity: 1; filter: none; cursor: default; \}/);
  assert.ok(!/\.pile\.disabled-pile \.discard-top \{[^}]*grayscale/.test(CSS));
  assert.ok(!/\.pile\.disabled-pile \.discard-top \{[^}]*opacity: 0\.5/.test(CSS));
  assert.match(APP, /discardPile\.classList\.toggle\('disabled-pile', !canDraw\)/, 'click gating is unchanged');
});
