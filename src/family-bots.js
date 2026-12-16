'use strict';

// The family bots (moved here from server.js on Nov 29, 2026 so the name
// check and the roster can never drift apart). Solo games draw 2 random
// opponents from this roster. Each keeps its own name, look, and play-style;
// language mirrors the last chat message (handled client-side).
const FAMILY_BOTS = [
  { name: 'Sunilde.Bot', role: 'aunt', persona: 'hyped-aggressive', skill: 'aggressive', color: '#E0A93B', emoji: '🍺', quirk: 'trashtalks when ahead' },
  { name: 'Grisel.Bot', role: 'grandma', persona: 'serious-knowledgeable', skill: 'cautious', color: '#7E8AA2', emoji: '👓', quirk: 'narrates her discards like a teacher' },
  { name: 'Flor.Bot', role: 'neighbour', persona: 'hyped', skill: 'balanced', color: '#E23B3B', emoji: '🎀', quirk: 'cheers for everyone’s good draws' },
  { name: 'Clavillazo.Bot', role: 'neighbour', persona: 'hyped-underdog', skill: 'cautious', color: '#3B6FE2', emoji: '👖', quirk: 'celebrates surviving each round even when losing' },
  { name: 'Yoya.Bot', role: 'aunt', persona: 'happy-laughing', skill: 'cautious', color: '#FF7E6B', emoji: '👗', quirk: 'laughs in chat after every discard' },
  { name: 'Ernesto.Bot', role: 'uncle', persona: 'calm-dry', skill: 'balanced', color: '#1F7A4D', emoji: '🎩', quirk: 'only speaks when someone closes' },
  { name: 'Barrabah.Bot', role: 'uncle', persona: 'hyped-aggressive', skill: 'aggressive', color: '#E2542B', emoji: '🔥', quirk: 'trash-talks the most of the family' },
  { name: 'Tibursio.Bot', role: 'cousin', persona: 'playful-competitive', skill: 'aggressive', color: '#7C4DFF', emoji: '🎮', quirk: 'spams quick chat after every win' },
  { name: 'Chon.Bot', role: 'kid', persona: 'excited-naive', skill: 'cautious', color: '#F2C94C', emoji: '🧸', quirk: 'asks “is this a good card?” in chat' },
  { name: 'Matea.Bot', role: 'big-sister', persona: 'encouraging-steady', skill: 'balanced', color: '#2BB3A3', emoji: '🌟', quirk: 'hypes the human player specifically' },
];
// Nov 29, 2026 (Dannel): "no one can choose those names. Only the bots can be
// named like that." A person's name is a bot's name when, ignoring case,
// accents, spaces and punctuation, and an optional trailing "bot", it equals
// a bot's first name: "grisel", "Grisel Bot", "Grisel.Bot", "GriselBot",
// "Grisél" are all Grisel.
// Dec 16, 2026 (Dannel): ChinOne.Bot is the one free solo bot for everyone. It
// stays a beginner for good (no levels). The Unpredictable Family (the
// 'more-bots' unlock) brings the family roster instead.
const CHIN_ONE = Object.freeze({ name: 'ChinOne.Bot', role: 'beginner', persona: 'friendly-beginner', skill: 'cautious', color: '#B8B8B8', emoji: '🃏', quirk: 'always a beginner', beginner: true });
// AnaLorena.Bot (family, Dannel Dec 15) is reserved now and joins the roster
// with her own play-style; plain "Lorena" stays free for the real tester.
const RESERVED_BOT_NAMES = ['ChinOne.Bot', 'AnaLorena.Bot'];
const BOT_BASE_NAMES = Object.freeze(FAMILY_BOTS.map((b) => b.name).concat(RESERVED_BOT_NAMES).map((n) => n.replace(/\.Bot$/i, '')));

function foldName(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
const BOT_KEYS = new Set(BOT_BASE_NAMES.map(foldName));

function isBotName(name) {
  const key = foldName(name);
  if (!key) return false;
  if (BOT_KEYS.has(key)) return true;
  return key.endsWith('bot') && BOT_KEYS.has(key.slice(0, -3));
}


module.exports = { FAMILY_BOTS, CHIN_ONE, BOT_BASE_NAMES, isBotName, foldName };
