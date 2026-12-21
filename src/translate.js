'use strict';

// Two-way EN ↔ ES notice translation with no npm packages (Dec 21, 2026).
// Language is guessed from Spanish marks and common words; a 4-second fetch
// tries Google Translate, then MyMemory. If both fail, the original text is
// kept on both sides so saving never blocks.

const TIMEOUT_MS = 4000;

const ES_MARKS = /[áéíóúüñ¿¡]/i;
const ES_WORDS = [
  'proximamente', 'nueva', 'nuevo', 'baraja', 'pronto', 'promocion', 'evento',
  'para', 'con', 'los', 'las', 'una', 'del', 'que', 'mas', 'este', 'esta',
  'jugar', 'mesa', 'cartas',
];
const EN_WORDS = [
  'coming', 'soon', 'new', 'deck', 'promo', 'update', 'weekend', 'the',
  'with', 'for', 'this', 'play', 'table', 'cards',
];

function fold(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function tokens(text) {
  return fold(text).split(/[^a-z0-9]+/).filter(Boolean);
}

function countHits(words, list) {
  const set = new Set(list);
  let n = 0;
  for (const w of words) if (set.has(w)) n++;
  return n;
}

function hintLang(hint) {
  return hint === 'es' ? 'es' : 'en';
}

function detectLanguage(text, hint) {
  const raw = String(text || '');
  const words = tokens(raw);
  const esHits = countHits(words, ES_WORDS) + (ES_MARKS.test(raw) ? 2 : 0);
  const enHits = countHits(words, EN_WORDS);
  if (esHits > enHits) return 'es';
  if (enHits > esHits) return 'en';
  return hintLang(hint);
}

function joinGoogle(payload) {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) return '';
  return payload[0].map((seg) => (Array.isArray(seg) && seg[0] != null ? String(seg[0]) : '')).join('').trim();
}

function myMemoryText(payload) {
  const status = payload && payload.responseStatus;
  if (status != null && Number(status) !== 200) return '';
  const text = payload && payload.responseData && payload.responseData.translatedText;
  return text ? String(text).trim() : '';
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function fetchJson(url, fetchImpl, timeoutMs) {
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    const res = await withTimeout(
      fetchImpl(url, ac ? { signal: ac.signal } : {}),
      timeoutMs,
    );
    if (!res || res.ok === false) throw new Error('bad-status');
    if (typeof res.json === 'function') return await res.json();
    return res;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function googleUrl(text, src, dst) {
  return `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${src}&tl=${dst}&dt=t&q=${encodeURIComponent(text)}`;
}

function myMemoryUrl(text, src, dst) {
  return `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${src}|${dst}`;
}

async function translateOnce(text, src, dst, fetchImpl, timeoutMs) {
  try {
    const google = await fetchJson(googleUrl(text, src, dst), fetchImpl, timeoutMs);
    const joined = joinGoogle(google);
    if (joined) return joined;
  } catch { /* try the fallback */ }
  try {
    const mem = await fetchJson(myMemoryUrl(text, src, dst), fetchImpl, timeoutMs);
    const translated = myMemoryText(mem);
    if (translated) return translated;
  } catch { /* offline */ }
  return '';
}

async function translateNotice(text, opts = {}) {
  const original = String(text == null ? '' : text).trim();
  const hint = hintLang(opts.hint || opts.lang);
  const sourceLang = opts.sourceLang === 'es' || opts.sourceLang === 'en'
    ? opts.sourceLang
    : detectLanguage(original, hint);
  const targetLang = sourceLang === 'es' ? 'en' : 'es';
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : TIMEOUT_MS;
  const out = { en: original, es: original, sourceLang, translated: false, targetLang };
  if (!original) return out;
  if (typeof fetchImpl !== 'function') return out;
  const translated = await translateOnce(original, sourceLang, targetLang, fetchImpl, timeoutMs);
  if (!translated) return out;
  if (sourceLang === 'es') {
    out.es = original;
    out.en = translated;
  } else {
    out.en = original;
    out.es = translated;
  }
  out.translated = translated !== original;
  if (!out.translated && translated) out.translated = true;
  return out;
}

module.exports = {
  detectLanguage, translateNotice, joinGoogle, myMemoryText,
  TIMEOUT_MS, ES_WORDS, EN_WORDS,
};
