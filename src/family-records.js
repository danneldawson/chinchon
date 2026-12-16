'use strict';

// Family-bot records (Dec 16, 2026, bots step 2). Games, wins and XP for the
// roster in src/family-bots.js. ChinOne.Bot is not on that roster and never
// gets a record, so he cannot level. Same XP ladder as humans (src/xp.js):
// 100 finish, 250 win, 500 Chinchon, a level every 1,000 XP.
//
// The server keeps one store and writes it into the rooms snapshot
// (familyBots) next to rooms and lobby. This module does no I/O.

const xp = require('./xp');
const { FAMILY_BOTS, isFamilyBot } = require('./family-bots');

const BLANK = Object.freeze({ games: 0, wins: 0, xp: 0 });

function nonneg(n) {
  const x = Math.floor(Number(n));
  return Number.isFinite(x) && x > 0 ? x : 0;
}

function createStore() {
  const records = Object.create(null);

  function read(name) {
    if (!isFamilyBot(name)) return null;
    return records[name] || BLANK;
  }

  function levelOf(name) {
    const rec = read(name);
    return rec ? xp.levelFor(rec.xp) : null;
  }

  // players: room seats ({ name, isBot }), same index as the match.
  // Counted once per finished match that has a winner. ChinOne and humans
  // are skipped. A Chinchon win pays the Chinchon amount.
  function noteMatch(players, winnerIndex, chinchon) {
    if (!Array.isArray(players) || !Number.isInteger(winnerIndex)) return;
    players.forEach((p, i) => {
      if (!p || !p.isBot || !isFamilyBot(p.name)) return;
      const rec = records[p.name] ? { ...records[p.name] } : { games: 0, wins: 0, xp: 0 };
      rec.games += 1;
      const won = i === winnerIndex;
      if (won) rec.wins += 1;
      rec.xp += won ? (chinchon ? xp.XP_CHINCHON : xp.XP_WIN) : xp.XP_FINISH;
      records[p.name] = rec;
    });
  }

  // What the seat card shows. null for anyone who is not a family bot.
  function publicCard(name) {
    const bot = FAMILY_BOTS.find((b) => b.name === name);
    if (!bot) return null;
    const rec = read(name);
    return {
      level: xp.levelFor(rec.xp),
      games: rec.games,
      wins: rec.wins,
      xp: rec.xp,
      blurb: bot.blurb,
    };
  }

  // Only bots who have actually played, so a fresh server writes {}.
  function snapshot() {
    const out = {};
    for (const bot of FAMILY_BOTS) {
      const rec = records[bot.name];
      if (!rec || (!rec.games && !rec.wins && !rec.xp)) continue;
      out[bot.name] = { games: rec.games, wins: rec.wins, xp: rec.xp };
    }
    return out;
  }

  // Replace the store. Unknown names (including ChinOne) are ignored.
  // A bad value becomes zeros for that bot only if it was a real object
  // with nothing usable; missing bots stay absent.
  function load(obj) {
    for (const k of Object.keys(records)) delete records[k];
    if (!obj || typeof obj !== 'object') return;
    for (const [name, v] of Object.entries(obj)) {
      if (!isFamilyBot(name) || !v || typeof v !== 'object') continue;
      const games = nonneg(v.games);
      const wins = nonneg(v.wins);
      const total = nonneg(v.xp);
      if (!games && !wins && !total) continue;
      records[name] = { games, wins, xp: total };
    }
  }

  function reset() {
    for (const k of Object.keys(records)) delete records[k];
  }

  return { read, levelOf, noteMatch, publicCard, snapshot, load, reset };
}

module.exports = { createStore, BLANK };
