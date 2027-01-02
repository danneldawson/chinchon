'use strict';

// Game modes (Dec 19, 2026). Classic is the family's current ruleset and the
// default for every existing room, snapshot without a mode field, and public
// lobby table. Minus 10: only a clean -10 close, no Chinchon instant win, out
// at 51, win at -50 or lower. Chinchon: only a 7-card Chinchon close, which
// scores 0 and does not win the match; out at 76.
// One Killer Round (Dec 25, 2026): one round, only a 7-card Chinchon closes,
// and that close wins the match on the spot.
// Smoking Break (Dec 25, 2026; 30s clock Dec 27; 17s clock Dec 29): Classic
// close, Chinchon, and lay-off rules, with two turbo twists: out at 51, and a
// 17-second clock on each human draw or discard. The clock starts when it is
// that player's turn to act.

const CLASSIC = 'classic';
const MINUS10 = 'minus10';
const CHINCHON = 'chinchon';
const ONE_KILLER_ROUND = 'oneKillerRound';
const SMOKING_BREAK = 'smokingBreak';
const POKER = 'poker';

const CLASSIC_ELIMINATION = 101;
const MINUS10_ELIMINATION = 51;
const CHINCHON_ELIMINATION = 76;
const SMOKING_BREAK_ELIMINATION = 51;
const MIN_SCORE = -50;
const TURN_CLOCK_MS = 17000;
const TURN_SECONDS = 17;
// Hold the clock until the acting player's client is ready (bots finished
// replaying, deal/shuffle done) or this fallback elapses, so AFK still times out.
const TURN_CLOCK_HOLD_MS = 15000;

function normalize(mode) {
  if (mode === MINUS10) return MINUS10;
  if (mode === CHINCHON) return CHINCHON;
  if (mode === ONE_KILLER_ROUND) return ONE_KILLER_ROUND;
  if (mode === SMOKING_BREAK) return SMOKING_BREAK;
  if (mode === POKER) return POKER;
  return CLASSIC;
}

function isMinus10(mode) {
  return normalize(mode) === MINUS10;
}

function isChinchonMode(mode) {
  return normalize(mode) === CHINCHON;
}

function isOneKillerRound(mode) {
  return normalize(mode) === ONE_KILLER_ROUND;
}

function isSmokingBreak(mode) {
  return normalize(mode) === SMOKING_BREAK;
}

function isPoker(mode) {
  return normalize(mode) === POKER;
}

// Chinchon mode and One Killer Round share the 7-card close gate.
function needsChinchonClose(mode) {
  return isChinchonMode(mode) || isOneKillerRound(mode);
}

function eliminationScore(mode) {
  if (isMinus10(mode)) return MINUS10_ELIMINATION;
  if (isChinchonMode(mode)) return CHINCHON_ELIMINATION;
  if (isSmokingBreak(mode)) return SMOKING_BREAK_ELIMINATION;
  return CLASSIC_ELIMINATION;
}

// Chinchon mode: if the last two active players both go out on the same
// round with the same total, they play one sudden-death round.
function lastTwoTiebreak(mode) {
  return isChinchonMode(mode);
}

// Classic, Smoking Break, and One Killer Round: a Chinchon wins the match
// on the spot. Minus 10: it is a -10 close. Chinchon mode: it scores 0
// and play continues.
function chinchonWinsMatch(mode) {
  const m = normalize(mode);
  return m === CLASSIC || m === SMOKING_BREAK || m === ONE_KILLER_ROUND;
}

// Round score for a declared 7-card Chinchon close.
function chinchonCloseScore(mode) {
  if (isMinus10(mode)) return -10;
  return 0;
}

// Score for a closer with nothing left over.
function cleanCloseScore(mode) {
  return needsChinchonClose(mode) ? 0 : -10;
}

// Minus 10: only a 0-deadwood close is legal.
function closeRequiresClean(mode) {
  return isMinus10(mode);
}

// Chinchon mode and One Killer Round: only a 7-card Chinchon close is legal.
function closeRequiresChinchon(mode) {
  return needsChinchonClose(mode);
}

// Minus 10, Chinchon, and One Killer Round: the Close button is always offered.
function closeAlwaysAvailable(mode) {
  return isMinus10(mode) || needsChinchonClose(mode);
}

// Minus 10, Chinchon, and One Killer Round: a false-close hand stays face up
// until the next round.
function falseCloseUntilRoundEnd(mode) {
  return isMinus10(mode) || needsChinchonClose(mode);
}

// A bad confirm after Close is a false close, not a 400, in these modes.
function falseCloseOnBadConfirm(mode) {
  return closeAlwaysAvailable(mode);
}

// Minus 10: reaching -50 or lower wins immediately.
function winsAtFloor(mode) {
  return isMinus10(mode);
}

// Classic, Minus 10, and Smoking Break keep lay-offs onto open melds. A -10
// close still locks the closer's melds (R42). Chinchon mode and One Killer
// Round: lay own melds only, no lay-offs onto anyone's melds.
function allowLayoffs(mode) {
  return !needsChinchonClose(mode);
}

// Classic, Minus 10, and Smoking Break keep two lay-off rounds so leftover
// cards can still fit after others lay. Chinchon mode never allows lay-offs,
// so one round is enough: lay your melds and count. One Killer Round ends
// on the close. A 2-player hand is capped at one pass in layoff-interactive
// (Dec 28, 2026): there is no other opponent left to extend the table.
function layoffTurns(mode) {
  return allowLayoffs(mode) ? 2 : 1;
}

// Smoking Break: each human draw or discard has a 17-second clock that
// starts when it is that player's turn.
function hasTurnClock(mode) {
  return isSmokingBreak(mode);
}

// One map drives labels and the inline picker explanation. A new mode
// only needs an entry here to show up in catalog() and descriptions().
const MODE_COPY = Object.freeze({
  [CLASSIC]: {
    labels: { en: 'Classic', es: 'Clasico' },
    rulesHeadings: { en: 'Classic Mode', es: 'Modo Clasico:', publicEn: 'Classic Mode', publicEs: 'Modo Clásico' },
    descriptions: {
      en: 'Standard family rules — close at leftover ≤ 5, clean close −10, Chinchón wins the match, out at 101.',
      es: 'Reglas familiares estandar: cierra con sobrante ≤ 5, cierre limpio −10, el Chinchon gana la partida, fuera a 101.',
    },
  },
  [MINUS10]: {
    labels: { en: 'Minus 10', es: 'Menos 10' },
    rulesHeadings: { en: 'Minus 10 Mode', es: 'Modo Menos 10:', publicEn: 'Minus 10 Mode', publicEs: 'Modo Menos 10' },
    descriptions: {
      en: 'Clean −10 closes only, out at 51, reach −50 to win; bad close exposes your hand.',
      es: 'Solo cierres limpios −10, fuera a 51, llega a −50 para ganar; un cierre malo muestra tu mano.',
    },
  },
  [CHINCHON]: {
    labels: { en: 'Chinchon', es: 'Chinchon' },
    rulesHeadings: { en: 'Chinchon Mode', es: 'Modo Chinchon:', publicEn: 'Chinchón Mode', publicEs: 'Modo Chinchón' },
    descriptions: {
      en: '7-card Chinchón closes only (scores 0, no lay-offs), out at 76; bad close exposes your hand.',
      es: 'Solo cierres de Chinchon de 7 cartas (suma 0, sin pegar cartas), fuera a 76; un cierre malo muestra tu mano.',
    },
  },
  [ONE_KILLER_ROUND]: {
    labels: { en: 'One Killer Round', es: 'Ronda Mortal' },
    rulesHeadings: { en: 'One Killer Round', es: 'Modo Ronda Mortal:', publicEn: 'One Killer Round', publicEs: 'Modo Ronda Mortal' },
    descriptions: {
      en: '1 round. Only a 7-card Chinchón closes. Winner takes 250 XP; everyone else gets 0. Premier Pass to host; anyone can join by invite or Quick Play.',
      es: '1 ronda. Solo cierra un Chinchon de 7 cartas. Quien gana se lleva 250 XP; el resto 0. Hace falta el Pase Premier para organizar; cualquiera puede unirse por invitacion o Partida rapida.',
    },
    rulesSummary: {
      en: '1 round. Only a 7-card Chinchón closes. Winner takes 250 XP; everyone else gets 0. Premier Pass to host; anyone can join by invite or Quick Play.',
      es: '1 ronda. Solo cierra un Chinchon de 7 cartas. Quien gana se lleva 250 XP; el resto 0. Hace falta el Pase Premier para organizar; cualquiera puede unirse por invitacion o Partida rapida.',
      publicEn: '1 round. Only a 7-card Chinchón closes. Winner takes 250 XP; everyone else gets 0. Premier Pass to host; anyone can join by invite or Quick Play.',
      publicEs: '1 ronda. Solo cierra un Chinchón de 7 cartas. Quien gana se lleva 250 XP; el resto 0. Hace falta el Pase Premier para organizar; cualquiera puede unirse por invitación o Partida rápida.',
    },
  },
  [SMOKING_BREAK]: {
    labels: { en: 'Smoking Break', es: 'Pausa de Cigarro' },
    rulesHeadings: { en: 'Smoking Break Mode', es: 'Modo Pausa de Cigarro:', publicEn: 'Smoking Break Mode', publicEs: 'Modo Pausa de Cigarro' },
    descriptions: {
      en: 'Classic rules with a 17-second turn clock that starts on your turn, out at 51 — fast-paced turns.',
      es: 'Reglas clásicas con reloj de 17 segundos por turno que empieza en tu turno, fuera a 51 — turnos de ritmo rápido.',
    },
    rulesSummary: {
      en: 'Classic rules with a 17-second turn clock that starts when it is your turn (auto-plays on timeout), out at 51 — fast-paced turns. Premier Pass to host; anyone can join by invite or Quick Play.',
      es: 'Reglas clásicas con reloj de 17 segundos por turno que empieza cuando es tu turno (juega solo al acabarse el tiempo), fuera a 51 — turnos de ritmo rápido. Hace falta el Pase Premier para organizar; cualquiera puede unirse por invitación o Partida rápida.',
      publicEn: 'Classic rules with a 17-second turn clock that starts when it is your turn (auto-plays on timeout), out at 51 — fast-paced turns. Premier Pass to host; anyone can join by invite or Quick Play.',
      publicEs: 'Reglas clásicas con reloj de 17 segundos por turno que empieza cuando es tu turno (juega solo al acabarse el tiempo), fuera a 51 — turnos de ritmo rápido. Hace falta el Pase Premier para organizar; cualquiera puede unirse por invitación o Partida rápida.',
    },
  },
  [POKER]: {
    labels: { en: 'Chin-Poquer', es: 'Chin-Poquer' },
    rulesHeadings: { en: 'Chin-Poquer', es: 'Chin-Poquer:', publicEn: 'Chin-Poquer', publicEs: 'Chin-Poquer' },
    descriptions: {
      en: '5-hand ticket run: 1,000 chips, ante 50, opening bets, one mid-hand raise, lowest leftover wins the pot. 3 free tickets a day.',
      es: 'Carrera de 5 manos con ticket: 1.000 fichas, ante 50, apuestas de apertura, una subida a mitad de mano, el sobrante mas bajo gana el bote. 3 tickets gratis al dia.',
    },
    rulesSummary: {
      en: 'Chin-Poquer is a 5-hand ticket run. Every player starts with 1,000 play chips (never Coins). Each hand antes 50, then an opening bet, then normal Chinchón turns with one mid-hand raise. Each player holds 5 cards. A legal close is a showdown: lowest leftover wins the pot; a 5-card same-suit run beats any other close. Free for signed-up accounts: 3 tickets a day.',
      es: 'Chin-Poquer es una carrera de 5 manos con ticket. Cada jugador empieza con 1.000 fichas de juego (nunca monedas). Cada mano pone un ante de 50, luego una apuesta de apertura y turnos normales de Chinchon con una subida a mitad de mano. Cada jugador tiene 5 cartas. Un cierre legal es el showdown: el sobrante mas bajo gana el bote; una escalera de 5 cartas del mismo palo gana a cualquier otro cierre. Gratis para cuentas registradas: 3 tickets al dia.',
      publicEn: 'Chin-Poquer is a 5-hand ticket run. Every player starts with 1,000 play chips (never Coins). Each hand antes 50, then an opening bet, then normal Chinchón turns with one mid-hand raise. Each player holds 5 cards. A legal close is a showdown: lowest leftover wins the pot; a 5-card same-suit run beats any other close. Free for signed-up accounts: 3 tickets a day.',
      publicEs: 'Chin-Poquer es una carrera de 5 manos con ticket. Cada jugador empieza con 1.000 fichas de juego (nunca monedas). Cada mano pone un ante de 50, luego una apuesta de apertura y turnos normales de Chinchón con una subida a mitad de mano. Cada jugador tiene 5 cartas. Un cierre legal es el showdown: el sobrante más bajo gana el bote; una escalera de 5 cartas del mismo palo gana a cualquier otro cierre. Gratis para cuentas registradas: 3 tickets al día.',
    },
  },
});

function modeIds() {
  return Object.keys(MODE_COPY);
}

function labels(mode) {
  const row = MODE_COPY[normalize(mode)] || MODE_COPY[CLASSIC];
  return { en: row.labels.en, es: row.labels.es };
}

function descriptions(mode) {
  const row = MODE_COPY[normalize(mode)] || MODE_COPY[CLASSIC];
  return { en: row.descriptions.en, es: row.descriptions.es };
}

function rulesHeadings(mode) {
  const row = MODE_COPY[normalize(mode)] || MODE_COPY[CLASSIC];
  return row.rulesHeadings || {
    en: `${row.labels.en} Mode`,
    es: `Modo ${row.labels.es}:`,
    publicEn: `${row.labels.en} Mode`,
    publicEs: `Modo ${row.labels.es}`,
  };
}

function rulesSummary(mode) {
  const row = MODE_COPY[normalize(mode)] || MODE_COPY[CLASSIC];
  if (row.rulesSummary) return { ...row.rulesSummary };
  const d = descriptions(mode);
  return { en: d.en, es: d.es, publicEn: d.en, publicEs: d.es };
}

function catalog() {
  return modeIds().map((id) => ({
    id,
    labels: labels(id),
    descriptions: descriptions(id),
    rulesHeadings: rulesHeadings(id),
    rulesSummary: rulesSummary(id),
    eliminationScore: eliminationScore(id),
    turnSeconds: hasTurnClock(id) ? TURN_SECONDS : null,
    needsPass: id === SMOKING_BREAK || id === ONE_KILLER_ROUND,
    needsUnlock: id === MINUS10 || id === CHINCHON,
    freeAccount: id === POKER,
  }));
}

// Extra Rules cards for modes that are in the catalog but not yet written
// into a page's static rules list (so a later mode slots in automatically).
function extraRulesCards(existingHeadings, { publicPage = false, lang = 'en' } = {}) {
  const have = new Set((existingHeadings || []).map((h) => String(h)));
  const out = [];
  for (const id of modeIds()) {
    const heads = rulesHeadings(id);
    const heading = publicPage
      ? (lang === 'es' ? heads.publicEs : heads.publicEn)
      : (lang === 'es' ? heads.es : heads.en);
    if (have.has(heading) || have.has(heads.en) || have.has(heads.es) || have.has(heads.publicEn) || have.has(heads.publicEs)) continue;
    const sum = rulesSummary(id);
    const body = publicPage
      ? (lang === 'es' ? (sum.publicEs || sum.es) : (sum.publicEn || sum.en))
      : (lang === 'es' ? sum.es : sum.en);
    const title = lang === 'es' ? (publicPage ? 'Reglas' : 'Reglas:') : 'Rules';
    out.push({ id, mode: heading, sections: [{ title, body }] });
  }
  return out;
}

module.exports = {
  CLASSIC,
  MINUS10,
  CHINCHON,
  ONE_KILLER_ROUND,
  SMOKING_BREAK,
  POKER,
  CLASSIC_ELIMINATION,
  MINUS10_ELIMINATION,
  CHINCHON_ELIMINATION,
  SMOKING_BREAK_ELIMINATION,
  MIN_SCORE,
  TURN_CLOCK_MS,
  TURN_SECONDS,
  TURN_CLOCK_HOLD_MS,
  normalize,
  isMinus10,
  isChinchonMode,
  isOneKillerRound,
  isSmokingBreak,
  isPoker,
  needsChinchonClose,
  eliminationScore,
  lastTwoTiebreak,
  chinchonWinsMatch,
  chinchonCloseScore,
  cleanCloseScore,
  closeRequiresClean,
  closeRequiresChinchon,
  closeAlwaysAvailable,
  falseCloseUntilRoundEnd,
  falseCloseOnBadConfirm,
  winsAtFloor,
  allowLayoffs,
  layoffTurns,
  hasTurnClock,
  isPokerMode: isPoker,
  MODE_COPY,
  modeIds,
  labels,
  descriptions,
  rulesHeadings,
  rulesSummary,
  catalog,
  extraRulesCards,
};
