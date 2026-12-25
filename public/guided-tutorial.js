'use strict';

// Guided tutorial screen (Dec 13, 2026, Dannel): three short scripted lessons
// opened by the Rules screen's tutorial button. The server runs each lesson on
// the real rules engine (src/guided-tutorial.js, /api/guided/*); this file
// only draws it, lights up the next thing to tap and shows the coach's words
// in the game's language. Self-contained: its own panel (#guided), its own
// stylesheet (guided-tutorial.css). It borrows renderCardEl, lang and
// goToLobby from app.js. Solo and private: no room, no lobby entry, no XP.

(function () {
  const G = { id: null, view: null, sel: new Set(), throwId: null, hint: null, busy: false, bot: null, exitTimer: null, botTimer: null, sfxKey: null, meldCount: 0, closeWasReady: false };
  const el = (id) => document.getElementById(id);

  function curLang() { try { return lang === 'es' ? 'es' : 'en'; } catch (_) { return 'en'; } }
  function cardName(key) {
    const m = /^(\d+)-(\w+)$/.exec(String(key || ''));
    return m ? m[1] + ' de ' + m[2] : String(key || '');
  }
  function tr(key, vars) {
    const T = window.GUIDED_TEXT || { en: {}, es: {} };
    let s = (T[curLang()] && T[curLang()][key]) || T.en[key] || key;
    const v = vars || {};
    return s.replace(/\{(\w+)\}/g, (_, k) => {
      if (v[k] == null) return '';
      if (k === 'card' || k === 'suggest') return cardName(v[k]);
      if (k === 'score') return Number(v[k]) > 0 ? '+' + v[k] : String(v[k]);
      return String(v[k]);
    });
  }

  async function post(path, body) {
    try {
      const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return await r.json();
    } catch (_) { return { error: 'network' }; }
  }

  function resetLocal() { G.sel.clear(); G.throwId = null; }

  function playSfx(name) {
    try {
      if (window.GuidedSounds && typeof window.GuidedSounds.play === 'function') window.GuidedSounds.play(name);
    } catch (_) { /* missing audio must never break the tutorial */ }
  }

  function noteSfx(prev, next, actionOk) {
    if (!next) return;
    const rec = next.recommend || {};
    const hintKey = [next.lesson, next.phase, next.turn, rec.kind, rec.from, rec.cardId].join(':');
    if ((next.phase === 'draw' || next.phase === 'discard' || next.phase === 'canClose') && hintKey !== G.sfxKey) {
      G.sfxKey = hintKey;
      playSfx('guided_hint');
    }
    const meldsNow = (next.groups && next.groups.length) || 0;
    if (actionOk && meldsNow > G.meldCount) playSfx('guided_meld');
    G.meldCount = meldsNow;
    if (next.closeReady && !G.closeWasReady) playSfx('guided_close_ready');
    G.closeWasReady = !!next.closeReady;
    if (next.phase === 'won' && (!prev || prev.phase !== 'won')) playSfx('guided_win');
    if (next.phase === 'intro' || next.lesson !== (prev && prev.lesson)) {
      if (next.phase === 'intro') { G.meldCount = 0; G.closeWasReady = false; }
    }
  }

  async function open(lesson) {
    const r = await post('/api/guided/new', { lesson: lesson || 0 });
    if (!r || !r.id) return false;
    G.id = r.id; G.view = r.view; G.hint = null; resetLocal();
    G.sfxKey = null; G.meldCount = 0; G.closeWasReady = false;
    noteSfx(null, G.view, true);
    render();
    return true;
  }

  // from: 'landing' when opened on the first screen. Then, if the player has
  // not joined the lobby yet, leaving goes back to that first screen rather
  // than into a lobby they are not in.
  async function start(from) {
    G.from = from === 'landing' ? 'landing' : 'rules';
    clearTimeout(G.exitTimer); clearTimeout(G.botTimer);
    const rules = el('gameplay'); if (rules) rules.classList.add('hidden');
    const guided = el('guided');
    // Hold the tutorial view until the first lesson is hydrated, so the empty
    // yellow coach pill and the unlabeled Skip button never flash.
    G.view = null; G.hint = null; G.bot = null;
    if (guided) {
      guided.classList.add('gt-pending');
      guided.classList.remove('gt-ready');
    }
    const leave = el('gt-exit');
    if (leave) leave.textContent = tr('skip');
    const ok = await open(0);
    if (!ok) { G.hint = { key: 'notNow' }; }
    if (guided) {
      guided.classList.remove('hidden');
      guided.classList.remove('gt-pending');
      guided.classList.add('gt-ready');
    }
    document.documentElement.classList.add('guided-open');
    render();
  }

  function exit() {
    clearTimeout(G.exitTimer); clearTimeout(G.botTimer);
    el('guided').classList.add('hidden');
    el('guided').classList.remove('gt-ready', 'gt-pending');
    document.documentElement.classList.remove('guided-open');
    G.id = null; G.view = null; G.bot = null; resetLocal();
    let inLobby = false;
    try { inLobby = !!(state.lobbyToken || (typeof loadLobby === 'function' && (loadLobby() || {}).token)); } catch (_) { inLobby = false; }
    if (G.from === 'landing' && !inLobby) {
      if (typeof show === 'function') show(el('globby'));
      el('lobby-enter').classList.remove('hidden');
      el('lobby-main').classList.add('hidden');
      return;
    }
    if (typeof goToLobby === 'function') goToLobby();
  }

  async function act(action) {
    if (G.busy || !G.id || G.bot) return;
    G.busy = true;
    const thrown = action.type === 'discard' && G.view ? G.view.hand.find((x) => x.id === action.cardId) : null;
    try {
      let r = await post('/api/guided/act', { id: G.id, action });
      if (r && r.gone) { await open(G.view ? G.view.lesson : 0); return; }
      if (!r || !r.view) return;
      const prev = G.view;
      const lessonChanged = !G.view || r.view.lesson !== G.view.lesson || r.view.phase !== G.view.phase;
      G.view = r.view;
      G.hint = r.ok ? null : (r.hint || null);
      if (r.ok) noteSfx(prev, r.view, true);
      if (r.ok && (lessonChanged || action.type === 'meld' || action.type === 'unmeld')) resetLocal();
      if (r.botMove) {
        // Grisel's turn: a short pause so the player sees her move.
        G.bot = { card: r.botMove.discarded, mine: thrown };
        render();
        G.botTimer = setTimeout(() => { G.bot = { card: r.botMove.discarded, mine: thrown, done: true }; render(); G.botTimer = setTimeout(() => { G.bot = null; render(); }, 700); }, 900);
      }
      if (r.view.phase === 'finished') {
        clearTimeout(G.exitTimer);
        G.exitTimer = setTimeout(exit, 7000);
      }
    } finally {
      G.busy = false;
      render();
    }
  }

  function isTarget(target, id) { return !!(target && target.cards && target.cards.includes(id)); }

  function looseCards(v) {
    const used = new Set(v.groups.flat());
    return v.hand.filter((c) => !used.has(c.id));
  }

  function onCard(c) {
    const v = G.view;
    if (!v || G.bot) return;
    if (v.phase === 'discard' || v.phase === 'canClose') return act({ type: 'discard', cardId: c.id });
    if (v.phase === 'draw') { G.hint = { key: 'drawFirst' }; return render(); }
    if (v.phase !== 'arrange') return;
    const loose = looseCards(v);
    if (loose.length <= 2) {
      // All melds are down: a tap picks the card to throw.
      G.throwId = G.throwId === c.id ? null : c.id;
    } else if (G.sel.has(c.id)) G.sel.delete(c.id);
    else G.sel.add(c.id);
    G.hint = null;
    render();
  }

  function button(label, cls, onClick, glow) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls + (glow ? ' gt-glow' : '');
    b.textContent = label;
    b.onclick = onClick;
    return b;
  }

  function cardEl(c, opts) {
    const node = typeof renderCardEl === 'function' ? renderCardEl(c, opts) : document.createElement('div');
    if (typeof renderCardEl !== 'function') { node.className = 'card'; node.textContent = c.rank + ' ' + c.suit; }
    return node;
  }

  function render() {
    const v = G.view;
    const root = el('guided');
    if (!root || root.classList.contains('hidden')) return;
    el('gt-exit').textContent = tr('skip');
    const title = el('gt-title');
    const coachBox = el('gt-coach');
    const hand = el('gt-hand');
    const actions = el('gt-actions');
    const melds = el('gt-melds');
    const done = el('gt-done');
    if (!v) {
      title.textContent = '';
      coachBox.textContent = G.hint ? tr(G.hint.key) : '';
      coachBox.classList.toggle('hidden', !coachBox.textContent);
      return;
    }
    coachBox.classList.remove('hidden');
    const c = v.coach || {};
    const target = c.target;
    const rec = v.recommend || {};
    const finished = v.phase === 'finished';
    root.classList.toggle('gt-finished', finished);
    done.classList.toggle('hidden', !finished);
    title.textContent = finished ? '' : tr('L' + (v.lesson + 1) + '.title');
    coachBox.classList.toggle('hidden', finished);
    el('gt-exit').classList.toggle('hidden', finished);
    el('gt-progress').innerHTML = Array.from({ length: v.lessonCount }, (_, i) => '<span class="gt-dot' + (i < v.lesson || finished ? ' done' : i === v.lesson ? ' now' : '') + '"></span>').join('');

    // Opponent
    el('gt-bot-name').textContent = 'Grisel';
    const fan = el('gt-bot-fan');
    if (fan.childElementCount !== v.bot.cardCount) {
      fan.innerHTML = '';
      for (let i = 0; i < v.bot.cardCount; i++) { const b = document.createElement('span'); b.className = 'mini-back'; b.style.left = (i * 7) + 'px'; fan.appendChild(b); }
    }
    el('gt-bot-status').textContent = G.bot ? (G.bot.done ? tr('botThrew', { card: G.bot.card.rank + '-' + G.bot.card.suit }) : tr('botThinking')) : '';
    el('gt-bot').classList.toggle('thinking', !!G.bot && !G.bot.done);

    // Piles
    const stock = el('gt-stock');
    const discard = el('gt-discard');
    el('gt-stock-label').textContent = tr('stock');
    el('gt-discard-label').textContent = tr('discardPile');
    const canDraw = v.phase === 'draw' && !G.bot;
    stock.classList.toggle('tappable', canDraw);
    discard.classList.toggle('tappable', canDraw && !!v.discardTop);
    const drawFrom = rec.kind === 'draw' ? rec.from : target;
    stock.classList.toggle('gt-glow', canDraw && drawFrom === 'stock');
    discard.classList.toggle('gt-glow', canDraw && drawFrom === 'discard');
    stock.classList.toggle('gt-wobble', canDraw && drawFrom === 'stock');
    discard.classList.toggle('gt-wobble', canDraw && drawFrom === 'discard');
    const slot = el('gt-discard-card');
    slot.innerHTML = '';
    // While Grisel's move is shown, her card is the top of the pile.
    const topCard = G.bot && !G.bot.done && G.bot.mine ? G.bot.mine : v.discardTop;
    if (topCard) {
      const top = cardEl(topCard, {});
      top.classList.remove('disabled');
      if (G.bot && G.bot.done) top.classList.add('gt-land');
      slot.appendChild(top);
    }

    // Melds on the felt (arrange and won)
    melds.innerHTML = '';
    const byId = new Map(v.hand.map((x) => [x.id, x]));
    const showGroups = v.phase === 'won' && v.result ? v.result.melds : v.groups;
    showGroups.forEach((g, i) => {
      const m = document.createElement('div');
      m.className = 'gt-meld' + (v.phase === 'arrange' ? ' undo' : '');
      g.forEach((id) => { const card = byId.get(id); if (card) { const ce = cardEl(card, {}); ce.classList.remove('disabled'); m.appendChild(ce); } });
      if (v.phase === 'arrange') m.onclick = () => act({ type: 'unmeld', index: i });
      melds.appendChild(m);
    });
    if (v.phase === 'won' && v.result) {
      const badge = document.createElement('div');
      badge.className = 'gt-result';
      badge.textContent = v.result.kind === 'chinchon' ? tr('resultChinchon') : tr('resultScore', { score: v.result.score });
      melds.appendChild(badge);
    }
    melds.classList.toggle('hidden', !showGroups.length && v.phase !== 'won');

    // Coach bubble (+ a gentle correction when the last tap was not the step)
    coachBox.innerHTML = '';
    const say = document.createElement('p');
    say.className = 'gt-say';
    say.textContent = finished ? tr('finished') : tr(c.key, c.vars);
    coachBox.appendChild(say);
    if (!finished && rec.reasonKey && (v.phase === 'draw' || v.phase === 'discard' || v.phase === 'canClose')) {
      const reason = document.createElement('p');
      reason.className = 'gt-reason';
      reason.textContent = tr(rec.reasonKey, rec.reasonVars);
      coachBox.appendChild(reason);
    }
    if (G.hint && !finished) {
      const h = document.createElement('p');
      h.className = 'gt-hint';
      h.textContent = tr(G.hint.key, G.hint.vars);
      coachBox.appendChild(h);
    }
    if (v.phase === 'arrange' && v.groups.length) {
      const u = document.createElement('p');
      u.className = 'gt-tip';
      u.textContent = tr('tapMeldToUndo');
      coachBox.appendChild(u);
    }

    // Deadwood counter + compact legend
    const status = el('gt-status');
    const deadwoodEl = el('gt-deadwood');
    const legendEl = el('gt-legend');
    const showStatus = !finished && v.phase !== 'intro' && v.phase !== 'won';
    if (status) status.classList.toggle('hidden', !showStatus);
    if (deadwoodEl) {
      const n = typeof v.deadwood === 'number' ? v.deadwood : 0;
      deadwoodEl.textContent = v.closeReady
        ? tr('deadwoodClose', { n })
        : tr('deadwood', { n, max: v.maxLeftover });
    }
    if (legendEl) {
      legendEl.innerHTML = '';
      [['meld', 'legendMeld'], ['possible', 'legendPossible'], ['deadwood', 'legendDeadwood']].forEach(([role, key]) => {
        const chip = document.createElement('span');
        chip.className = 'gt-legend-chip gt-role-' + role;
        chip.textContent = tr(key);
        legendEl.appendChild(chip);
      });
    }

    // Hand
    hand.innerHTML = '';
    const inArrange = v.phase === 'arrange';
    const loose = inArrange ? looseCards(v) : v.hand;
    const throwMode = inArrange && loose.length <= 2;
    const shown = v.phase === 'won' || finished ? (v.result ? v.hand.filter((x) => v.result.leftover.includes(x.id)) : []) : loose;
    const roles = v.cardRoles || {};
    for (const card of shown) {
      const tappable = !G.bot && (v.phase === 'discard' || v.phase === 'canClose' || inArrange);
      const ce = cardEl(card, { clickable: tappable, onClick: tappable ? () => onCard(card) : null });
      ce.classList.remove('disabled');
      const info = roles[card.id];
      if (info && info.role) {
        ce.classList.add('gt-role-' + info.role);
        ce.dataset.role = info.role;
        if (info.role === 'deadwood') {
          const pts = document.createElement('span');
          pts.className = 'gt-pts';
          pts.textContent = '+' + info.points;
          ce.appendChild(pts);
        }
      }
      if (card.id === v.newId) ce.classList.add('gt-new');
      if (G.sel.has(card.id)) ce.classList.add('selected', 'picked');
      if (throwMode && G.throwId === card.id) { ce.classList.add('close-discard'); ce.dataset.tag = tr('throwTag'); }
      if (throwMode && G.throwId && G.throwId !== card.id) ce.dataset.tag = tr('leftoverTag');
      if (v.phase === 'won') ce.dataset.tag = tr('leftoverTag');
      const glowCard = !G.bot && (
        (v.phase === 'discard' && rec.cardId === card.id) ||
        (isTarget(target, card.id) && !(throwMode && G.throwId === card.id) && !G.sel.has(card.id))
      );
      if (glowCard) ce.classList.add('gt-glow');
      if (!G.bot && v.phase === 'discard' && rec.cardId === card.id && !G.sel.has(card.id)) ce.classList.add('gt-wobble');
      hand.appendChild(ce);
    }
    el('gt-hand-label').textContent = shown.length ? tr('you') : '';

    // Buttons
    actions.innerHTML = '';
    if (v.phase === 'intro') actions.appendChild(button(tr('begin'), 'primary', () => act({ type: 'begin' }), true));
    if (v.phase === 'canClose') {
      const closeBtn = button(tr('close'), 'primary', () => act({ type: 'closeStart' }), !G.bot);
      if (!G.bot) closeBtn.classList.add('gt-wobble');
      actions.appendChild(closeBtn);
    }
    if (inArrange) {
      if (!throwMode) actions.appendChild(button(tr('lay'), 'primary', () => act({ type: 'meld', ids: [...G.sel] }), G.sel.size >= 3));
      else actions.appendChild(button(tr('discardClose'), 'primary', () => {
        if (!G.throwId) { G.hint = { key: 'pickThrow' }; return render(); }
        act({ type: 'close', discardId: G.throwId });
      }, !!G.throwId));
      actions.appendChild(button(tr('cancel'), 'small', () => act({ type: 'closeCancel' }), false));
    }
    if (v.phase === 'won') {
      const last = !!c.last;
      actions.appendChild(button(last ? tr('finish') : tr('next'), 'primary', () => act({ type: 'next' }), true));
    }
    if (finished) {
      el('gt-done-title').textContent = tr('readyTitle');
      el('gt-done-text').textContent = tr('finished');
      el('gt-done-soon').textContent = tr('backSoon');
      const b = el('gt-done-btn');
      b.textContent = tr('toLobby');
      b.onclick = exit;
    }
  }

  function wire() {
    const leave = el('gt-exit');
    if (!leave) return;
    leave.onclick = exit;
    el('gt-stock').onclick = () => { if (G.view && G.view.phase === 'draw') act({ type: 'draw', from: 'stock' }); else if (G.view && G.view.phase !== 'intro') { G.hint = { key: G.view.phase === 'canClose' ? 'closeNow' : 'discardFirst' }; render(); } };
    el('gt-discard').onclick = () => { if (G.view && G.view.phase === 'draw') act({ type: 'draw', from: 'discard' }); };
    // The screen's own EN/ES buttons are .lang-btn, so app.js switches the
    // language; redraw this screen in the new language after it does.
    document.querySelectorAll('#guided .lang-btn').forEach((b) => b.addEventListener('click', () => setTimeout(render, 0)));
  }
  wire();

  window.GuidedTutorial = { start, exit, render, _state: G, _tr: tr };
})();
