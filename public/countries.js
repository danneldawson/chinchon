(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChinchonCountries = factory();
}(typeof self !== 'undefined' ? self : this, function () {
'use strict';

// Optional player country (Dec 24, 2026). Stored as ISO 3166-1 alpha-2.
// Popular tables first, then the rest A–Z by English name.

const POPULAR = ['ES', 'VE', 'US', 'MX', 'AR', 'CO', 'PE', 'CL', 'UY', 'GB', 'FR', 'IT', 'DE', 'PT', 'BR', 'CA'];

const NAMES = {
  AD: { en: 'Andorra', es: 'Andorra' },
  AE: { en: 'United Arab Emirates', es: 'Emiratos Arabes Unidos' },
  AR: { en: 'Argentina', es: 'Argentina' },
  AT: { en: 'Austria', es: 'Austria' },
  AU: { en: 'Australia', es: 'Australia' },
  BE: { en: 'Belgium', es: 'Belgica' },
  BO: { en: 'Bolivia', es: 'Bolivia' },
  BR: { en: 'Brazil', es: 'Brasil' },
  CA: { en: 'Canada', es: 'Canada' },
  CH: { en: 'Switzerland', es: 'Suiza' },
  CL: { en: 'Chile', es: 'Chile' },
  CN: { en: 'China', es: 'China' },
  CO: { en: 'Colombia', es: 'Colombia' },
  CR: { en: 'Costa Rica', es: 'Costa Rica' },
  CU: { en: 'Cuba', es: 'Cuba' },
  CZ: { en: 'Czechia', es: 'Chequia' },
  DE: { en: 'Germany', es: 'Alemania' },
  DK: { en: 'Denmark', es: 'Dinamarca' },
  DO: { en: 'Dominican Republic', es: 'Republica Dominicana' },
  EC: { en: 'Ecuador', es: 'Ecuador' },
  EE: { en: 'Estonia', es: 'Estonia' },
  EG: { en: 'Egypt', es: 'Egipto' },
  ES: { en: 'Spain', es: 'Espana' },
  FI: { en: 'Finland', es: 'Finlandia' },
  FR: { en: 'France', es: 'Francia' },
  GB: { en: 'United Kingdom', es: 'Reino Unido' },
  GR: { en: 'Greece', es: 'Grecia' },
  GT: { en: 'Guatemala', es: 'Guatemala' },
  HN: { en: 'Honduras', es: 'Honduras' },
  HR: { en: 'Croatia', es: 'Croacia' },
  HU: { en: 'Hungary', es: 'Hungria' },
  ID: { en: 'Indonesia', es: 'Indonesia' },
  IE: { en: 'Ireland', es: 'Irlanda' },
  IL: { en: 'Israel', es: 'Israel' },
  IN: { en: 'India', es: 'India' },
  IS: { en: 'Iceland', es: 'Islandia' },
  IT: { en: 'Italy', es: 'Italia' },
  JP: { en: 'Japan', es: 'Japon' },
  KR: { en: 'South Korea', es: 'Corea del Sur' },
  MA: { en: 'Morocco', es: 'Marruecos' },
  MX: { en: 'Mexico', es: 'Mexico' },
  MY: { en: 'Malaysia', es: 'Malasia' },
  NI: { en: 'Nicaragua', es: 'Nicaragua' },
  NL: { en: 'Netherlands', es: 'Paises Bajos' },
  NO: { en: 'Norway', es: 'Noruega' },
  NZ: { en: 'New Zealand', es: 'Nueva Zelanda' },
  PA: { en: 'Panama', es: 'Panama' },
  PE: { en: 'Peru', es: 'Peru' },
  PH: { en: 'Philippines', es: 'Filipinas' },
  PL: { en: 'Poland', es: 'Polonia' },
  PR: { en: 'Puerto Rico', es: 'Puerto Rico' },
  PT: { en: 'Portugal', es: 'Portugal' },
  PY: { en: 'Paraguay', es: 'Paraguay' },
  RO: { en: 'Romania', es: 'Rumania' },
  RS: { en: 'Serbia', es: 'Serbia' },
  RU: { en: 'Russia', es: 'Rusia' },
  SA: { en: 'Saudi Arabia', es: 'Arabia Saudita' },
  SE: { en: 'Sweden', es: 'Suecia' },
  SG: { en: 'Singapore', es: 'Singapur' },
  SV: { en: 'El Salvador', es: 'El Salvador' },
  TH: { en: 'Thailand', es: 'Tailandia' },
  TR: { en: 'Turkey', es: 'Turquia' },
  TW: { en: 'Taiwan', es: 'Taiwan' },
  UA: { en: 'Ukraine', es: 'Ucrania' },
  US: { en: 'United States', es: 'Estados Unidos' },
  UY: { en: 'Uruguay', es: 'Uruguay' },
  VE: { en: 'Venezuela', es: 'Venezuela' },
  VN: { en: 'Vietnam', es: 'Vietnam' },
  ZA: { en: 'South Africa', es: 'Sudafrica' },
};

const CODES = Object.keys(NAMES);

function normalizeCountry(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().toUpperCase();
  if (!s || s === 'NONE' || s === 'NINGUNO') return null;
  return s;
}

function isCountry(raw) {
  const c = normalizeCountry(raw);
  return !!(c && NAMES[c]);
}

function checkCountry(raw) {
  if (raw == null || String(raw).trim() === '' || /^(none|ninguno)$/i.test(String(raw).trim())) {
    return { ok: true, country: null };
  }
  const c = normalizeCountry(raw);
  if (!c || !/^[A-Z]{2}$/.test(c) || !NAMES[c]) return { error: 'country-invalid' };
  return { ok: true, country: c };
}

function countryName(code, lang) {
  const c = normalizeCountry(code);
  if (!c || !NAMES[c]) return '';
  return lang === 'es' ? NAMES[c].es : NAMES[c].en;
}

function flagEmoji(code) {
  const c = normalizeCountry(code);
  if (!c || !NAMES[c]) return '';
  return String.fromCodePoint(...[...c].map((ch) => 0x1F1E6 + ch.charCodeAt(0) - 65));
}

function countryList(lang) {
  const popular = POPULAR.filter((c) => NAMES[c]).map((code) => ({ code, name: countryName(code, lang), popular: true }));
  const rest = CODES.filter((c) => !POPULAR.includes(c))
    .map((code) => ({ code, name: countryName(code, lang), popular: false }))
    .sort((a, b) => a.name.localeCompare(b.name, lang === 'es' ? 'es' : 'en'));
  return popular.concat(rest);
}

return {
  POPULAR, NAMES, CODES,
  normalizeCountry, isCountry, checkCountry, countryName, flagEmoji, countryList,
};
}));
