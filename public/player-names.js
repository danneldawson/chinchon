(function (root, factory) {
  'use strict';
  // Shared by the server (require) and the browser (window.ChinchonNames), so
  // the landing-page preview shows exactly what the server will store.
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../src/family-bots').isBotName);
  else root.ChinchonNames = factory(null);
}(typeof self !== 'undefined' ? self : this, function (nodeIsBotName) {
'use strict';

// Every NEW name a person types: a guest's name (lobby, create, join,
// rematch) and a new account name at sign-up. Bots are exempt. Registered
// names are locked to their email and never re-validated (Dec 13, 2026).
// Rules (Dannel, Nov 29, 2026; changed Dec 13, 2026, R59):
//   - letters A-Z / a-z, n-tilde, digits 0-9 and single spaces;
//   - accented vowels and u-umlaut become plain letters (Jose, Muller);
//   - trimmed, repeated spaces collapsed to one;
//   - anything else (symbols, punctuation, emoji, other scripts) is refused;
//   - 3 to 14 characters after cleaning;
//   - a leading "Guest" / "Invitado" word is removed (no faking the label);
//   - never a bot's name; not "Chinchon".
// Guests are shown to others as "Guest <name>" / "Invitado <name>" in the
// viewer's language. The prefix is never stored.

// Browser copy of src/family-bots.js isBotName (a test checks they agree).
const BROWSER_BOTS = ['Sunilde', 'Grisel', 'Flor', 'Kiki', 'Yoya', 'Ernesto', 'Barrabah', 'Nidia', 'Mary', 'Kika', 'Wanape', 'AnaLorena', 'MariaGoya'];
function foldName(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
const BOT_KEYS = new Set(BROWSER_BOTS.map(foldName));
function browserIsBotName(name) {
  const key = foldName(name);
  if (!key) return false;
  if (BOT_KEYS.has(key)) return true;
  return key.endsWith('bot') && BOT_KEYS.has(key.slice(0, -3));
}
const isBotName = nodeIsBotName || browserIsBotName;

const NAME_MIN = 3;
const NAME_MAX = 14;

const NAME_MSGS = Object.freeze({
  'name-chars': { en: 'Use only letters, numbers and spaces.', es: 'Usa solo letras, numeros y espacios.' },
  'name-short': { en: 'Use at least 3 letters or numbers.', es: 'Usa al menos 3 letras o numeros.' },
  'name-long': { en: 'Use at most 14 letters or numbers.', es: 'Usa como maximo 14 letras o numeros.' },
  'name-bot': { en: 'That name belongs to a bot. Pick another.', es: 'Ese nombre es de un bot. Elige otro.' },
  'name-reserved': { en: 'That name is reserved. Pick another.', es: 'Ese nombre esta reservado. Elige otro.' },
});

const GUEST_PREFIX = Object.freeze({ en: 'Guest ', es: 'Invitado ' });

const TILDE = '\u0303';
const COMBINING = /[\u0300-\u036f]/;

function foldAccents(raw) {
  const nfd = String(raw == null ? '' : raw).normalize('NFD');
  let out = '';
  for (let i = 0; i < nfd.length;) {
    const ch = nfd[i];
    let j = i + 1;
    let marks = '';
    while (j < nfd.length && COMBINING.test(nfd[j])) { marks += nfd[j]; j++; }
    if ((ch === 'n' || ch === 'N') && marks === TILDE) out += ch + marks;
    else if (/[aeiouyAEIOUY]/.test(ch)) out += ch;
    else out += ch + marks;
    i = j;
  }
  return out.normalize('NFC');
}

function cleanName(raw) {
  const s = foldAccents(raw).replace(/\s+/g, ' ').trim();
  return { name: s, bad: !/^[A-Za-z0-9\u00d1\u00f1 ]*$/.test(s) };
}

function stripGuestPrefix(name) {
  let s = String(name || '');
  for (;;) {
    const m = /^(guest|invitado)(?=$| )/i.exec(s);
    if (!m) return s;
    s = s.slice(m[0].length).trim();
  }
}

function checkPlayerName(raw, opts = {}) {
  const rawStr = String(raw == null ? '' : raw).trim();
  if (isBotName(rawStr) || isBotName(foldAccents(rawStr))) return { error: 'name-bot' };
  const c = cleanName(rawStr);
  if (c.bad) return { error: 'name-chars' };
  const name = stripGuestPrefix(c.name);
  if (isBotName(name)) return { error: 'name-bot' };
  if (name === '') return { error: 'name-short' };
  if (opts.length !== false && name.length < NAME_MIN) return { error: 'name-short' };
  if (opts.length !== false && name.length > NAME_MAX) return { error: 'name-long' };
  if (name.toLowerCase() === 'chinchon') return { error: 'name-reserved' };
  return { name };
}

function filterNameInput(raw) {
  return foldAccents(raw);
}

// How others see a player: guests get the prefix in the viewer's language.
function displayName(name, guest, lang) {
  const n = String(name == null ? '' : name);
  if (!guest) return n;
  return (lang === 'es' ? GUEST_PREFIX.es : GUEST_PREFIX.en) + n;
}

// The landing-page preview. kind: 'guest' (typed guest name), 'new-account'
// (typed name at sign-up, no prefix), 'account' (locked registered name,
// shown as stored). Returns { ok, name, display } or { ok: false, error }.
function previewName(raw, kind, lang) {
  if (kind === 'account') {
    const n = String(raw == null ? '' : raw);
    return { ok: true, name: n, display: n };
  }
  const c = checkPlayerName(raw);
  if (c.error) return { ok: false, error: c.error, message: NAME_MSGS[c.error] };
  return { ok: true, name: c.name, display: displayName(c.name, kind !== 'new-account', lang) };
}

return { checkPlayerName, filterNameInput, cleanName, stripGuestPrefix, foldAccents, displayName, previewName, isBotName, NAME_MSGS, NAME_MIN, NAME_MAX, GUEST_PREFIX };
}));
