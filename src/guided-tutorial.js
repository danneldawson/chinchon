'use strict';

// Guided tutorial (Dec 27, 2026, Dannel): 5-lesson learn-by-doing curriculum
// (~3-4 minutes total) that teaches fundamentals before special hands,
// includes real unguided choices with gentle coaching nudges, and fixes
// misleading deadwood states while holding 8 cards.
//
//   1. The Goal, the Spanish Deck & Melds (visual + 1-tap check on 6-7-10)
//   2. Your Turn & Your First Real Choice (1 guided turn + 1 unguided turn)
//   3. Normal Close (<= 5 pts), Laying Off & Match Scoring (101)
//   4. Closing for -10 (4 + 3 melds, 0 leftover)
//   5. Chinchon (The Finale) & Wild Card (1 de Oros)
//
// Solo and private: no room, no lobby entry, no XP and no coins.
// Melds, closes and scores are judged by the real engine.

const { buildDeck, cardValue, rankIndex } = require('./cards');
const { isValidMeld } = require('./melds');
const { bestSplit, validateDeclaredClose, HAND_SIZE, MAX_LEFTOVER_TO_CLOSE } = require('./scoring');
const hints = require('./guided-hints');

const BOT_NAME = 'Grisel.Bot';

const LESSONS = [
  {
    id: 'basics',
    goal: 'quiz',
    hand: ['3-Bastos', '3-Oros', '3-Espadas', '6-Copas', '7-Copas', '10-Copas', '12-Espadas'],
    discardTop: '4-Oros',
    stock: ['5-Oros', '2-Bastos', '11-Oros'],
    botHand: ['2-Bastos', '6-Oros', '11-Espadas', '4-Bastos', '12-Copas', '3-Copas', '7-Bastos'],
    turns: [],
    quizAnswer: '10-Copas',
    targetMelds: [['3-Bastos', '3-Oros', '3-Espadas'], ['6-Copas', '7-Copas', '10-Copas']],
  },
  {
    id: 'turn',
    goal: 'turnChoice',
    hand: ['4-Oros', '5-Oros', '7-Bastos', '7-Espadas', '7-Copas', '12-Espadas', '2-Bastos'],
    discardTop: '6-Oros',
    // Stock top: Grisel throws 12-Copas (useless) after Turn 1; then player draws 11-Bastos from stock.
    stock: ['12-Copas', '11-Bastos', '5-Bastos', '3-Copas'],
    botHand: ['2-Copas', '5-Oros', '11-Espadas', '4-Espadas', '12-Bastos', '6-Espadas', '10-Bastos'],
    turns: [
      { draw: 'discard', guided: true },
      { draw: 'stock', unguided: true, completeOnDiscard: '11-Bastos' },
    ],
    targetMelds: [['4-Oros', '5-Oros', '6-Oros'], ['7-Bastos', '7-Espadas', '7-Copas']],
    leftover: '2-Bastos',
  },
  {
    id: 'leftover',
    goal: 'leftover',
    hand: ['7-Copas', '7-Espadas', '7-Bastos', '3-Espadas', '4-Espadas', '12-Bastos', '11-Copas'],
    discardTop: '5-Espadas',
    stock: ['10-Oros', '2-Copas', '6-Bastos', '12-Espadas'],
    botHand: ['2-Bastos', '5-Oros', '11-Espadas', '4-Copas', '12-Copas', '6-Espadas', '10-Bastos'],
    turns: [{ draw: 'discard' }, { draw: 'stock', close: true }],
    targetMelds: [['7-Copas', '7-Espadas', '7-Bastos'], ['3-Espadas', '4-Espadas', '5-Espadas']],
    leftover: '2-Copas',
    hintArrange: true,
    layoffDemo: {
      botCard: '6-Espadas',
      ontoMeld: ['3-Espadas', '4-Espadas', '5-Espadas'],
      youPts: 2,
      botPts: 14,
      outAt: 101,
    },
  },
  {
    id: 'clean',
    goal: 'clean',
    hand: ['10-Espadas', '10-Bastos', '10-Copas', '4-Bastos', '5-Bastos', '6-Bastos', '12-Oros'],
    discardTop: '7-Bastos',
    stock: ['11-Oros', '3-Copas', '6-Espadas', '2-Espadas'],
    botHand: ['2-Copas', '5-Oros', '11-Espadas', '7-Copas', '12-Bastos', '4-Espadas', '6-Oros'],
    turns: [{ draw: 'discard', close: true }],
    targetMelds: [['4-Bastos', '5-Bastos', '6-Bastos', '7-Bastos'], ['10-Espadas', '10-Bastos', '10-Copas']],
    hintArrange: true,
  },
  {
    id: 'chinchon',
    goal: 'chinchon',
    hand: ['2-Copas', '3-Copas', '4-Copas', '5-Copas', '7-Copas', '10-Copas', '12-Espadas'],
    discardTop: '11-Bastos',
    stock: ['1-Oros', '12-Oros', '5-Bastos', '6-Oros'],
    botHand: ['2-Bastos', '6-Oros', '11-Espadas', '4-Bastos', '12-Copas', '3-Oros', '7-Bastos'],
    turns: [{ draw: 'stock', close: true }],
    targetMelds: [['2-Copas', '3-Copas', '4-Copas', '5-Copas', '1-Oros', '7-Copas', '10-Copas']],
    hintArrange: true,
  },
];

const SUIT_ORDER = ['Oros', 'Copas', 'Espadas', 'Bastos'];

function parseKey(key) {
  const [r, suit] = key.split('-');
  return { rank: Number(r), suit };
}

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

function junk(st) {
  const keep = targetKeys(specOf(st));
  return st.hand.filter((c) => !keep.has(keyOf(c))).sort((a, b) => cardValue(b) - cardValue(a) || rankIndex(b.rank) - rankIndex(a.rank));
}

// Minimum deadwood remaining after discarding one card from an 8-card hand.
function bestDeadwoodAfterDiscard(hand) {
  if (!Array.isArray(hand) || hand.length <= HAND_SIZE) {
    return bestSplit(hand || []).deadwood;
  }
  let best = Infinity;
  for (let i = 0; i < hand.length; i++) {
    const sub = hand.filter((_, idx) => idx !== i);
    const dw = bestSplit(sub).deadwood;
    if (dw < best) best = dw;
  }
  return Number.isFinite(best) ? best : 0;
}

function botPlays(st) {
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
      st.phase = spec.goal === 'quiz' ? 'quiz' : 'draw';
      return done();

    case 'quizPick': {
      if (st.phase !== 'quiz') return hint('notNow');
      const card = st.hand.find((c) => c.id === a.cardId);
      if (!card) return hint('notNow');
      if (keyOf(card) !== spec.quizAnswer) {
        return hint('quizWrongNo89', { card: keyOf(card) });
      }
      st.phase = 'won';
      st.result = {
        kind: 'quiz',
        score: 0,
        melds: spec.targetMelds.map((m) => m.map((k) => st.hand.find((c) => keyOf(c) === k).id)),
        leftover: [],
      };
      return done({ result: st.result });
    }

    case 'draw': {
      if (st.phase !== 'draw') return hint(st.phase === 'discard' ? 'discardFirst' : 'notNow');
      const turnSpec = spec.turns[st.turn];
      const want = turnSpec.draw;
      if (a.from !== want) {
        if (turnSpec.unguided && want === 'stock') {
          const top = st.discard[st.discard.length - 1];
          return hint('nudgeUselessDiscard', { card: top ? keyOf(top) : '' });
        }
        return hint(want === 'discard' ? 'useDiscard' : 'useStock');
      }
      const card = want === 'discard' ? st.discard.pop() : st.stock.shift();
      st.hand.push(card);
      st.newId = card.id;
      st.phase = turnSpec.close ? 'canClose' : 'discard';
      return done();
    }

    case 'discard': {
      if (st.phase === 'canClose') return hint('closeNow');
      if (st.phase !== 'discard') return hint(st.phase === 'draw' ? 'drawFirst' : 'notNow');
      const card = st.hand.find((c) => c.id === a.cardId);
      if (!card) return hint('notNow');
      const turnSpec = spec.turns[st.turn];
      if (turnSpec && turnSpec.completeOnDiscard) {
        if (keyOf(card) !== turnSpec.completeOnDiscard) {
          return hint('nudgeThrowHigh', { card: keyOf(card), suggest: turnSpec.completeOnDiscard });
        }
        st.hand = st.hand.filter((c) => c !== card);
        st.discard.push(card);
        st.newId = null;
        st.phase = 'won';
        st.result = {
          kind: 'turnChoice',
          score: 2,
          melds: spec.targetMelds.map((m) => m.map((k) => st.hand.find((c) => keyOf(c) === k).id)),
          leftover: [st.hand.find((c) => keyOf(c) === spec.leftover).id],
        };
        return done({ result: st.result });
      }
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

    case 'jump': {
      const idx = Math.max(0, Math.min(LESSONS.length - 1, Number(a.lesson) || 0));
      const fresh = createLesson(idx);
      for (const k of Object.keys(st)) delete st[k];
      Object.assign(st, fresh);
      return done();
    }

    default:
      return hint('notNow');
  }
}

function coach(st) {
  const spec = specOf(st);
  const L = 'L' + (st.lesson + 1);
  const byKey = (k) => st.hand.find((c) => keyOf(c) === k);
  const turnSpec = spec.turns[st.turn] || null;
  switch (st.phase) {
    case 'intro': return { key: L + '.intro', target: 'begin' };
    case 'quiz': return { key: L + '.quiz', target: null, unguided: true };
    case 'draw':
      return {
        key: L + '.t' + (st.turn + 1) + '.draw',
        target: turnSpec && turnSpec.unguided ? null : turnSpec.draw,
        unguided: !!(turnSpec && turnSpec.unguided),
      };
    case 'discard': {
      const j = junk(st)[0];
      const unguided = !!(turnSpec && turnSpec.unguided);
      return {
        key: L + '.t' + (st.turn + 1) + '.discard',
        target: unguided ? null : { cards: [j.id] },
        vars: { card: keyOf(j) },
        unguided,
      };
    }
    case 'canClose': return { key: L + '.close', target: 'close' };
    case 'arrange': {
      const used = new Set(st.groups.flat());
      const nextMeld = spec.targetMelds.find((m) => m.every((k) => byKey(k)) && !m.some((k) => used.has(byKey(k).id)));
      if (nextMeld && st.groups.length < spec.targetMelds.length) {
        const ids = nextMeld.map((k) => byKey(k).id);
        return {
          key: L + '.arrange' + (st.groups.length + 1),
          target: spec.hintArrange ? null : { cards: ids },
          hintCards: ids,
          vars: { count: ids.length },
        };
      }
      const loose = st.hand.filter((c) => !used.has(c.id));
      const keepK = spec.leftover;
      const throwable = loose.filter((c) => keyOf(c) !== keepK).sort((a, b) => cardValue(b) - cardValue(a));
      const t = throwable[0] || loose[0];
      return {
        key: L + '.throw',
        target: spec.hintArrange ? null : { cards: t ? [t.id] : [] },
        hintCards: t ? [t.id] : [],
        vars: { card: t ? keyOf(t) : '' },
      };
    }
    case 'won': {
      const last = st.lesson + 1 >= LESSONS.length;
      return { key: L + '.won', target: 'next', vars: { score: st.result ? st.result.score : 0 }, last };
    }
    case 'finished': return { key: 'finished', target: 'lobby' };
    default: return { key: 'notNow', target: null };
  }
}

function view(st) {
  const spec = specOf(st);
  const hand = sortedHand(st);
  const discardTop = st.discard[st.discard.length - 1] || null;
  const classified = hints.classifyHand(hand);
  const holdingEight = hand.length > HAND_SIZE;
  const deadwoodAfterDiscard = holdingEight ? bestDeadwoodAfterDiscard(hand) : classified.deadwood;
  const closeIsReady = st.phase === 'canClose' || (holdingEight && hints.closeReady(hand));
  const c = coach(st);
  const recommend = c.unguided ? { kind: 'none' } : hints.recommendMove({
    phase: st.phase,
    hand,
    discardTop,
    groups: st.groups,
  });
  return {
    lesson: st.lesson,
    lessonCount: LESSONS.length,
    lessonId: spec.id,
    goal: spec.goal,
    phase: st.phase,
    turn: st.turn,
    hand,
    newId: st.newId,
    groups: st.groups.map((g) => [...g]),
    discardTop,
    stockCount: st.stock.length,
    bot: { name: BOT_NAME, cardCount: st.botHand.length },
    result: st.result,
    layoffDemo: spec.layoffDemo || null,
    coach: c,
    maxLeftover: MAX_LEFTOVER_TO_CLOSE,
    cardRoles: classified.roles,
    deadwood: classified.deadwood,
    deadwoodAfterDiscard,
    holdingEight,
    closeReady: closeIsReady,
    recommend,
  };
}

function textKeys() {
  const keys = new Set([
    'finished', 'notNow', 'discardFirst', 'drawFirst', 'useDiscard', 'useStock', 'keepIt', 'closeNow',
    'needThree', 'notMeld', 'layFirst', 'pickThrow', 'throwInMeld', 'tooManyLeft', 'leftoverTooHigh',
    'quizWrongNo89', 'nudgeUselessDiscard', 'nudgeThrowHigh',
  ]);
  LESSONS.forEach((spec, i) => {
    const L = 'L' + (i + 1);
    keys.add(L + '.title');
    keys.add(L + '.intro');
    keys.add(L + '.won');
    if (spec.goal === 'quiz') {
      keys.add(L + '.quiz');
    } else if (spec.goal === 'turnChoice') {
      spec.turns.forEach((_, j) => {
        keys.add(L + '.t' + (j + 1) + '.draw');
        keys.add(L + '.t' + (j + 1) + '.discard');
      });
    } else {
      keys.add(L + '.close');
      keys.add(L + '.throw');
      keys.add('wrongKind_' + spec.goal);
      spec.turns.forEach((t, j) => {
        keys.add(L + '.t' + (j + 1) + '.draw');
        if (!t.close) keys.add(L + '.t' + (j + 1) + '.discard');
      });
      spec.targetMelds.forEach((_, j) => keys.add(L + '.arrange' + (j + 1)));
    }
  });
  return [...keys];
}

module.exports = { LESSONS, BOT_NAME, HAND_SIZE, createLesson, dealLesson, act, view, coach, textKeys, keyOf, hints, bestDeadwoodAfterDiscard };
