'use strict';

// Simple bot policy. Draws sensibly, discards its worst card, closes when it can.
// Behavior is tuned by the bot's `skill`, passed in from the room (default 'balanced'):
//   - 'aggressive': dumps ANY legal close; grabs the discard pile whenever it
//                   builds toward a set/run (even if deadwood stays flat).
//   - 'balanced'  : dumps leftover 0-2 / clean / chinchon; holds leftover 3-5.
//                   Draws discard only if it lowers deadwood.
//   - 'cautious'  : only dumps chinchon or a clean -10; otherwise holds.
//   - 'erratic'   : a lost kid. Legal moves only, but the draw is a coin flip,
//                   the discard is often a random card, and a leftover close
//                   is dumped some of the time. A chinchon or a clean -10
//                   still goes down, so a table of lost kids can finish.
//
// Optional ctx (Dec 16, 2026, bots step 2) adds a per-game mood and habits
// that higher levels unlock. With no ctx, the three original skills play
// exactly as before (tests and the terminal game depend on that).
//   ctx.risky   this game rolls loose plays now and then
//   ctx.habits  { memory, earlierClose, blocking } from habitsFor(level)
//   ctx.level   family-bot level (0 until 1,000 XP)
//   ctx.memory  cards already on the discard pile (public)
//   ctx.taken   discards an opponent picked up ({ seat, rank, suit })
//   ctx.seat    the bot's seat, for blocking
//   ctx.rng     () => [0, 1). Defaults to Math.random.
//   ctx.slip    chance a habit is skipped this decision (default 0.2)
//
// Habits, in order of level:
//   1 discard memory — among near-equal throws, prefer a card the pile has
//     already seen; a cautious/balanced bot may take a discard that builds
//     a meld even when deadwood does not drop.
//   2 earlier close — cautious will pay a leftover of 1 (2 from level 5);
//     balanced will pay 3 (4 from level 5). Aggressive already dumps any.
//   3 blocking — among near-equal throws, avoid a rank an opponent just took.
// A habit is skipped about 1 time in 5, and a risky mood loosens a decision
// about 1 time in 5, so a high level is better and still beatable.

const { cardValue, rankIndex, RANKS } = require('./cards');
const { bestSplit } = require('./scoring');
const { canAttach } = require('./layoff');
const { closeOptions, topOfDiscard } = require('./turn');

const RISKY_DECISION = 0.22;
const SLIP = 0.2;
const NEAR_DEADWOOD = 3;
const ERRATIC_GRAB = 0.5;
const ERRATIC_TOSS = 0.55;
const ERRATIC_DUMP = 0.4;

function normSkill(s) {
  if (s === 'aggressive' || s === 'cautious' || s === 'erratic') return s;
  return 'balanced';
}

function rngOf(ctx) {
  return (ctx && typeof ctx.rng === 'function') ? ctx.rng : Math.random;
}

function slipOf(ctx) {
  return ctx && Number.isFinite(ctx.slip) ? ctx.slip : SLIP;
}

// Level gates. Level 0 is the mood alone. AnaLorena passes habits: null.
function habitsFor(level) {
  const n = Math.max(0, Math.floor(Number(level) || 0));
  return {
    memory: n >= 1,
    earlierClose: n >= 2,
    blocking: n >= 3,
  };
}

// Would taking this card improve the hand (lower deadwood)?
function improvesHand(hand, card) {
  const before = bestSplit(hand).deadwood;
  const after = bestSplit([...hand, card]).deadwood;
  return after < before;
}

// Does this card build toward a set/run with the hand even if it doesn't drop
// deadwood? Set = same rank; run = adjacent rank, same suit. A 1 also sits just
// above the 12 (11-12-1, R37), but nothing goes on past it (no 12-1-2, R43).
function buildsToward(hand, card) {
  const ri = rankIndex(card.rank);
  const len = RANKS.length;
  for (const h of hand) {
    if (h.rank === card.rank) return true;                 // potential set
    if (h.suit === card.suit) {
      const a = Math.min(rankIndex(h.rank), ri);
      const b = Math.max(rankIndex(h.rank), ri);
      // Straight distance, or (only when one card is the 1) its distance up
      // past the 12: 12 -> 1 is 1 step, 11 -> 1 is 2 (window 11-12-1).
      const d = a === 0 ? Math.min(b - a, len - b) : b - a;
      if (d === 1 || d === 2) return true;                 // run neighbour
    }
  }
  return false;
}

// How "spent" a card looks from the discard pile. The other copy of the same
// card counts more than another card of the rank.
function deadness(card, memory) {
  let n = 0;
  for (const c of memory || []) {
    if (!c || c === card) continue;
    if (c.rank === card.rank && c.suit === card.suit) n += 3;
    else if (c.rank === card.rank) n += 1;
  }
  return n;
}

// An opponent picked up this rank, so throwing another one feeds them.
function feedsOpponent(card, taken, seat) {
  return (taken || []).some((t) => t && t.seat !== seat && t.rank === card.rank);
}

// Decide draw source. 'discard' is only returned when a face-up card exists;
// the caller still has to draw through the engine.
function chooseDraw(state, skill, ctx) {
  skill = normSkill(skill);
  const top = topOfDiscard(state);
  if (!top) return 'stock';
  const hand = state.hands[state.turn];
  const rng = rngOf(ctx);

  if (skill === 'erratic') return rng() < ERRATIC_GRAB ? 'discard' : 'stock';

  const riskyNow = !!(ctx && ctx.risky) && rng() < RISKY_DECISION;
  if (riskyNow && rng() < 0.5) return 'discard';

  const helps = improvesHand(hand, top);
  const builds = buildsToward(hand, top);
  const memoryOn = !!(ctx && ctx.habits && ctx.habits.memory);
  if (memoryOn && rng() >= slipOf(ctx) && builds && !helps) {
    const seen = (ctx.memory || []).filter((c) => c && c.rank === top.rank && c.id !== top.id).length;
    if (seen < 2) return 'discard';
  }
  if (skill === 'aggressive') return (helps || builds) ? 'discard' : 'stock';
  return helps ? 'discard' : 'stock';
}

// Rank every legal discard: lowest deadwood, then the highest-value card.
function rankDiscards(state) {
  const hand = state.hands[state.turn];
  const ranked = [];
  for (let i = 0; i < hand.length; i++) {
    const kept = [...hand.slice(0, i), ...hand.slice(i + 1)];
    ranked.push({ card: hand[i], deadwood: bestSplit(kept).deadwood, value: cardValue(hand[i]) });
  }
  ranked.sort((a, b) => a.deadwood - b.deadwood || b.value - a.value);
  return ranked;
}

// Pick among already-ranked discards. ranked[0] is what the original policy
// throws. Habits only switch to another card within NEAR_DEADWOOD points.
function preferDiscard(ranked, ctx) {
  if (!ranked || !ranked.length) return null;
  const rng = rngOf(ctx);
  const riskyNow = !!(ctx && ctx.risky) && rng() < RISKY_DECISION;
  if (riskyNow && ranked.length > 1 && rng() < 0.5) {
    const span = Math.min(3, ranked.length - 1);
    return ranked[1 + Math.floor(rng() * span)].card;
  }
  const habits = ctx && ctx.habits;
  const want = !!(habits && (habits.memory || habits.blocking));
  if (!want || rng() < slipOf(ctx)) return ranked[0].card;
  const bestDw = ranked[0].deadwood;
  let pool = ranked.filter((r) => r.deadwood <= bestDw + NEAR_DEADWOOD);
  if (!pool.length) pool = ranked.slice();
  if (habits.blocking && Array.isArray(ctx.taken) && ctx.taken.length) {
    const safe = pool.filter((r) => !feedsOpponent(r.card, ctx.taken, ctx.seat));
    if (safe.length) pool = safe;
  }
  if (habits.memory && Array.isArray(ctx.memory) && ctx.memory.length) {
    pool = pool.slice().sort((a, b) => deadness(b.card, ctx.memory) - deadness(a.card, ctx.memory) || b.value - a.value);
  }
  return pool[0].card;
}

// Pick the card to throw away: the one leaving the lowest deadwood.
// Ties are broken by dumping the highest-value card.
function chooseDiscard(state, ctx) {
  const hand = state.hands[state.turn];
  if (!hand || !hand.length) return null;
  if (ctx && ctx.skill === 'erratic') {
    const rng = rngOf(ctx);
    if (rng() < ERRATIC_TOSS) return hand[Math.min(hand.length - 1, Math.floor(rng() * hand.length))];
  }
  const ranked = rankDiscards(state);
  if (!ranked.length) return hand[0];
  if (!ctx) return ranked[0].card;
  return preferDiscard(ranked, ctx) || ranked[0].card;
}

// Best close among opts, preferring chinchon then clean -10 then lowest leftover.
function pickBest(opts) {
  const chinchon = opts.find((o) => o.reason === 'chinchon');
  if (chinchon) return chinchon;
  const clean = opts.find((o) => o.score === -10);
  if (clean) return clean;
  return opts.reduce((a, b) => (a.score <= b.score ? a : b));
}

// Highest leftover this skill will pay. -1 means "leftovers refused"
// (a clean -10 and a chinchon are still taken by the caller).
function closeCap(skill, earlier, riskyNow, level) {
  let cap = skill === 'aggressive' ? 5 : skill === 'balanced' ? 2 : -1;
  if (earlier) {
    if (skill === 'cautious') cap = level >= 5 ? 2 : 1;
    else if (skill === 'balanced') cap = level >= 5 ? 4 : 3;
  }
  if (riskyNow) cap = Math.min(5, (cap < 0 ? 0 : cap) + 2);
  return cap;
}

function baseShouldClose(skill, opts) {
  if (skill === 'cautious') {
    const chinchon = opts.find((o) => o.reason === 'chinchon');
    if (chinchon) return chinchon;
    const clean = opts.find((o) => o.score === -10);
    return clean || null;
  }
  if (skill === 'balanced') {
    const dumpable = opts.filter((o) => o.reason === 'chinchon' || o.score <= 2);
    if (dumpable.length === 0) return null;
    return pickBest(dumpable);
  }
  return pickBest(opts);
}

// A lost kid: always lays a chinchon, sometimes dumps any legal close (even a
// leftover of 5), otherwise only a clean -10. Every returned option is one
// the engine already called legal.
function erraticClose(opts, rng) {
  if (!opts.length) return null;
  const chinchon = opts.find((o) => o.reason === 'chinchon');
  if (chinchon) return chinchon;
  if (rng() < ERRATIC_DUMP) return pickBest(opts);
  const clean = opts.find((o) => o.score === -10);
  return clean || null;
}

// Should this bot close, given its skill?
// Hold vs dump (no ctx, the original three skills):
//   aggressive — dump any legal close (round ends now).
//   balanced   — dump leftover 0-2 / clean / chinchon; hold leftover 3-5.
//   cautious   — only dump chinchon or clean -10; otherwise hold.
function shouldClose(state, skill, opts, ctx) {
  skill = normSkill(skill);
  if (!opts || opts.length === 0) return null;
  if (skill === 'erratic') return erraticClose(opts, rngOf(ctx));

  const rng = rngOf(ctx);
  const earlier = !!(ctx && ctx.habits && ctx.habits.earlierClose);
  const riskyNow = !!(ctx && ctx.risky) && rng() < RISKY_DECISION;
  if (!earlier && !riskyNow) return baseShouldClose(skill, opts);
  if (earlier && !riskyNow && rng() < slipOf(ctx)) return baseShouldClose(skill, opts);

  const cap = closeCap(skill, earlier, riskyNow, (ctx && ctx.level) || 0);
  const dumpable = opts.filter((o) => o.reason === 'chinchon' || o.score === -10 || (cap >= 0 && o.score <= cap));
  if (dumpable.length === 0) return null;
  return pickBest(dumpable);
}

// Full turn decision. Returns { close: bool, card }. The card is always one
// the seat holds. close is true only for a close the engine listed.
function chooseTurn(state, skill, ctx) {
  skill = normSkill(skill);
  const play = ctx ? { ...ctx, skill } : null;
  const opts = closeOptions(state);
  const pick = shouldClose(state, skill, opts, play);
  if (pick) return { close: true, card: pick.discard };
  return { close: false, card: chooseDiscard(state, play) };
}

// During lay-off: which melds to lay, which cards to attach where.
function planLayoff(state, playerIndex) {
  const hand = state.remaining[playerIndex];
  const split = bestSplit(hand);
  return { melds: split.melds, leftovers: split.leftovers };
}

// Find any open table meld that accepts this card. `locked` (R42) marks the
// closer's melds after a -10 close, which nobody may attach to.
function findAttach(table, card, locked = null) {
  for (let i = 0; i < table.length; i++) {
    if (Array.isArray(locked) && locked[i]) continue;
    if (canAttach(table[i], card)) return i;
  }
  return -1;
}

module.exports = {
  improvesHand,
  chooseDraw,
  chooseDiscard,
  chooseTurn,
  shouldClose,
  preferDiscard,
  habitsFor,
  planLayoff,
  findAttach,
  RISKY_DECISION,
  SLIP,
  ERRATIC_DUMP,
};
