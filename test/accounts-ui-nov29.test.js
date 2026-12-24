'use strict';
// Nov 29, 2026: sign-in, name pick and confirm screens; XP line at game over.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const PUB = path.join(__dirname, '..', 'public');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');

const KEYS = ['signInForXp', 'guestsNoXp', 'signedInAs', 'levelWord', 'xpToNext', 'signOut', 'signInTitle', 'signInHelp',
  'sendCode', 'enterCodeTitle', 'codeSentTo', 'codeExpires', 'signInBtn', 'sendNewCode', 'pickNameTitle', 'pickNameHelp',
  'continueBtn', 'confirmNameTitle', 'nameForever', 'confirmName', 'changeIt', 'back', 'nameRegistered',
  'xpWin', 'xpChinchon', 'xpFinish', 'xpLevelUp', 'deckComingSoon'];

function table(langKey) {
  const start = APP.indexOf(`  ${langKey}: {`);
  const end = APP.indexOf('\n  },', start);
  return APP.slice(start, end);
}

test('every sign-in string exists in English and Spanish, and the Spanish has no accents', () => {
  const en = table('en');
  const es = table('es');
  for (const k of KEYS) {
    assert.match(en, new RegExp(`\\n    ${k}: '`), `en ${k}`);
    const m = es.match(new RegExp(`\\n    ${k}: '((?:[^'\\\\]|\\\\.)*)'`));
    assert.ok(m, `es ${k}`);
    assert.doesNotMatch(m[1], /[áéíóúüñÁÉÍÓÚÜÑ¿¡]/, `es ${k} has no accents: ${m[1]}`);
  }
});

test('the name hint says no spaces, in English and Spanish', () => {
  assert.ok(APP.includes("3 to 14 letters, numbers and single spaces."));
  assert.ok(APP.includes("3 a 14 letras, numeros y espacios sencillos."));
  assert.ok(HTML.includes('3 to 14 letters, numbers and single spaces.'));
});

test('the four steps are on the page: email, code, name, confirm with a can-never-change warning', () => {
  for (const id of ['auth-email', 'auth-code', 'auth-name', 'auth-confirm', 'auth-email-input', 'auth-code-input', 'auth-name-input', 'btn-auth-confirm', 'btn-auth-rename', 'account-bar', 'go-xp']) {
    assert.ok(HTML.includes(`id="${id}"`), id);
  }
  assert.match(HTML, /id="auth-code-input"[^>]*autocomplete="one-time-code"/);
  assert.match(HTML, /data-i18n="nameForever"/);
  assert.doesNotMatch(HTML, /type="password"/);
  // The name is only claimed from the confirm step, with confirm: true.
  assert.match(APP, /postJson\('\/api\/auth\/name', \{ name: authState\.name, confirm: true, promo: promo \|\| undefined, dateOfBirth: authState\.dateOfBirth, handle: authState\.handle \|\| undefined, country: authState\.country \|\| undefined \}\)/);
  assert.strictEqual((APP.match(/'\/api\/auth\/name'/g) || []).length, 1);
});
