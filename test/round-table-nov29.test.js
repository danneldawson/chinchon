'use strict';
// Nov 29, 2026 (Dannel): the felt is a circle, not an oval. The #table box
// keeps the layout-lock sizing (viewport-fit.test.js); the round felt is
// drawn inside it at 100cqmin and the seats sit on it in cqmin units.
// Fit for 2-6 players at 390x844 and 844x390 was checked headless
// (/workspace/lobby-shots/after-table-*).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, '..', 'public');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
// Only the Round table section itself: later, unrelated blocks (e.g. the Dec 13
// iPad landscape grid) legitimately touch #game and must not trip these checks.
const roundStart = CSS.indexOf('/* ---- Round table (Nov 29, 2026');
const round = CSS.slice(roundStart, CSS.indexOf('/* Accounts (Nov 29, 2026)', roundStart));

test('the felt is a circle as wide as the table box is short', () => {
  assert.ok(round.length > 0 && CSS.indexOf('/* ---- Round table') > CSS.indexOf('Fit to the viewport (Oct 5, 2026)'), 'comes after the fit section');
  const felt = round.slice(round.indexOf('#game > #table::before {'));
  assert.match(felt, /width:\s*100cqmin;\s*height:\s*100cqmin/);
  assert.match(felt, /border-radius:\s*50%/);
  assert.match(felt, /#2f6aa8/, 'still the blue felt');
  assert.match(round, /#game > #table \{\s*background: none; box-shadow: none; border-radius: 0;/);
});

test('seats are placed on the circle (cqmin), not on the box (%)', () => {
  const fn = APP.slice(APP.indexOf('function renderTableSeats('), APP.indexOf('function renderTableSeats(') + 2500);
  assert.match(fn, /el\.style\.left = `calc\(50% \+ \$\{\(rx \* Math\.cos\(rad\)\)\.toFixed\(2\)\}cqmin\)`/);
  assert.match(fn, /el\.style\.top = `calc\(50% \+ \$\{\(ry \* Math\.sin\(rad\)\)\.toFixed\(2\)\}cqmin\)`/);
});

test('the layout lock is untouched: #game keeps 100dvh and the table still flexes', () => {
  assert.doesNotMatch(round, /#game \{/, 'no change to #game itself');
  assert.doesNotMatch(round, /#action-slot/);
  assert.doesNotMatch(round, /flex:\s*[^;]*;/, 'the table flex basis stays as the fit section sets it');
});
