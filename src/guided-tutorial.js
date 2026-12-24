'use strict';

// Guided tutorial (Dec 13, 2026, Dannel): three short scripted lessons instead
// of a whole practice game.
//   1. Win with a Chinchon: build one 7-card run as the cards come in.
//   2. Close for -10: two melds (4 + 3) that use all 7 cards.
//   3. Close with a leftover: two melds of 3 plus one card worth 5 or less
//      (house rule R19: MAX_LEFTOVER_TO_CLOSE in src/scoring.js).
//
// Each lesson deals a fixed, pre-arranged deck so the right cards come, and the
// one opponent (Grisel, the teacher grandma) plays a harmless scripted move:
// she draws the top of the stock and throws that same card. Melds, the close
// and its score are judged by the real engine (isValidMeld and
// validateDeclaredClose), so the tutorial teaches the real rules. Wrong moves
// are never failures: they come back as a hint key and nothing changes.
//
// Solo and private: no room, no lobby entry, no XP and no coins. This module
// only knows cards; it never touches accounts.
//
// Text lives in public/guided-tutorial-text.js (EN + ES), keyed by the coach
// and hint keys produced here.

const { buildDeck, cardValue, rankIndex } = require('./cards');
const { isValidMeld } = require('./melds');
const { validateDeclaredClose, HAND_SIZE, MAX_LEFTOVER_TO_CLOSE } = require('./scoring');
const hints = require('./guided-hints');

const BOT_NAME = 'Grisel.Bot';

// Cards are written "rank-Suit"; the deck copy is picked when the deck is built.
const LESSONS = [
  {
    id: 'chinchon',
    goal: 'chinchon',
    hand: ['3-Copas', '4-Copas', '5-Copas', '6-Copas', '12-Espadas', '11-Bastos', '7-Espadas'],
    discardTop: '7-Copas',
    // Stock from the top. Grisel draws (and throws) the 1st and 3rd cards.
    stock: ['12-Oros', '10-Copas', '5-Bastos', '2-Copas'],
    botHand: ['2-Bastos', '6-Oros', '11-Espadas', '4-Bastos', '12-Copas', '3-Oros', '7-Bastos'],
    turns: [{ draw: 'discard' }, { draw: 'stock' }, { draw: 'stock', close: true }],
    targetMelds: [['2-Copas', '3-Copas', '4-Copas', '5-Copas', '6-Copas', '7-Copas', '10-Copas']],
  },
  {
    id: 'clean',
    goal: 'clean',
    hand: ['10-Espadas', '10-Bastos', '4-Bastos', '5-Bastos', '6-Bastos', '12-Oros', '2-Espadas'],
    discardTop: '10-Copas',
    stock: ['11-Oros', '7-Bastos', '3-Copas', '6-Espadas'],
    botHand: ['2-Copas', '5-Oros', '11-Espadas', '7-Copas', '12-Bastos', '4-Espadas', '6-Oros'],
    turns: [{ draw: 'discard' }, { draw: 'stock', close: true }],
    targetMelds: [['4-Bastos', '5-Bastos', '6-Bastos', '7-Bastos'], ['10-Espadas', '10-Bastos', '10-Copas']],
  },
  {
    id: 'leftover',
    goal: 'leftover',
    hand: ['7-Copas', '7-Espadas', '7-Bastos', '3-Espadas', '4-Espadas', '12-Bastos', '11-Copas'],
    discardTop: '5-Espadas',
    stock: ['10-Oros', '2-Copas', '6-Bastos', '12-Espadas'],
    botHand: ['2-Bastos', '5-Oros', '11-Espadas', '4-Copas', '12-Copas', '6-Oros', '10-Bastos'],
    turns: [{ draw: 'discard' }, { draw: 'stock', close: true }],
    targetMelds: [['7-Copas', '7-Espadas', '7-Bastos'], ['3-Espadas', '4-Espadas', '5-Espadas']],
    leftover: '2-Copas',
  },
];

const SUIT_ORDER = ['Oros', 'Copas', 'Espadas', 'Bastos'];

function parseKey(key) {
  const [r, suit] = key.split('-');
  return { rank: Number(r), suit };
}

// Build the lesson's deck: all 80 real cards, scripted ones placed, the rest
// left in plain deck order under the scripted stock (never reached).
function dealLesson(spec) {
  const pool = buildDeck();
  const take = (key) => {
    const { rank, suit } = parseKey(key);
    const i = pool.findIndex((c) => c.rank === rank && c.suit === suit);
    if (i < 0) throw new Error('guided tutorial: no card left for ' + key);
    return pool.splice(i, 1)[0];
  };
  const hand = spec.hand.map(take);
  const botHand = spec.botHand.map(take);
  const discard = [take(spec.discardTop)];
  const stockTop = spec.stock.map(take);
  return { hand, botHand, discard, stock: [...stockTop, ...pool] };
}

function keyOf(card) { return card.rank + '-' + card.suit; }

function createLesson(index = 0) {
  const i = Math.max(0, Math.min(LESSONS.length - 1, Number(index) || 0));
  const spec = LESSONS[i];
  const dealt = dealLesson(spec);
  return {
    lesson: i,
    phase: 'intro',
    turn: 0,
    ...dealt,
    groups: [],
    newId: null,
    result: null,
    lastBotMove: null,
  };
}

const specOf = (st) => LESSONS[st.lesson];
const targetKeys = (spec) => new Set(spec.targetMelds.flat().concat(spec.leftover ? [spec.leftover] : []));

// Hand order: the target melds first (in meld order), then the rest, so each
// new card slides into its place next to the cards it goes with.
function sortedHand(st) {
  const spec = specOf(st);
  const order = spec.targetMelds.flat();
  if (spec.leftover) order.push(spec.leftover);
  const rankOf = (c) => {
    const i = order.indexOf(keyOf(c));
    if (i >= 0) return i;
    return 100 + SUIT_ORDER.indexOf(c.suit) * 20 + rankIndex(c.rank);
  };
  return [...st.hand].sort((a, b) => rankOf(a) - rankOf(b));
}

// Cards that don't help this lesson, highest value first: the one the coach
// points at is the first.
function junk(st) {
  const keep = targetKeys(specOf(st));
  return st.hand.filter((c) => !keep.has(keyOf(c))).sort((a, b) => cardValue(b) - cardValue(a) || rankIndex(b.rank) - rankIndex(a.rank));
}

function botPlays(st) {
  // Harmless scripted move: draw the top of the stock, throw that same card.
  const card = st.stock.shift();
  st.discard.push(card);
  st.lastBotMove = { drew: 'stock', discarded: card };
}

const hint = (key, vars) => ({ ok: false, hint: { key, vars: vars || {} } });
const done = (extra) => ({ ok: true, ...(extra || {}) });

function act(st, action) {
  const a = action || {};
  const spec = specOf(st);
  st.lastBotMove = null;
  switch (a.type) {
    case 'begin':
      if (st.phase !== 'intro') return hint('notNow');
      st.phase = 'draw';
      return done();

    case 'draw': {
      if (st.phase !== 'draw') return hint(st.phase === 'discard' ? 'discardFirst' : 'notNow');
      const want = spec.turns[st.turn].draw;
      if (a.from !== want) return hint(want === 'discard' ? 'useDiscard' : 'useStock');
      const card = want === 'discard' ? st.discard.pop() : st.stock.shift();
      st.hand.push(card);
      st.newId = card.id;
      st.phase = spec.turns[st.turn].close ? 'canClose' : 'discard';
      return done();
    }

    case 'discard': {
      if (st.phase === 'canClose') return hint('closeNow');
      if (st.phase !== 'discard') return hint(st.phase === 'draw' ? 'drawFirst' : 'notNow');
      const card = st.hand.find((c) => c.id === a.cardId);
      if (!card) return hint('notNow');
      if (targetKeys(spec).has(keyOf(card))) return hint('keepIt', { card: keyOf(card), suggest: keyOf(junk(st)[0]) });
      st.hand = st.hand.filter((c) => c !== card);
      st.discard.push(card);
      st.newId = null;
      botPlays(st);
      st.turn += 1;
      st.phase = 'draw';
      return done({ botMove: st.lastBotMove });
    }

    case 'closeStart':
      if (st.phase !== 'canClose') return hint(st.phase === 'draw' ? 'drawFirst' : 'notNow');
      st.phase = 'arrange';
      st.groups = [];
      return done();

    case 'closeCancel':
      if (st.phase !== 'arrange') return hint('notNow');
      st.phase = 'canClose';
      st.groups = [];
      return done();

    case 'meld': {
      if (st.phase !== 'arrange') return hint('notNow');
      const ids = Array.isArray(a.ids) ? [...new Set(a.ids)] : [];
      const used = new Set(st.groups.flat());
      const cards = ids.map((id) => st.hand.find((c) => c.id === id));
      if (cards.some((c) => !c) || ids.some((id) => used.has(id))) return hint('notNow');
      if (cards.length < 3) return hint('needThree');
      if (!isValidMeld(cards)) return hint('notMeld');
      st.groups.push(ids);
      return done();
    }

    case 'unmeld':
      if (st.phase !== 'arrange') return hint('notNow');
      if (!(a.index >= 0 && a.index < st.groups.length)) return hint('notNow');
      st.groups.splice(a.index, 1);
      return done();

    case 'close': {
      if (st.phase !== 'arrange') return hint(st.phase === 'canClose' ? 'closeNow' : 'notNow');
      if (!st.groups.length) return hint('layFirst');
      const throwCard = st.hand.find((c) => c.id === a.discardId);
      if (!throwCard) return hint('pickThrow');
      if (st.groups.flat().includes(throwCard.id)) return hint('throwInMeld');
      const kept = st.hand.filter((c) => c !== throwCard);
      const byId = new Map(st.hand.map((c) => [c.id, c]));
      const groups = st.groups.map((g) => g.map((id) => byId.get(id)));
      const verdict = validateDeclaredClose(kept, groups);
      if (!verdict.ok) {
        const left = kept.filter((c) => !st.groups.flat().includes(c.id));
        if (left.length > 1) return hint('tooManyLeft', { count: left.length });
        if (left.length === 1) return hint('leftoverTooHigh', { card: keyOf(left[0]), value: cardValue(left[0]), max: MAX_LEFTOVER_TO_CLOSE });
        return hint('notMeld');
      }
      if (verdict.kind !== spec.goal) {
        // A real, legal close, but not the one this lesson teaches.
        st.groups = [];
        return hint('wrongKind_' + spec.goal, { kind: verdict.kind, score: verdict.score });
      }
      st.hand = kept;
      st.discard.push(throwCard);
      st.newId = null;
      st.phase = 'won';
      st.result = {
        kind: verdict.kind,
        score: verdict.score,
        melds: verdict.melds.map((m) => m.map((c) => c.id)),
        leftover: verdict.leftovers.map((c) => c.id),
      };
      return done({ result: st.result });
    }

    case 'next': {
      if (st.phase !== 'won') return hint('notNow');
      if (st.lesson + 1 >= LESSONS.length) {
        st.phase = 'finished';
        return done();
      }
      const fresh = createLesson(st.lesson + 1);
      for (const k of Object.keys(st)) delete st[k];
      Object.assign(st, fresh);
      return done();
    }

    default:
      return hint('notNow');
  }
}

// What the coach says now, and which thing on screen to light up.
// target: 'discard' | 'stock' | 'close' | 'lay' | 'confirm' | 'next' | 'begin' | { cards: [ids] }
function coach(st) {
  const spec = specOf(st);
  const L = 'L' + (st.lesson + 1);
  const byKey = (k) => st.hand.find((c) => keyOf(c) === k);
  switch (st.phase) {
    case 'intro': return { key: L + '.intro', target: 'begin' };
    case 'draw': return { key: L + '.t' + (st.turn + 1) + '.draw', target: spec.turns[st.turn].draw };
    case 'discard': {
      const j = junk(st)[0];
      return { key: L + '.t' + (st.turn + 1) + '.discard', target: { cards: [j.id] }, vars: { card: keyOf(j) } };
    }
    case 'canClose': return { key: L + '.close', target: 'close' };
    case 'arrange': {
      const used = new Set(st.groups.flat());
      const nextMeld = spec.targetMelds.find((m) => m.every((k) => byKey(k)) && !m.some((k) => used.has(byKey(k).id)));
      if (nextMeld && st.groups.length < spec.targetMelds.length) {
        const ids = nextMeld.map((k) => byKey(k).id);
        return { key: L + '.arrange' + (st.groups.length + 1), target: { cards: ids }, vars: { count: ids.length } };
      }
      const loose = st.hand.filter((c) => !used.has(c.id));
      const keepK = spec.leftover;
      const throwable = loose.filter((c) => keyOf(c) !== keepK).sort((a, b) => cardValue(b) - cardValue(a));
      const t = throwable[0] || loose[0];
      return { key: L + '.throw', target: { cards: t ? [t.id] : [] }, vars: { card: t ? keyOf(t) : '' } };
    }
    case 'won': {
      const last = st.lesson + 1 >= LESSONS.length;
      return { key: L + '.won', target: 'next', vars: { score: st.result ? st.result.score : 0 }, last };
    }
    case 'finished': return { key: 'finished', target: 'lobby' };
    default: return { key: 'notNow', target: null };
  }
}

// What the player may see: never Grisel's cards or the stock order.
function view(st) {
  const hand = sortedHand(st);
  const discardTop = st.discard[st.discard.length - 1] || null;
  const classified = hints.classifyHand(hand);
  const closeIsReady = st.phase === 'canClose' || hints.closeReady(hand);
  const recommend = hints.recommendMove({
    phase: st.phase,
    hand,
    discardTop,
    groups: st.groups,
  });
  return {
    lesson: st.lesson,
    lessonCount: LESSONS.length,
    lessonId: specOf(st).id,
    goal: specOf(st).goal,
    phase: st.phase,
    turn: st.turn,
    hand,
    newId: st.newId,
    groups: st.groups.map((g) => [...g]),
    discardTop,
    stockCount: st.stock.length,
    bot: { name: BOT_NAME, cardCount: st.botHand.length },
    result: st.result,
    coach: coach(st),
    maxLeftover: MAX_LEFTOVER_TO_CLOSE,
    cardRoles: classified.roles,
    deadwood: classified.deadwood,
    closeReady: closeIsReady,
    recommend,
  };
}

// Every key the text table must cover (EN and ES), for the i18n test.
function textKeys() {
  const keys = new Set(['finished', 'notNow', 'discardFirst', 'drawFirst', 'useDiscard', 'useStock', 'keepIt', 'closeNow',
    'needThree', 'notMeld', 'layFirst', 'pickThrow', 'throwInMeld', 'tooManyLeft', 'leftoverTooHigh',
    'hintDrawDiscard', 'hintDrawStock', 'hintDiscardDeadwood', 'hintDiscard', 'hintCloseReady', 'hintCloseChinchon']);
  LESSONS.forEach((spec, i) => {
    const L = 'L' + (i + 1);
    keys.add(L + '.title');
    keys.add(L + '.intro');
    keys.add(L + '.close');
    keys.add(L + '.throw');
    keys.add(L + '.won');
    keys.add('wrongKind_' + spec.goal);
    spec.turns.forEach((t, j) => {
      keys.add(L + '.t' + (j + 1) + '.draw');
      if (!t.close) keys.add(L + '.t' + (j + 1) + '.discard');
    });
    spec.targetMelds.forEach((_, j) => keys.add(L + '.arrange' + (j + 1)));
  });
  return [...keys];
}

module.exports = { LESSONS, BOT_NAME, HAND_SIZE, createLesson, dealLesson, act, view, coach, textKeys, keyOf, hints };
