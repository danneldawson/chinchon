'use strict';

const xpMod = require('./xp');

// The family bots (moved here from server.js on Nov 29, 2026 so the name
// check and the roster can never drift apart). Each keeps its own name, look,
// one-line personality (EN and accent-free ES), and base play-style.
const FAMILY_BOTS = [
  {
    name: 'Sunilde.Bot', role: 'aunt', persona: 'hyped-aggressive', skill: 'aggressive', color: '#E0A93B', emoji: '', quirk: 'trashtalks when ahead',
    bio: { en: 'Bold aunt who talks big the second she takes the lead.', es: 'Tia atrevida que presume en cuanto se pone delante.' },
  },
  {
    name: 'Grisel.Bot', role: 'grandma', persona: 'serious-knowledgeable', skill: 'cautious', color: '#7E8AA2', emoji: '', quirk: 'narrates her discards like a teacher',
    bio: { en: 'Sharp grandma who treats every discard like a lesson.', es: 'Abuela aguda que explica cada descarte como leccion.' },
  },
  {
    name: 'Flor.Bot', role: 'neighbour', persona: 'hyped', skill: 'balanced', color: '#E23B3B', emoji: '', quirk: 'cheers for everyone’s good draws',
    bio: { en: 'Lively neighbour who cheers for every good draw.', es: 'Vecina alegre que celebra cada buena carta.' },
  },
  {
    name: 'Kiki.Bot', role: 'neighbour', persona: 'hyped-underdog', skill: 'cautious', color: '#3B6FE2', emoji: '', quirk: 'celebrates surviving each round even when losing',
    bio: { en: 'Stubborn underdog who celebrates surviving every round.', es: 'Vecino terco que festeja seguir vivo cada ronda.' },
  },
  {
    name: 'Yoya.Bot', role: 'aunt', persona: 'happy-laughing', skill: 'cautious', color: '#FF7E6B', emoji: '', quirk: 'laughs in chat after every discard',
    bio: { en: 'Cheerful aunt who laughs through every throw.', es: 'Tia risueña que se rie con cada descarte.' },
  },
  {
    name: 'Ernesto.Bot', role: 'uncle', persona: 'calm-dry', skill: 'balanced', color: '#1F7A4D', emoji: '', quirk: 'only speaks when someone closes',
    bio: { en: 'Quiet uncle who waits calmly until someone closes.', es: 'Tio sereno que espera callado hasta que alguien cierra.' },
  },
  {
    name: 'Barrabah.Bot', role: 'uncle', persona: 'hyped-aggressive', skill: 'aggressive', color: '#E2542B', emoji: '', quirk: 'trash-talks the most of the family',
    bio: { en: 'Fiery uncle who plays fast and loves a bold close.', es: 'Tio intenso que juega rapido y busca cerrar pronto.' },
  },
  {
    name: 'Nidia.Bot', role: 'cousin', persona: 'playful-competitive', skill: 'aggressive', color: '#7C4DFF', emoji: '', quirk: 'spams quick chat after every win',
    bio: { en: 'Competitive cousin always chasing the next win.', es: 'Prima competitiva que siempre va a por la victoria.' },
  },
  {
    name: 'Mary.Bot', role: 'kid', persona: 'excited-naive', skill: 'cautious', color: '#F2C94C', emoji: '', quirk: 'asks “is this a good card?” in chat',
    bio: { en: 'Excited kid still wondering if each card is good.', es: 'Niño curioso que siempre duda si su carta es buena.' },
  },
  {
    name: 'Kika.Bot', role: 'big-sister', persona: 'encouraging-steady', skill: 'balanced', color: '#2BB3A3', emoji: '', quirk: 'hypes the human player specifically',
    bio: { en: 'Steady big sister who quietly backs you up.', es: 'Hermana mayor serena que siempre te anima.' },
  },
  {
    name: 'AnaLorena.Bot', role: 'kid', persona: 'lost-kid', skill: 'lost', color: '#E88AC4', emoji: '', quirk: 'plays like a lost kid', lostKid: true,
    bio: { en: 'Plays like a lost kid — completely unpredictable, mostly by accident.', es: 'Juega como niña perdida, impredecible casi sin querer.' },
  },
  {
    name: 'MariaGoya.Bot', role: 'aunt', persona: 'dramatic-witty', skill: 'balanced', color: '#C85A8E', emoji: '', quirk: 'comments on every close with flair',
    bio: { en: 'Witty aunt who plays with flair and keeps everyone guessing.', es: 'Tia ingeniosa que juega con chispa y despista a todos.' },
  },
];

// Dec 16, 2026 (Dannel): ChinOne.Bot is the one free solo bot for everyone. It
// stays a beginner for good (no levels, no record).
const CHIN_ONE = Object.freeze({
  name: 'Wanape.Bot', role: 'beginner', persona: 'friendly-beginner', skill: 'cautious', color: '#B8B8B8', emoji: '', quirk: 'always a beginner', beginner: true,
  bio: { en: 'Friendly beginner bot. Always plays at starter level.', es: 'Bot principiante amable. Siempre juega a nivel basico.' },
});

const RESERVED_BOT_NAMES = ['Wanape.Bot'];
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

const FAMILY_BY_NAME = new Map(FAMILY_BOTS.map((b) => [b.name, b]));
function findFamilyBot(name) {
  return FAMILY_BY_NAME.get(name) || null;
}

const MOOD_SKILLS = ['aggressive', 'cautious', 'balanced'];
// Roll a fresh match mood for a bot. Family bots vary their style each game
// and occasionally play risky (~28%). ChinOne stays cautious and calm.
// AnaLorena stays in her lost-kid style.
function rollBotMood(bot, rng = Math.random) {
  if (!bot || bot.beginner) return { skill: 'cautious', risky: false, lostKid: false };
  if (bot.lostKid) return { skill: 'lost', risky: true, lostKid: true };
  const skill = MOOD_SKILLS[Math.floor(rng() * MOOD_SKILLS.length)] || 'balanced';
  return { skill, risky: rng() < 0.28, lostKid: false };
}

// Persistent records (games, wins, XP, level) for family bots only.
// ChinOne.Bot is never tracked. Uses the same XP ladder as human accounts.
// Pick family bots with the fewest persisted games first. Equal game counts
// are broken with `rng` so the order is not a fixed roster walk. Wanape.Bot
// is not on this roster: R65 and free solo keep that named fill bot.
function pickFamilyBotsByGames(n, { records = null, rng = Math.random, exclude = [] } = {}) {
  const taken = new Set(exclude || []);
  const pool = FAMILY_BOTS.filter((b) => !taken.has(b.name)).map((bot) => {
    const rec = records && typeof records.get === 'function' ? records.get(bot.name) : null;
    return { bot, games: rec ? (Number(rec.games) || 0) : 0, tie: rng() };
  });
  pool.sort((a, b) => a.games - b.games || a.tie - b.tie);
  const want = Math.max(1, Math.min(pool.length, Number(n) || 1));
  return pool.slice(0, want).map((row) => row.bot);
}

function createBotRecords() {
  const map = new Map();
  function ensure(name) {
    if (!FAMILY_BY_NAME.has(name)) return null;
    let r = map.get(name);
    if (!r) { r = { games: 0, wins: 0, xp: 0 }; map.set(name, r); }
    return r;
  }
  function get(name) {
    if (!FAMILY_BY_NAME.has(name)) return null;
    const r = map.get(name) || { games: 0, wins: 0, xp: 0 };
    return { games: r.games, wins: r.wins, xp: r.xp, level: xpMod.levelFor(r.xp) };
  }
  function recordMatch(match, seats) {
    if (!match || !match.gameOver) return [];
    const winner = Number.isInteger(match.winner) ? match.winner : null;
    if (winner === null) return [];
    const out = [];
    (seats || []).forEach((seat, i) => {
      if (!seat || !seat.isBot || !seat.bot || seat.bot.beginner) return;
      if (!match.players || !match.players[i]) return;
      const rec = ensure(seat.bot.name);
      if (!rec) return;
      const won = i === winner;
      const gain = xpMod.gainForMatch(match, won);
      rec.games += 1;
      if (won) rec.wins += 1;
      rec.xp += gain;
      out.push({ name: seat.bot.name, seat: i, xp: gain, total: rec.xp, level: xpMod.levelFor(rec.xp), won });
    });
    return out;
  }
  function snapshot() {
    const out = {};
    for (const [name, r] of map.entries()) {
      out[name] = { games: r.games, wins: r.wins, xp: r.xp };
    }
    return out;
  }
  function restore(data) {
    if (!data || typeof data !== 'object') return 0;
    let n = 0;
    const LEGACY_NAMES = { 'Matea.Bot': 'Kika.Bot', 'Chon.Bot': 'Mary.Bot', 'Tibursio.Bot': 'Nidia.Bot', 'Lety.Bot': 'Nidia.Bot', 'Clavillazo.Bot': 'Kiki.Bot' };
    for (const [rawName, r] of Object.entries(data)) {
      const name = LEGACY_NAMES[rawName] || rawName;
      if (!FAMILY_BY_NAME.has(name) || !r || typeof r !== 'object') continue;
      map.set(name, {
        games: Math.max(0, Math.floor(Number(r.games) || 0)),
        wins: Math.max(0, Math.floor(Number(r.wins) || 0)),
        xp: Math.max(0, Math.floor(Number(r.xp) || 0)),
      });
      n++;
    }
    return n;
  }
  function reset() { map.clear(); }
  return { get, recordMatch, snapshot, restore, reset };
}

module.exports = {
  FAMILY_BOTS,
  CHIN_ONE,
  BOT_BASE_NAMES,
  isBotName,
  foldName,
  findFamilyBot,
  rollBotMood,
  createBotRecords,
  pickFamilyBotsByGames,
};
