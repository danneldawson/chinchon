// One config for deck unlock levels (Dannel, Nov 29, 2026): classic is open to
// everyone, stained glass unlocks at level 1, birra at level 3. The server
// (unlockedDecksFor) and the browser (the "Unlocks at level N" labels) both read
// this file, so the number can never disagree between them.
(function (root) {
  const DECK_UNLOCK_LEVELS = Object.freeze({ classic: 0, 'stained-glass': 1, birra: 3 });
  if (typeof module !== 'undefined' && module.exports) module.exports = { DECK_UNLOCK_LEVELS };
  else root.DECK_UNLOCK_LEVELS = DECK_UNLOCK_LEVELS;
})(typeof window !== 'undefined' ? window : this);
