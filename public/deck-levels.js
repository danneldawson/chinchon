// One config for deck unlock levels (Dannel, Nov 29, 2026): classic is open to
// everyone, stained glass unlocks at level 1, birra at level 3. The server
// (unlockedDecksFor) and the browser (the "Unlocks at level N" labels) both read
// this file, so the number can never disagree between them.
(function (root) {
  const DECK_UNLOCK_LEVELS = Object.freeze({ classic: 0, 'stained-glass': 1, birra: 3 });
  // Card backs (Dannel, Dec 8, 2026): Dos esquinas for everyone, Horizonte Glow at level 4.
  // Dec 10, 2026 (Dannel): Negro (white on black) at level 5, Rosa (pink on black) at level 7.
  // Listed in the order the back toggle steps through them.
  const CARD_BACK_UNLOCK_LEVELS = Object.freeze({ 'dos-esquinas': 0, horizonte: 4, negro: 5, rosa: 7 });
  const CARD_BACKS = Object.keys(CARD_BACK_UNLOCK_LEVELS);
  function unlockedCardBacks(level) {
    const lv = Number(level) || 0;
    return CARD_BACKS.filter((id) => lv >= CARD_BACK_UNLOCK_LEVELS[id]);
  }
  // The back to show: the saved one if the player has reached its level,
  // otherwise everyone's back. 'alt' is the old saved value for Horizonte.
  function resolveCardBack(saved, level) {
    const id = saved === 'alt' ? 'horizonte' : saved;
    return unlockedCardBacks(level).includes(id) ? id : 'dos-esquinas';
  }
  // The next unlocked back after the current one, wrapping round.
  function nextCardBack(current, level) {
    const open = unlockedCardBacks(level);
    const i = open.indexOf(resolveCardBack(current, level));
    return open[(i + 1) % open.length];
  }
  // The lowest level above this one that unlocks another back, or 0 if none.
  function nextCardBackLevel(level) {
    const lv = Number(level) || 0;
    const ahead = CARD_BACKS.map((id) => CARD_BACK_UNLOCK_LEVELS[id]).filter((n) => n > lv);
    return ahead.length ? Math.min(...ahead) : 0;
  }
  const api = { DECK_UNLOCK_LEVELS, CARD_BACK_UNLOCK_LEVELS, CARD_BACKS, unlockedCardBacks, resolveCardBack, nextCardBack, nextCardBackLevel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof window !== 'undefined' ? window : this);
