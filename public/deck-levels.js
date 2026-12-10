// One config for which decks and card backs are open. The server
// (unlockedDecksFor) and the browser (labels, back toggle) both read this
// file, so they can never disagree.
(function (root) {
  // Dec 10, 2026 (Dannel): everything except the Classic deck and the Dos
  // esquinas back is locked for everyone until the coin shop opens, when they
  // will be bought with coins rather than unlocked by level. null = locked.
  // A full-access account (the owner, who tests the game) has everything open.
  const DECK_UNLOCK_LEVELS = Object.freeze({ classic: 0, 'stained-glass': null, birra: null });
  // Listed in the order the back toggle steps through them.
  const CARD_BACK_UNLOCK_LEVELS = Object.freeze({ 'dos-esquinas': 0, horizonte: null, negro: null, rosa: null });
  const CARD_BACKS = Object.keys(CARD_BACK_UNLOCK_LEVELS);
  function isOpen(table, id, level, full) {
    if (!(id in table)) return false;
    if (full) return true;
    const need = table[id];
    return need !== null && (Number(level) || 0) >= need;
  }
  function unlockedDecks(level, full) {
    return Object.keys(DECK_UNLOCK_LEVELS).filter((id) => isOpen(DECK_UNLOCK_LEVELS, id, level, full));
  }
  function unlockedCardBacks(level, full) {
    return CARD_BACKS.filter((id) => isOpen(CARD_BACK_UNLOCK_LEVELS, id, level, full));
  }
  // The back to show: the saved one if it is open to this player, otherwise
  // everyone's back. 'alt' is the old saved value for Horizonte.
  function resolveCardBack(saved, level, full) {
    const id = saved === 'alt' ? 'horizonte' : saved;
    return unlockedCardBacks(level, full).includes(id) ? id : 'dos-esquinas';
  }
  // The next open back after the current one, wrapping round.
  function nextCardBack(current, level, full) {
    const open = unlockedCardBacks(level, full);
    const i = open.indexOf(resolveCardBack(current, level, full));
    return open[(i + 1) % open.length];
  }
  const api = { DECK_UNLOCK_LEVELS, CARD_BACK_UNLOCK_LEVELS, CARD_BACKS, unlockedDecks, unlockedCardBacks, resolveCardBack, nextCardBack };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof window !== 'undefined' ? window : this);
