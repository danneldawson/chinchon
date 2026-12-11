'use strict';
// Dec 4, 2026: Closing rules must not say leftover closes are blocked near or
// at 100. Out and match must still say 101 or more is out.
// Dec 10, 2026: Dannel added a colon after each Spanish heading in the
// How to play Doc, so the title lookup allows an optional trailing colon.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert');
const { test } = require('node:test');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

function ruleBody(block, title) {
  const re = new RegExp("\\{ title: '" + title + ":?', body: '((?:\\\\'|[^'])*)'");
  const m = block.match(re);
  assert.ok(m, `missing rules body for ${title}`);
  return m[1].replace(/\\'/g, "'");
}

test('Closing rules do not restrict closes by score; out is at 101 or more', () => {
  const en = APP.slice(APP.indexOf('const RULES_EN'), APP.indexOf('const RULES_ES'));
  const es = APP.slice(APP.indexOf('const RULES_ES'), APP.indexOf('function rulesForLang'));
  const closingEn = ruleBody(en, 'Closing');
  const closingEs = ruleBody(es, 'Cerrar');
  const outEn = ruleBody(en, 'Out and match');
  const outEs = ruleBody(es, 'Salida y partida');

  assert.doesNotMatch(closingEn, /near 100|at 100, only a close|would not take your total over 100/);
  assert.doesNotMatch(closingEs, /cerca de (cien|100)|en 100, solo|no puedes cerrar con sobrante/);
  assert.match(outEn, /101 or more/);
  assert.match(outEs, /101 puntos o m[aá]s/);
  assert.match(closingEn, /leftover card worth 5 or less/);
  assert.match(closingEs, /carta sobrante que valga 5 o menos/);
});
