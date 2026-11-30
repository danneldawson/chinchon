'use strict';

// One validator for every name a person picks: a guest's name (lobby, create,
// join, rematch) and an account name claim. Bots are exempt: their ".Bot"
// names are set by the server only and never pass through here.
// Rules (Dannel, Nov 29, 2026):
//   - plain letters A-Z / a-z and digits 0-9 only: no accents, no dots, no
//     spaces, no other characters;
//   - 3 to 14 characters;
//   - never a bot's name, with or without "Bot", any case or accents
//     ("grisel", "Grisel Bot", "Grisel.Bot", "Grisél");
//   - not "Chinchon".
const { isBotName } = require('./family-bots');

const NAME_MIN = 3;
const NAME_MAX = 14;

const NAME_MSGS = Object.freeze({
  'name-chars': { en: 'Use only letters and numbers (no spaces, accents or symbols).', es: 'Usa solo letras y numeros (sin espacios, acentos ni simbolos).' },
  'name-short': { en: 'Use at least 3 letters or numbers.', es: 'Usa al menos 3 letras o numeros.' },
  'name-long': { en: 'Use at most 14 letters or numbers.', es: 'Usa como maximo 14 letras o numeros.' },
  'name-bot': { en: 'That name belongs to a bot. Pick another.', es: 'Ese nombre es de un bot. Elige otro.' },
  'name-reserved': { en: 'That name is reserved. Pick another.', es: 'Ese nombre esta reservado. Elige otro.' },
});

// Returns { name } or { error } (one of the NAME_MSGS keys). Leading and
// trailing spaces are trimmed; anything else that is not A-Z a-z 0-9 fails.
// opts.length === false skips the 3-14 length check (room create/join only
// ever had the character rules; the lobby is where the length gate lives).
function checkPlayerName(raw, opts = {}) {
  const name = String(raw == null ? '' : raw).trim();
  // A bot's name first, so "Grisel Bot" or "Grisél" says "belongs to a bot".
  if (isBotName(name)) return { error: 'name-bot' };
  if (!/^[A-Za-z0-9]*$/.test(name)) return { error: 'name-chars' };
  if (opts.length !== false && name.length < NAME_MIN) return { error: 'name-short' };
  if (opts.length !== false && name.length > NAME_MAX) return { error: 'name-long' };
  if (name.toLowerCase() === 'chinchon') return { error: 'name-reserved' };
  return { name };
}

// The live filter the name fields use: drop accents (José -> Jose), then
// anything that is not a plain letter or digit, then cut to 14.
function filterNameInput(raw) {
  return String(raw || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]/g, '').slice(0, NAME_MAX);
}

module.exports = { checkPlayerName, filterNameInput, NAME_MSGS, NAME_MIN, NAME_MAX };
