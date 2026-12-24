(function (root, factory) {
  'use strict';
  // Shared by the server (require) and the browser (window.ChinchonHandles).
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChinchonHandles = factory();
}(typeof self !== 'undefined' ? self : this, function () {
'use strict';

// Unique @handles (Dec 24, 2026). Stored lowercase, shown with a leading @.
// 3-20 characters: a-z, 0-9, underscore. Case-insensitive uniqueness is
// enforced by storing the normalized form.

const HANDLE_MIN = 3;
const HANDLE_MAX = 20;
const HANDLE_RE = /^[a-z0-9_]{3,20}$/;

const HANDLE_MSGS = Object.freeze({
  'handle-chars': { en: 'Use 3 to 20 letters, numbers or underscores.', es: 'Usa 3 a 20 letras, numeros o guiones bajos.' },
  'handle-short': { en: 'Use at least 3 letters, numbers or underscores.', es: 'Usa al menos 3 letras, numeros o guiones bajos.' },
  'handle-long': { en: 'Use at most 20 letters, numbers or underscores.', es: 'Usa como maximo 20 letras, numeros o guiones bajos.' },
  'handle-reserved': { en: 'That handle is reserved. Pick another.', es: 'Ese identificador esta reservado. Elige otro.' },
  'handle-taken': { en: 'That handle is already taken.', es: 'Ese identificador ya esta en uso.' },
  'handle-invalid': { en: 'That handle is not valid.', es: 'Ese identificador no es valido.' },
});

const RESERVED = new Set([
  'chinchon', 'guest', 'invitado', 'admin', 'administrator', 'system',
  'everyone', 'here', 'all', 'channel', 'bot', 'bots', 'mod', 'moderator',
  'support', 'help', 'null', 'undefined',
  'sunilde', 'grisel', 'flor', 'clavillazo', 'yoya', 'ernesto', 'barrabah',
  'tibursio', 'chon', 'matea', 'chinone', 'analorena',
]);

function stripAt(raw) {
  return String(raw == null ? '' : raw).trim().replace(/^@+/, '');
}

// Display form keeps the typed casing. Uniqueness and mentions use lowercase.
function displayUsername(raw) {
  const stripped = stripAt(raw);
  if (!/^[A-Za-z0-9_]{3,20}$/.test(stripped)) return '';
  return stripped;
}

function normalizeHandle(raw) {
  return stripAt(raw).toLowerCase();
}

function sanitizeHandle(raw) {
  let s = stripAt(raw).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  s = s.replace(/[^a-z0-9]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  if (s.length > HANDLE_MAX) s = s.slice(0, HANDLE_MAX).replace(/_+$/g, '');
  return s;
}

function isReservedHandle(handle) {
  const h = normalizeHandle(handle);
  if (!h) return false;
  if (RESERVED.has(h)) return true;
  if (h.endsWith('bot') && RESERVED.has(h.slice(0, -3))) return true;
  return false;
}

function checkHandle(raw) {
  const stripped = stripAt(raw);
  if (!stripped) return { error: 'handle-invalid' };
  if (/[^A-Za-z0-9_@]/.test(String(raw == null ? '' : raw).trim().replace(/^@+/, ''))) {
    return { error: 'handle-chars' };
  }
  const handle = stripped.toLowerCase();
  if (handle.length < HANDLE_MIN) return { error: 'handle-short' };
  if (handle.length > HANDLE_MAX) return { error: 'handle-long' };
  if (!HANDLE_RE.test(handle)) return { error: 'handle-chars' };
  if (isReservedHandle(handle)) return { error: 'handle-reserved' };
  return { ok: true, handle };
}

function suggestHandle(name) {
  let s = sanitizeHandle(name);
  if (s.length < HANDLE_MIN) s = (s + 'player').replace(/_+/g, '_').slice(0, HANDLE_MAX);
  if (s.length < HANDLE_MIN) s = 'player';
  if (isReservedHandle(s)) s = (s + '_1').slice(0, HANDLE_MAX);
  return s;
}

function uniqueHandle(base, taken) {
  const used = taken instanceof Set ? taken : new Set(taken || []);
  let stem = suggestHandle(base);
  if (!used.has(stem) && !isReservedHandle(stem) && HANDLE_RE.test(stem)) return stem;
  for (let n = 2; n < 10000; n++) {
    const suffix = String(n);
    const cand = (stem.slice(0, HANDLE_MAX - suffix.length) + suffix).replace(/_+$/g, '');
    if (cand.length >= HANDLE_MIN && HANDLE_RE.test(cand) && !used.has(cand) && !isReservedHandle(cand)) return cand;
  }
  return ('p' + Date.now().toString(36)).slice(0, HANDLE_MAX);
}

function guestHandle(name) {
  return suggestHandle(name);
}

function displayHandle(handle) {
  const h = normalizeHandle(handle);
  return h ? '@' + h : '';
}

// @handle tokens: start or a non-handle character, then @ plus 3-20 handle
// chars, then a non-handle character or end. Case-insensitive.
const MENTION_RE = /(^|[^a-z0-9_])@([a-z0-9_]{3,20})(?![a-z0-9_])/gi;

function mentionHandles(text) {
  const out = [];
  const s = String(text == null ? '' : text);
  MENTION_RE.lastIndex = 0;
  let m;
  while ((m = MENTION_RE.exec(s))) out.push(m[2].toLowerCase());
  return out;
}

function mentionsHandle(text, handle) {
  const want = normalizeHandle(handle);
  if (!want || !HANDLE_RE.test(want)) return false;
  return mentionHandles(text).includes(want);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// XSS-safe HTML: every text slice is escaped; mention pills wrap the escaped
// @handle. Never interpolates raw user text.
function mentionHtml(text) {
  const s = String(text == null ? '' : text);
  let out = '';
  let last = 0;
  MENTION_RE.lastIndex = 0;
  let m;
  while ((m = MENTION_RE.exec(s))) {
    const at = m.index + m[1].length;
    out += escapeHtml(s.slice(last, at));
    const token = '@' + m[2];
    out += '<span class="chat-mention">' + escapeHtml(token) + '</span>';
    last = at + token.length;
  }
  out += escapeHtml(s.slice(last));
  return out;
}

function mentionQueryAt(value, caret) {
  const s = String(value == null ? '' : value);
  const i = Math.max(0, Math.min(s.length, caret == null ? s.length : caret));
  const before = s.slice(0, i);
  const m = /(^|[^a-z0-9_])@([a-z0-9_]*)$/i.exec(before);
  if (!m) return null;
  return { start: before.length - m[2].length - 1, query: m[2].toLowerCase() };
}

function filterMentionChoices(choices, query) {
  const q = String(query || '').toLowerCase();
  const seen = new Set();
  const out = [];
  for (const c of choices || []) {
    const handle = normalizeHandle(c && (c.handle || c));
    if (!handle || !HANDLE_RE.test(handle) || seen.has(handle)) continue;
    if (q && !handle.startsWith(q) && !String((c && c.name) || '').toLowerCase().includes(q)) continue;
    seen.add(handle);
    out.push({ handle, name: (c && c.name) || handle, guest: !!(c && c.guest) });
    if (out.length >= 8) break;
  }
  return out;
}

return {
  HANDLE_MIN, HANDLE_MAX, HANDLE_RE, HANDLE_MSGS, RESERVED,
  stripAt, displayUsername, normalizeHandle, sanitizeHandle, isReservedHandle, checkHandle,
  suggestHandle, uniqueHandle, guestHandle, displayHandle,
  mentionHandles, mentionsHandle, mentionHtml, mentionQueryAt, filterMentionChoices,
  escapeHtml,
};
}));
