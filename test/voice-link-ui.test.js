'use strict';

// Nov 3, 2026 (Dannel): voice-call link UI. Nov 28, 2026: a compact control
// on the game table, any seated human can paste or change the link, and
// Spanish copy has no accents.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('client: generic labels in both languages; the in-game button opens a new tab and hides with no link', () => {
  const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(APP, /voiceLinkLabel: 'Voice chat link \(optional\)'/);
  assert.match(APP, /voiceLinkLabel: 'Enlace de llamada \(opcional\)'/);
  assert.match(APP, /joinVoiceCall: 'Join voice call'/);
  assert.match(APP, /joinVoiceCall: 'Unirse a la llamada'/);
  assert.match(APP, /joinCall: 'Join call'/);
  assert.match(APP, /joinCall: 'Unirse'/);
  assert.match(APP, /addCallLink: 'Add call link'/);
  assert.match(APP, /addCallLink: 'Agregar enlace'/);
  assert.match(APP, /voiceLinkNone: 'Aun no hay enlace de llamada\.'/ , 'Spanish has no accent on Aun');
  assert.ok(!/Aún no hay enlace de llamada/.test(APP));
  assert.match(HTML, /<a id="btn-voice-call" class="voice-call hidden" target="_blank" rel="noopener noreferrer"><\/a>/);
  assert.match(HTML, /id="voice-link-input" type="url"[^>]*maxlength="300"/);
  assert.match(HTML, /id="table-voice"/, 'a visible spot on the game table');
  assert.match(HTML, /id="btn-table-join-call"/);
  assert.match(HTML, /id="table-voice-input" type="url"[^>]*maxlength="300"/);
  assert.ok(!/whatsapp/i.test(HTML) && !/whatsapp/i.test(APP), 'not named after one app (the allow-list lives on the server)');
  const src = APP.slice(APP.indexOf('function paintJoinCall('), APP.indexOf('function renderVoiceCall('));
  assert.match(src, /classList\.toggle\('hidden', !has\)/);
  assert.match(APP, /function renderTableVoice\(/);
  assert.match(APP, /canEditVoiceLink/);
  assert.ok(!/voice-link-edit'\)\.classList\.toggle\('hidden', !res\.isHost\)/.test(APP), 'edit is not host-only');
});
