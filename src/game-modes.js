'use strict';

// Game modes (Dec 19, 2026). Classic is the family's current ruleset and the
// default for every existing room, snapshot without a mode field, and public
// lobby table. Minus 10: only a clean -10 close, no Chinchon instant win, out
// at 51, win at -50 or lower. Chinchon: only a 7-card Chinchon close, which
// scores 0 and does not win the match; out at 76.
// One Killer Round (Dec 25, 2026): one round, only a 7-card Chinchon closes,
// and that close wins the match on the spot.

const CLASSIC = 'classic';
const MINUS10 = 'minus10';
const CHINCHON = 'chinchon';
const ONE_KILLER_ROUND = 'oneKillerRound';

const CLASSIC_ELIMINATION = 101;
const MINUS10_ELIMINATION = 51;
const CHINCHON_ELIMINATION = 76;
const MIN_SCORE = -50;

function normalize(mode) {
  if (mode === MINUS10) return MINUS10;
  if (mode === CHINCHON) return CHINCHON;
  if (mode === ONE_KILLER_ROUND) return ONE_KILLER_ROUND;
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

// Chinchon mode and One Killer Round share the 7-card close gate.
function needsChinchonClose(mode) {
  return isChinchonMode(mode) || isOneKillerRound(mode);
}

function eliminationScore(mode) {
  if (isMinus10(mode)) return MINUS10_ELIMINATION;
  if (isChinchonMode(mode)) return CHINCHON_ELIMINATION;
  return CLASSIC_ELIMINATION;
}

// Chinchon mode: if the last two active players both go out on the same
// round with the same total, they play one sudden-death round.
function lastTwoTiebreak(mode) {
  return isChinchonMode(mode);
}

// Classic and One Killer Round: a Chinchon wins the match on the spot.
// Minus 10: it is a -10 close. Chinchon mode: it scores 0 and play continues.
function chinchonWinsMatch(mode) {
  return normalize(mode) === CLASSIC || isOneKillerRound(mode);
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

// Classic and Minus 10 keep lay-offs onto open melds. A -10 close still
// locks the closer's melds (R42). Chinchon mode and One Killer Round: lay
// own melds only, no lay-offs onto anyone's melds.
function allowLayoffs(mode) {
  return !needsChinchonClose(mode);
}

// Classic and Minus 10 keep two lay-off rounds so leftover cards can still
// fit after others lay. Chinchon mode never allows lay-offs, so one round
// is enough: lay your melds and count. One Killer Round ends on the close.
function layoffTurns(mode) {
  return allowLayoffs(mode) ? 2 : 1;
}

function labels(mode) {
  if (isMinus10(mode)) return { en: 'Minus 10', es: 'Menos 10' };
  if (isChinchonMode(mode)) return { en: 'Chinchon', es: 'Chinchon' };
  if (isOneKillerRound(mode)) return { en: 'One Killer Round', es: 'Ronda Mortal' };
  return { en: 'Classic', es: 'Clasico' };
}

function descriptions(mode) {
  if (isOneKillerRound(mode)) {
    return {
      en: '1 round. Only a 7-card Chinchon closes. Winner takes 250 XP; everyone else gets 0.',
      es: '1 ronda. Solo cierra un Chinchon de 7 cartas. Quien gana se lleva 250 XP; el resto 0.',
    };
  }
  return { en: '', es: '' };
}

module.exports = {
  CLASSIC,
  MINUS10,
  CHINCHON,
  ONE_KILLER_ROUND,
  CLASSIC_ELIMINATION,
  MINUS10_ELIMINATION,
  CHINCHON_ELIMINATION,
  MIN_SCORE,
  normalize,
  isMinus10,
  isChinchonMode,
  isOneKillerRound,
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
  labels,
  descriptions,
};
