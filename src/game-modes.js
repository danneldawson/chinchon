'use strict';

// Game modes (Dec 19, 2026). Classic is the family's current ruleset and the
// default for every existing room, snapshot without a mode field, and public
// lobby table. Minus 10 is the new variant: only a clean -10 close, no
// Chinchon instant win, out at 51, win at -50 or lower.

const CLASSIC = 'classic';
const MINUS10 = 'minus10';

const CLASSIC_ELIMINATION = 101;
const MINUS10_ELIMINATION = 51;
const MIN_SCORE = -50;

function normalize(mode) {
  return mode === MINUS10 ? MINUS10 : CLASSIC;
}

function isMinus10(mode) {
  return normalize(mode) === MINUS10;
}

function eliminationScore(mode) {
  return isMinus10(mode) ? MINUS10_ELIMINATION : CLASSIC_ELIMINATION;
}

// Classic: a Chinchon wins the match on the spot. Minus 10: it is a -10 close.
function chinchonWinsMatch(mode) {
  return !isMinus10(mode);
}

// Minus 10: only a 0-deadwood close is legal.
function closeRequiresClean(mode) {
  return isMinus10(mode);
}

// Minus 10: the Close button is always offered on the discard turn.
function closeAlwaysAvailable(mode) {
  return isMinus10(mode);
}

// Minus 10: a false-close hand stays face up until the next round.
function falseCloseUntilRoundEnd(mode) {
  return isMinus10(mode);
}

// Minus 10: reaching -50 or lower wins immediately.
function winsAtFloor(mode) {
  return isMinus10(mode);
}

function labels(mode) {
  return isMinus10(mode)
    ? { en: 'Minus 10', es: 'Menos 10' }
    : { en: 'Classic', es: 'Clasico' };
}

module.exports = {
  CLASSIC,
  MINUS10,
  CLASSIC_ELIMINATION,
  MINUS10_ELIMINATION,
  MIN_SCORE,
  normalize,
  isMinus10,
  eliminationScore,
  chinchonWinsMatch,
  closeRequiresClean,
  closeAlwaysAvailable,
  falseCloseUntilRoundEnd,
  winsAtFloor,
  labels,
};
