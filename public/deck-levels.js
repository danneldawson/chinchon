// The shop catalog (Dec 11, 2026, Dannel): one list of every deck, card back
// and table, read by the server (ownership checks) and the browser (labels,
// the back toggle, the shop). Levels no longer unlock anything; they are
// status only. An item with price 0 is free for everyone; anything else is
// bought with coins (1 coin is about $0.01). A future design is one new entry.
// (The file keeps its old name so the page and the tests load it as before.)
(function (root) {
  const CATALOG = Object.freeze([
    // Dec 28, 2026 (Dannel): Stained Glass is free and the default deck.
    // The original emblem deck stays free; its display name is Doce (id classic).
    { id: 'stained-glass', kind: 'deck', price: 0, en: 'Stained Glass', es: 'Vitral' },
    { id: 'classic', kind: 'deck', price: 0, en: 'Doce', es: 'Doce' },
    { id: 'hispania', kind: 'deck', price: 200, en: 'Hispania', es: 'Hispania' },
    { id: 'americana', kind: 'deck', price: 200, en: 'Americana', es: 'Americana' },
    { id: 'dos-esquinas', kind: 'back', price: 0, en: 'Dos esquinas', es: 'Dos esquinas' },
    { id: 'horizonte', kind: 'back', price: 100, en: 'Horizonte Glow', es: 'Horizonte Glow' },
    // Dec 13 ruling: only Classic, Dos esquinas and the blue table were free; Negro and Rosa cost coins (backs price). Since R58 (Dec 13, 2026): paid decks 200, every card back 100, every table 50. Dec 28, 2026: Stained Glass and Doce (classic) are free.
    { id: 'negro', kind: 'back', price: 100, en: 'Negro', es: 'Negro' },
    { id: 'rosa', kind: 'back', price: 100, en: 'Rosa', es: 'Rosa' },
    { id: 'blue', kind: 'table', price: 0, en: 'Blue felt', es: 'Paño azul' },
    { id: 'green-felt', kind: 'table', price: 50, en: 'Green felt', es: 'Paño verde' },
    { id: 'rainbow-felt', kind: 'table', price: 50, en: 'Rainbow felt', es: 'Paño arcoiris' },
    { id: 'oro-felt', kind: 'table', price: 50, en: 'Oro', es: 'Oro' },
    // Live Host (R54, Dec 13, 2026): a one-time unlock, owned for good. The host
    // may open private rooms of 3 to 7 and sit at the 7, 6 and 5 seat tables.
    { id: 'bigger-rooms', kind: 'unlock', price: 200, en: 'Host live tables of 5 to 7 players', es: 'Organiza mesas en vivo de 5 a 7 jugadores' },
    // Dec 14, 2026 (Dannel): solo is 1 bot for free; this one-time unlock lets
    // you pick 1 to 6 bots (R9 caps a table at 7 players). 300 coins, about $2.99.
    // Dec 16, 2026 (Dannel): renamed The Unpredictable Family (same id, owners keep it).
    { id: 'more-bots', kind: 'unlock', price: 300, en: 'The Unpredictable Family', es: 'La Familia Impredecible' },
    // Dec 19, 2026 (Dannel): Minus 10 and Chinchon are sold together as one
    // 300-coin Extras unlock. Classic stays free. Joiners play the host's mode.
    { id: 'game-modes', kind: 'unlock', price: 300, en: 'Extra Game Modes', es: 'Modos de Juego' },
    // R58 (Dec 13, 2026): no bundles for now. The Birra theme pack (pack-birra,
    // birra + horizonte + green-felt) is no longer sold; see RETIRED_PACKS.
    // Dec 28, 2026: the Birra deck itself is removed. Past ledger rows stay.
  ].map((x) => Object.freeze(x)));
  const BY_ID = {};
  CATALOG.forEach((x) => { BY_ID[x.id] = x; });
  const KINDS = ['deck', 'back', 'table'];
  // Bundles taken off sale (R58). Buying a bundle stored its items one by one,
  // but if an account ever holds a bundle id itself, it still counts as owning
  // the bundle's items, so nobody loses anything they paid for.
  // Birra is no longer a catalog deck (Dec 28, 2026). Pack expansion still
  // records the old birra id so a stored pack-birra row is not rewritten;
  // horizonte and green-felt remain usable.
  const RETIRED_PACKS = Object.freeze({ 'pack-birra': Object.freeze(['birra', 'horizonte', 'green-felt']) });
  function expandOwned(owned) {
    const out = [];
    for (const id of Array.isArray(owned) ? owned : []) {
      if (!out.includes(id)) out.push(id);
      const items = Object.prototype.hasOwnProperty.call(RETIRED_PACKS, id) ? RETIRED_PACKS[id] : [];
      for (const i of items) if (!out.includes(i)) out.push(i);
    }
    return out;
  }
  const DEFAULTS = Object.freeze({ deck: 'stained-glass', back: 'dos-esquinas', table: 'blue' });

  function item(id) { return Object.prototype.hasOwnProperty.call(BY_ID, id) ? BY_ID[id] : null; }
  function itemsOfKind(kind) { return CATALOG.filter((x) => x.kind === kind); }
  function freeItems(kind) { return itemsOfKind(kind).filter((x) => x.price === 0).map((x) => x.id); }
  // The ids of one kind a player may use: free ones, owned ones, or all of
  // them for a full-access (tester) account. Catalog order.
  function openItems(kind, owned, full) {
    const have = new Set(expandOwned(owned));
    return itemsOfKind(kind).filter((x) => full || x.price === 0 || have.has(x.id)).map((x) => x.id);
  }
  function isOpen(id, owned, full) {
    const x = item(id);
    return !!x && x.kind !== 'pack' && openItems(x.kind, owned, full).includes(id);
  }
  // Price of a pack for this player: the pack price, but never more than the
  // items still missing would cost one by one. 0 means nothing left to buy.
  function packPrice(id, owned) {
    const p = item(id);
    if (!p || p.kind !== 'pack') return 0;
    const have = new Set(expandOwned(owned));
    const missing = p.items.filter((i) => !have.has(i));
    if (!missing.length) return 0;
    return Math.min(p.price, missing.reduce((s, i) => s + (item(i) ? item(i).price : 0), 0));
  }
  // Rough real-money value shown next to a coin price (1 coin is about $0.01).
  function dollars(coins) { return '$' + (Math.max(0, Number(coins) || 0) / 100).toFixed(2); }

  // Card backs. 'alt' is the old saved value for Horizonte.
  const CARD_BACKS = itemsOfKind('back').map((x) => x.id);
  function unlockedCardBacks(owned, full) { return openItems('back', owned, full); }
  function unlockedDecks(owned, full) { return openItems('deck', owned, full); }
  function resolveCardBack(saved, open) {
    const id = saved === 'alt' ? 'horizonte' : saved;
    return Array.isArray(open) && open.includes(id) ? id : DEFAULTS.back;
  }
  function nextCardBack(current, open) {
    const list = Array.isArray(open) && open.length ? open : [DEFAULTS.back];
    const i = list.indexOf(resolveCardBack(current, list));
    return list[(i + 1) % list.length];
  }
  function resolveTable(saved, open) {
    return Array.isArray(open) && open.includes(saved) ? saved : DEFAULTS.table;
  }

  const api = {
    CATALOG, KINDS, DEFAULTS, CARD_BACKS, RETIRED_PACKS, expandOwned, item, itemsOfKind, freeItems, openItems, isOpen, packPrice, dollars,
    unlockedCardBacks, unlockedDecks, resolveCardBack, nextCardBack, resolveTable,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChinchonShop = api;
})(typeof window !== 'undefined' ? window : this);
