'use strict';
// Dec 13, 2026: what a suspended player's browser does (string checks, like the
// other UI tests: the page has no test DOM). The server sends the message in
// both languages; the client shows the viewer's language.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

test('sign-in shows the suspension message from the server (EN or ES)', () => {
  assert.match(APP, /function authErrorText\(res\) \{[\s\S]{0,300}res\.error === 'suspended'\) return serverMsg\(res\)/);
});

test('a suspended tab (game poll, waiting-room poll or lobby poll) goes back to the start screen with the message', () => {
  assert.strictEqual((APP.match(/res\.error === 'account-suspended'\) \{ suspendedOut\(res\)/g) || []).length, 2);
  assert.match(APP, /res\.removed === 'suspended'\) \{ suspendedOut\(res\)/);
  assert.match(APP, /function suspendedOut\(res\) \{[\s\S]*?backToLanding\(serverMsg\(res\)\);[\s\S]*?refreshAccount\(\);/);
});

test('the page font stays Baloo 2', () => {
  assert.match(CSS, /font-family: "Baloo 2"/);
});
