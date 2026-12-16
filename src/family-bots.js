'use strict';

// The family bots (moved here from server.js on Nov 29, 2026 so the name
// check and the roster can never drift apart). Solo games with The
// Unpredictable Family draw random opponents from this roster. Each keeps
// its own name, look, and a one-line personality. The play style for a
// match is rolled per game (see rollStyle); language mirrors the last chat
// message (handled client-side).
//
// Spanish blurbs have no accents (ñ is fine). One line each.
const FAMILY_BOTS = [
  { name: 'Sunilde.Bot', role: 'aunt', persona: 'hyped-aggressive', skill: 'aggressive', color: '#E0A93B', emoji: '🍺', quirk: 'trashtalks when ahead', blurb: { en: 'Loud aunt who plays hard and talks bigger.', es: 'Tia ruidosa que juega fuerte y habla mas.' } },
  { name: 'Grisel.Bot', role: 'grandma', persona: 'serious-knowledgeable', skill: 'cautious', color: '#7E8AA2', emoji: '👓', quirk: 'narrates her discards like a teacher', blurb: { en: 'Serious grandma who explains every throw.', es: 'Abuela seria que explica cada descarte.' } },
  { name: 'Flor.Bot', role: 'neighbour', persona: 'hyped', skill: 'balanced', color: '#E23B3B', emoji: '🎀', quirk: 'cheers for everyone’s good draws', blurb: { en: 'Cheery neighbour who cheers every good draw.', es: 'Vecina alegre que anima cada buen robo.' } },
  { name: 'Clavillazo.Bot', role: 'neighbour', persona: 'hyped-underdog', skill: 'cautious', color: '#3B6FE2', emoji: '👖', quirk: 'celebrates surviving each round even when losing', blurb: { en: 'Underdog who celebrates just staying in.', es: 'Vecino que celebra seguir en la partida.' } },
  { name: 'Yoya.Bot', role: 'aunt', persona: 'happy-laughing', skill: 'cautious', color: '#FF7E6B', emoji: '👗', quirk: 'laughs in chat after every discard', blurb: { en: 'Laughing aunt who finds every hand funny.', es: 'Tia que se rie con cada mano.' } },
  { name: 'Ernesto.Bot', role: 'uncle', persona: 'calm-dry', skill: 'balanced', color: '#1F7A4D', emoji: '🎩', quirk: 'only speaks when someone closes', blurb: { en: 'Calm uncle who speaks only when someone closes.', es: 'Tio calmo que habla solo al cerrar.' } },
  { name: 'Barrabah.Bot', role: 'uncle', persona: 'hyped-aggressive', skill: 'aggressive', color: '#E2542B', emoji: '🔥', quirk: 'trash-talks the most of the family', blurb: { en: 'The loudest uncle at the table.', es: 'El tio mas ruidoso de la mesa.' } },
  { name: 'Tibursio.Bot', role: 'cousin', persona: 'playful-competitive', skill: 'aggressive', color: '#7C4DFF', emoji: '🎮', quirk: 'spams quick chat after every win', blurb: { en: 'Playful cousin who lives for the win.', es: 'Primo jugueton que vive por ganar.' } },
  { name: 'Chon.Bot', role: 'kid', persona: 'excited-naive', skill: 'cautious', color: '#F2C94C', emoji: '🧸', quirk: 'asks “is this a good card?” in chat', blurb: { en: 'Excited kid who is still learning the cards.', es: 'Niño emocionado que aun aprende las cartas.' } },
  { name: 'Matea.Bot', role: 'big-sister', persona: 'encouraging-steady', skill: 'balanced', color: '#2BB3A3', emoji: '🌟', quirk: 'hypes the human player specifically', blurb: { en: 'Steady big sister who cheers you on.', es: 'Hermana mayor que te anima a seguir.' } },
  // Dec 16, 2026 (Dannel, bots step 2): AnaLorena.Bot joins the family. She
  // plays like a lost kid (erratic, still only legal moves). Plain "Lorena"
  // is not this name, so the real tester keeps it.
  { name: 'AnaLorena.Bot', role: 'kid', persona: 'lost-kid', skill: 'erratic', erratic: true, color: '#E58AB0', emoji: '🐣', quirk: 'plays like a lost kid', blurb: { en: 'A lost kid: surprise throws, still inside the rules.', es: 'Una niña perdida: tira raro, pero dentro de las reglas.' } },
];
// Nov 29, 2026 (Dannel): "no one can choose those names. Only the bots can be
// named like that." A person's name is a bot's name when, ignoring case,
// accents, spaces and punctuation, and an optional trailing "bot", it equals
// a bot's first name: "grisel", "Grisel Bot", "Grisel.Bot", "GriselBot",
// "Grisél" are all Grisel.
// Dec 16, 2026 (Dannel): ChinOne.Bot is the one free solo bot for everyone. It
// stays a beginner for good (no levels, no record). The Unpredictable Family
// (the 'more-bots' unlock) brings the family roster instead. AnaLorena.Bot is
// on that roster, so she is reserved with the rest; "Lorena" is not.
const CHIN_ONE = Object.freeze({ name: 'ChinOne.Bot', role: 'beginner', persona: 'friendly-beginner', skill: 'cautious', color: '#B8B8B8', emoji: '🃏', quirk: 'always a beginner', beginner: true });
const RESERVED_BOT_NAMES = ['ChinOne.Bot'];
const BOT_BASE_NAMES = Object.freeze(FAMILY_BOTS.map((b) => b.name).concat(RESERVED_BOT_NAMES).map((n) => n.replace(/\.Bot$/i, '')));

// Per-game mood, built on the three skills in src/bot.js. About 28% of games
// are a risky mood (occasional loose plays on top of the skill). ChinOne
// never rolls: always cautious, never risky. AnaLorena never rolls either:
// she stays erratic so she keeps playing like a lost kid.
const MOODS = Object.freeze(['aggressive', 'cautious', 'balanced']);
const RISKY_GAME_CHANCE = 0.28;

function rollStyle(bot, rng = Math.random) {
  if (!bot || bot.beginner) return { skill: 'cautious', risky: false };
  if (bot.erratic) return { skill: 'erratic', risky: true };
  const skill = MOODS[Math.floor(rng() * MOODS.length)] || 'balanced';
  return { skill, risky: rng() < RISKY_GAME_CHANCE };
}

function isFamilyBot(name) {
  return FAMILY_BOTS.some((b) => b.name === name);
}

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


module.exports = {
  FAMILY_BOTS, CHIN_ONE, BOT_BASE_NAMES, RESERVED_BOT_NAMES,
  MOODS, RISKY_GAME_CHANCE, rollStyle, isFamilyBot, isBotName, foldName,
};
