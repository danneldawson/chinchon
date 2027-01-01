'use strict';

// Guided tutorial client (Dec 27, 2026): 5-lesson learn-by-doing curriculum.
// Fixes: one crisp sentence per prompt, accurate "Leftover after discard"
// counter while holding 8 cards, tinted Table melds tray, breathing room above
// "You", immediate loading state, optional Hint button on arrange, and no
// forced auto-redirect on the end screen.

(function () {
  const G = {
    id: null,
    view: null,
    loading: false,
    sel: new Set(),
    throwId: null,
    hint: null,
    showArrangeHint: false,
    bot: null,
    returnTo: null,
    botTimer: null,
    replayOpen: false,
  };

  const el = (id) => document.getElementById(id);
  const lang = () => {
    try { return (localStorage.getItem('chinchon_lang') || 'en') === 'es' ? 'es' : 'en'; }
    catch { return 'en'; }
  };

  function tr(key, vars) {
    const table = (window.GUIDED_TEXT && window.GUIDED_TEXT[lang()]) || (window.GUIDED_TEXT && window.GUIDED_TEXT.en) || {};
    let s = table[key] || ((window.GUIDED_TEXT && window.GUIDED_TEXT.en && window.GUIDED_TEXT.en[key]) || key);
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        const pretty = (k === 'card' || k === 'suggest') && typeof v === 'string' && v.includes('-')
          ? v.replace('-', ' de ') : String(v);
        s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), pretty);
      }
    }
    return s;
  }

  async function post(path, body) {
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  function cardEl(card, opts) {
    if (typeof window.renderCard === 'function') return window.renderCard(card, opts || {});
    const b = document.createElement('div');
    b.className = 'card';
    b.textContent = card.rank + ' ' + card.suit;
    if (opts && opts.onClick) b.onclick = opts.onClick;
    return b;
  }

  function backEl() {
    if (typeof window.renderCardBack === 'function') return window.renderCardBack();
    const b = document.createElement('div');
    b.className = 'card back';
    return b;
  }

  function sfx(name) {
    if (window.ChinchonAudio && typeof window.ChinchonAudio[name] === 'function') {
      try { window.ChinchonAudio[name](); } catch {}
    } else if (window.ChinchonSound && typeof window.ChinchonSound.play === 'function') {
      try { window.ChinchonSound.play(name); } catch {}
    }
  }

  function clearTimers() {
    clearTimeout(G.botTimer);
    G.botTimer = null;
  }

  async function start(opts) {
    clearTimers();
    G.returnTo = (opts && opts.returnTo) || (document.querySelector('section.panel:not(.hidden)') || el('globby'));
    G.id = null;
    G.view = null;
    G.loading = true;
    G.sel.clear();
    G.throwId = null;
    G.hint = null;
    G.showArrangeHint = false;
    G.bot = null;
    G.replayOpen = false;

    // Show loading state immediately (zero silent delay)
    document.querySelectorAll('section.panel').forEach((p) => p.classList.add('hidden'));
    const sec = el('guided');
    sec.classList.remove('hidden');
    if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
    if (el('gt-loading')) {
      el('gt-loading-text').textContent = tr('loading');
      el('gt-loading').classList.remove('hidden');
    }
    if (el('gt-table')) el('gt-table').classList.add('hidden');
    if (el('gt-done')) el('gt-done').classList.add('hidden');

    try {
      const startLesson = opts && typeof opts.lesson === 'number' ? opts.lesson : 0;
      const data = await post('/api/guided/new', { lesson: startLesson });
      G.id = data.id;
      G.view = data.view;
      G.loading = false;
      render();
      if (window.ChinchonAudio && window.ChinchonAudio.onStart) window.ChinchonAudio.onStart();
    } catch {
      G.loading = false;
      exit();
    }
  }

  function exit() {
    clearTimeout(G.botTimer);
    G.botTimer = null;
    const sec = el('guided');
    if (sec) sec.classList.add('hidden');
    const back = G.returnTo && document.body.contains(G.returnTo) ? G.returnTo : el('globby');
    if (back) back.classList.remove('hidden');
    G.id = null;
    G.view = null;
    G.loading = false;
    G.sel.clear();
    G.throwId = null;
    G.hint = null;
    G.showArrangeHint = false;
    G.bot = null;
    G.replayOpen = false;
  }

  async function act(action) {
    if (!G.id || G.bot || G.loading) return;
    const data = await post('/api/guided/act', { id: G.id, action });
    if (!data.ok) {
      G.hint = data.hint || { key: 'notNow' };
      sfx('playError');
      render();
      return;
    }
    G.hint = null;
    G.sel.clear();
    G.throwId = null;
    if (action.type === 'closeStart' || action.type === 'closeCancel' || action.type === 'meld' || action.type === 'unmeld' || action.type === 'next' || action.type === 'jump') {
      G.showArrangeHint = false;
    }
    if (action.type === 'draw') sfx('playDraw');
    else if (action.type === 'discard' || action.type === 'meld' || action.type === 'quizPick') sfx('playDiscard');
    else if (action.type === 'close') sfx(data.result && data.result.kind === 'chinchon' ? 'playChinchon' : 'playClose');

    if (data.botMove) {
      const finalView = data.view;
      G.bot = { stage: 'thinking', discarded: data.botMove.discarded };
      G.view = { ...finalView, discardTop: G.view ? G.view.discardTop : finalView.discardTop };
      render();
      G.botTimer = setTimeout(() => {
        sfx('playDiscard');
        G.bot = { stage: 'threw', discarded: data.botMove.discarded };
        G.view = finalView;
        render();
        G.botTimer = setTimeout(() => { G.bot = null; render(); }, 950);
      }, 650);
      return;
    }

    G.view = data.view;
    render();
  }

  function looseCards(v) {
    const used = new Set(v.groups.flat());
    return v.hand.filter((c) => !used.has(c.id));
  }

  function onCard(card) {
    const v = G.view;
    if (!v || G.bot) return;
    if (v.phase === 'quiz') return act({ type: 'quizPick', cardId: card.id });
    if (v.phase === 'discard') return act({ type: 'discard', cardId: card.id });
    if (v.phase === 'canClose') { G.hint = { key: 'closeNow' }; return render(); }
    if (v.phase !== 'arrange') return;
    const loose = looseCards(v);
    if (loose.length <= 2) {
      G.throwId = G.throwId === card.id ? null : card.id;
      G.hint = null;
      return render();
    }
    if (G.sel.has(card.id)) G.sel.delete(card.id);
    else G.sel.add(card.id);
    G.hint = null;
    render();
  }

  function isTarget(t, id) {
    if (!t || !t.cards) return false;
    return t.cards.includes(id);
  }

  function button(label, cls, fn, glow) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls + (glow ? ' gt-glow' : '');
    b.textContent = label;
    b.onclick = fn;
    return b;
  }

  function cardPoints(card) {
    if (!card) return 0;
    if (card.rank === 1 && card.suit === 'Oros') return 0;
    return card.rank >= 10 ? 10 : card.rank;
  }

  // Compute live leftover points after discard during arrange or 8-card states
  function computeDisplayedDeadwood(v) {
    if (v.phase === 'arrange') {
      const loose = looseCards(v);
      if (loose.length === 0) return 0;
      if (loose.length === 1) return 0; // that 1 loose card is the throw card
      if (loose.length === 2) {
        if (G.throwId) {
          const kept = loose.find((c) => c.id !== G.throwId);
          return kept ? cardPoints(kept) : 0;
        }
        // Best throw drops the higher-value loose card
        const pts = loose.map(cardPoints).sort((a, b) => a - b);
        return pts[0];
      }
      return typeof v.deadwoodAfterDiscard === 'number' ? v.deadwoodAfterDiscard : v.deadwood;
    }
    if (v.holdingEight && typeof v.deadwoodAfterDiscard === 'number') {
      return v.deadwoodAfterDiscard;
    }
    return typeof v.deadwood === 'number' ? v.deadwood : 0;
  }

  function renderLesson1Visual(container) {
    container.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'gt-l1-grid';

    // Goal box
    const goal = document.createElement('div');
    goal.className = 'gt-l1-card gt-l1-full';
    goal.innerHTML = `<strong>${tr('l1GoalHead')}</strong><p>${tr('l1GoalBody')}</p>`;
    grid.appendChild(goal);

    // Run side-by-side
    const runBox = document.createElement('div');
    runBox.className = 'gt-l1-card';
    runBox.innerHTML = `<strong>${tr('l1RunHead')}</strong><p>${tr('l1RunBody')}</p>`;
    const runRow = document.createElement('div');
    runRow.className = 'gt-l1-mini-cards';
    [{ rank: 6, suit: 'Copas' }, { rank: 7, suit: 'Copas' }, { rank: 10, suit: 'Copas' }].forEach((c) => {
      const ce = cardEl(c, {});
      ce.classList.remove('disabled');
      runRow.appendChild(ce);
    });
    runBox.appendChild(runRow);
    grid.appendChild(runBox);

    // Set side-by-side
    const setBox = document.createElement('div');
    setBox.className = 'gt-l1-card';
    setBox.innerHTML = `<strong>${tr('l1SetHead')}</strong><p>${tr('l1SetBody')}</p>`;
    const setRow = document.createElement('div');
    setRow.className = 'gt-l1-mini-cards';
    [{ rank: 7, suit: 'Oros' }, { rank: 7, suit: 'Copas' }, { rank: 7, suit: 'Bastos' }].forEach((c) => {
      const ce = cardEl(c, {});
      ce.classList.remove('disabled');
      setRow.appendChild(ce);
    });
    setBox.appendChild(setRow);
    grid.appendChild(setBox);

    // Card points + 3 border colours (introduced once here!)
    const info = document.createElement('div');
    info.className = 'gt-l1-card gt-l1-full gt-l1-meta';
    info.innerHTML = `<div><strong>${tr('l1PtsHead')}:</strong> ${tr('l1PtsBody')}</div>`;
    const colorRow = document.createElement('div');
    colorRow.className = 'gt-l1-colors';
    const label = document.createElement('strong');
    label.textContent = tr('l1ColorsHead') + ':';
    colorRow.appendChild(label);
    [['meld', 'legendMeld'], ['possible', 'legendPossible'], ['deadwood', 'legendDeadwood']].forEach(([role, key]) => {
      const chip = document.createElement('span');
      chip.className = 'gt-legend-chip gt-role-' + role;
      chip.textContent = tr(key);
      colorRow.appendChild(chip);
    });
    info.appendChild(colorRow);
    grid.appendChild(info);

    container.appendChild(grid);
  }

  function renderLayoffDemo(container, demo) {
    container.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'gt-layoff-card';

    const p = document.createElement('p');
    p.className = 'gt-layoff-copy';
    p.textContent = tr('layoffExplain');
    box.appendChild(p);

    const row = document.createElement('div');
    row.className = 'gt-layoff-row';
    demo.ontoMeld.forEach((k) => {
      const [r, s] = k.split('-');
      const ce = cardEl({ rank: Number(r), suit: s }, {});
      ce.classList.remove('disabled');
      row.appendChild(ce);
    });
    const plus = document.createElement('span');
    plus.className = 'gt-layoff-plus';
    plus.textContent = '+';
    row.appendChild(plus);
    const [br, bs] = demo.botCard.split('-');
    const added = cardEl({ rank: Number(br), suit: bs }, {});
    added.classList.remove('disabled');
    added.classList.add('gt-layoff-added');
    row.appendChild(added);
    box.appendChild(row);

    const sb = document.createElement('div');
    sb.className = 'gt-scoreboard';
    sb.textContent = tr('scoreboardLine', { you: demo.youPts, bot: demo.botPts, out: demo.outAt });
    box.appendChild(sb);

    container.appendChild(box);
  }

  function render() {
    const loadingEl = el('gt-loading');
    const table = el('gt-table');
    const doneBox = el('gt-done');
    if (G.loading) {
      if (loadingEl) loadingEl.classList.remove('hidden');
      if (table) table.classList.add('hidden');
      if (doneBox) doneBox.classList.add('hidden');
      return;
    }
    if (loadingEl) loadingEl.classList.add('hidden');

    const v = G.view;
    if (!v) return;
    const finished = v.phase === 'finished';
    if (table) table.classList.toggle('hidden', finished);
    if (doneBox) doneBox.classList.toggle('hidden', !finished);

    const stock = el('gt-stock');
    const discard = el('gt-discard');
    const meldsWrap = el('gt-melds-wrap');
    const melds = el('gt-melds');
    const hand = el('gt-hand');
    const actions = el('gt-actions');
    const coachBox = el('gt-coach');
    const visualEl = el('gt-visual');
    const layoffEl = el('gt-layoff');

    // Top bar
    el('gt-title').textContent = finished ? tr('readyTitle') : tr('L' + (v.lesson + 1) + '.title');
    el('gt-exit').textContent = finished ? tr('toLobby') : tr('skip');
    const dots = el('gt-dots');
    dots.innerHTML = '';
    for (let i = 0; i < v.lessonCount; i++) {
      const d = document.createElement('span');
      d.className = 'gt-dot' + (finished || i < v.lesson ? ' done' : i === v.lesson ? ' now' : '');
      dots.appendChild(d);
    }

    // Visual Lesson 1 intro card
    const showL1Visual = !finished && v.lesson === 0 && v.phase === 'intro';
    if (visualEl) {
      visualEl.classList.toggle('hidden', !showL1Visual);
      if (showL1Visual) renderLesson1Visual(visualEl);
      else visualEl.innerHTML = '';
    }

    // Hide bot & piles during Lesson 1 intro/quiz to keep focus clean
    const hideTablePiles = !finished && (v.lesson === 0 && (v.phase === 'intro' || v.phase === 'quiz'));
    if (el('gt-bot')) el('gt-bot').classList.toggle('hidden', hideTablePiles);
    const centerEl = document.querySelector('#guided .gt-center');
    if (centerEl) centerEl.classList.toggle('hidden', hideTablePiles);

    // Bot row
    el('gt-bot-name').textContent = v.bot.name;
    const botCards = el('gt-bot-cards');
    botCards.innerHTML = '';
    for (let i = 0; i < v.bot.cardCount; i++) botCards.appendChild(backEl());
    el('gt-bot-note').textContent = !G.bot ? '' : G.bot.stage === 'thinking'
      ? tr('botThinking')
      : tr('botThrew', { card: G.bot.discarded.rank + '-' + G.bot.discarded.suit });

    // Centre piles (no glow on unguided turns!)
    const c = v.coach || {};
    const target = c.target;
    const stockCard = el('gt-stock-card');
    stockCard.innerHTML = '';
    stockCard.appendChild(backEl());
    el('gt-stock-count').textContent = String(v.stockCount);
    const wantStock = !G.bot && !c.unguided && v.phase === 'draw' && target === 'stock';
    stock.classList.toggle('gt-glow', wantStock);
    stock.classList.toggle('gt-wobble', wantStock);
    stock.classList.toggle('gt-tap', !G.bot && v.phase === 'draw');

    const discCard = el('gt-discard-card');
    discCard.innerHTML = '';
    if (v.discardTop) {
      const d = cardEl(v.discardTop, {});
      d.classList.remove('disabled');
      discCard.appendChild(d);
    }
    const wantDiscard = !G.bot && !c.unguided && v.phase === 'draw' && target === 'discard';
    discard.classList.toggle('gt-glow', wantDiscard);
    discard.classList.toggle('gt-wobble', wantDiscard);
    discard.classList.toggle('gt-tap', !G.bot && v.phase === 'draw');
    document.querySelectorAll('#guided [data-gt]').forEach((n) => { n.textContent = tr(n.dataset.gt); });

    // Tinted Table melds tray
    melds.innerHTML = '';
    const byId = new Map(v.hand.map((x) => [x.id, x]));
    const showGroups = v.phase === 'won' && v.result ? (v.result.melds || []) : v.groups;
    showGroups.forEach((g, i) => {
      const m = document.createElement('div');
      m.className = 'gt-meld' + (v.phase === 'arrange' ? ' undo' : '');
      g.forEach((id) => {
        const card = byId.get(id);
        if (card) {
          const ce = cardEl(card, {});
          ce.classList.remove('disabled');
          m.appendChild(ce);
        }
      });
      if (v.phase === 'arrange') m.onclick = () => act({ type: 'unmeld', index: i });
      melds.appendChild(m);
    });
    // Dec 31, 2026 (Dannel): a quiz or turn-choice result (like "Smart drop!") is not a
    // meld, so it shows in the prompt banner instead of the Table melds tray.
    const bannerResult = v.phase === 'won' && v.result && (v.result.kind === 'quiz' || v.result.kind === 'turnChoice')
      ? tr(v.result.kind === 'quiz' ? 'resultCheckOk' : 'resultTurnOk') : '';
    if (v.phase === 'won' && v.result && !bannerResult) {
      const badge = document.createElement('div');
      badge.className = 'gt-result' + (v.result.kind === 'chinchon' ? ' gt-result-chinchon' : '');
      if (v.result.kind === 'chinchon') badge.textContent = tr('resultChinchon');
      else if (v.result.kind === 'clean') badge.textContent = tr('resultClean');
      else if (v.result.kind === 'quiz') badge.textContent = tr('resultCheckOk');
      else if (v.result.kind === 'turnChoice') badge.textContent = tr('resultTurnOk');
      else badge.textContent = tr('resultScore', { score: v.result.score });
      melds.appendChild(badge);
    }
    if (el('gt-melds-title')) el('gt-melds-title').textContent = tr('tableMeldsTitle');
    if (meldsWrap) meldsWrap.classList.toggle('hidden', !showGroups.length && (v.phase !== 'won' || !!bannerResult));
    if (table) table.classList.toggle('gt-has-melds', !!meldsWrap && !meldsWrap.classList.contains('hidden'));

    // Lesson 3 Laying Off & 101 Scoreboard reveal
    const showLayoff = !finished && v.phase === 'won' && v.layoffDemo;
    if (layoffEl) {
      layoffEl.classList.toggle('hidden', !showLayoff);
      if (showLayoff) renderLayoffDemo(layoffEl, v.layoffDemo);
      else layoffEl.innerHTML = '';
    }

    // Coach box — ONE crisp sentence per prompt (no duplicate second line!)
    coachBox.innerHTML = '';
    if (bannerResult && !finished) {
      const r = document.createElement('p');
      r.className = 'gt-result gt-result-banner';
      r.textContent = bannerResult;
      coachBox.appendChild(r);
    }
    const say = document.createElement('p');
    say.className = 'gt-say';
    say.textContent = finished ? tr('finished') : tr(c.key, c.vars);
    coachBox.appendChild(say);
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

    // Fixed Deadwood / Leftover counter (never shows 8-card raw deadwood as "can close")
    const status = el('gt-status');
    const deadwoodEl = el('gt-deadwood');
    const showStatus = !finished && v.phase !== 'intro' && v.phase !== 'quiz' && v.phase !== 'won';
    if (status) status.classList.toggle('hidden', !showStatus);
    if (deadwoodEl && showStatus) {
      const n = computeDisplayedDeadwood(v);
      if (v.holdingEight || v.phase === 'arrange') {
        // Dec 31, 2026 (Dannel): "You can close" only from the closing lesson (Lesson 3) on.
        deadwoodEl.textContent = v.lesson >= 2 && (v.closeReady || v.phase === 'arrange') && n <= v.maxLeftover
          ? tr('leftoverAfterDiscardClose', { n })
          : tr('leftoverAfterDiscard', { n, max: v.maxLeftover });
      } else {
        deadwoodEl.textContent = tr('leftoverSeven', { n, max: v.maxLeftover });
      }
    }

    // Hand
    hand.innerHTML = '';
    const inArrange = v.phase === 'arrange';
    const loose = inArrange ? looseCards(v) : v.hand;
    const throwMode = inArrange && loose.length <= 2;
    const shown = showL1Visual
      ? []
      : (v.phase === 'won' || finished
        ? (v.result ? v.hand.filter((x) => (v.result.leftover || []).includes(x.id)) : [])
        : loose);
    const roles = v.cardRoles || {};
    const activeHintIds = (inArrange && G.showArrangeHint && Array.isArray(c.hintCards)) ? c.hintCards : [];

    for (const card of shown) {
      const tappable = !G.bot && (v.phase === 'quiz' || v.phase === 'discard' || v.phase === 'canClose' || inArrange);
      const ce = cardEl(card, { clickable: tappable, onClick: tappable ? () => onCard(card) : null });
      ce.classList.remove('disabled');
      const info = roles[card.id];
      // Show role borders + +10/+pts badge (skip role colouring during Lesson 1 quiz so we don't spoil the answer)
      if (info && info.role && v.phase !== 'quiz') {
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

      const glowCard = !G.bot && !c.unguided && (
        (isTarget(target, card.id) && !(throwMode && G.throwId === card.id) && !G.sel.has(card.id)) ||
        (activeHintIds.includes(card.id) && !(throwMode && G.throwId === card.id) && !G.sel.has(card.id))
      );
      if (glowCard) ce.classList.add('gt-glow');
      if (!G.bot && !c.unguided && v.phase === 'discard' && isTarget(target, card.id) && !G.sel.has(card.id)) {
        ce.classList.add('gt-wobble');
      }
      hand.appendChild(ce);
    }
    el('gt-hand-label').textContent = shown.length ? tr('you') : '';

    // Action buttons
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
      if (Array.isArray(c.hintCards) && c.hintCards.length && !G.showArrangeHint) {
        actions.appendChild(button(tr('hintBtn'), 'small', () => { G.showArrangeHint = true; render(); }, false));
      }
      actions.appendChild(button(tr('cancel'), 'small', () => act({ type: 'closeCancel' }), false));
    }
    if (v.phase === 'won') {
      const last = !!c.last;
      actions.appendChild(button(last ? tr('finish') : tr('next'), 'primary', () => act({ type: 'next' }), true));
    }

    // End screen — NO auto-redirect!
    if (finished) {
      el('gt-done-title').textContent = tr('readyTitle');
      el('gt-done-text').textContent = tr('finished');
      const nav = window.ChinchonTutorialNav;
      const inLobbyOrSignedIn = !!(nav && typeof nav.isInLobbyOrSignedIn === 'function' && nav.isInLobbyOrSignedIn());
      const practiceBtn = el('gt-done-practice');
      if (practiceBtn) {
        practiceBtn.classList.toggle('hidden', !inLobbyOrSignedIn);
        practiceBtn.textContent = tr('practiceVsBot');
        practiceBtn.onclick = () => {
          exit();
          if (typeof window.startPracticeVsBot === 'function') window.startPracticeVsBot();
        };
      }
      const lobbyBtn = el('gt-done-btn');
      if (lobbyBtn) {
        lobbyBtn.textContent = inLobbyOrSignedIn ? tr('toLobby') : tr('backToStart');
        lobbyBtn.className = inLobbyOrSignedIn ? 'small' : 'primary';
        lobbyBtn.onclick = () => {
          exit();
          if (inLobbyOrSignedIn && nav && typeof nav.goToLobby === 'function') nav.goToLobby();
          else if (!inLobbyOrSignedIn && nav && typeof nav.goToStart === 'function') nav.goToStart();
        };
      }
      const replayBtn = el('gt-done-replay');
      const replayList = el('gt-replay-list');
      if (replayBtn && replayList) {
        replayBtn.textContent = tr('replayLesson');
        replayBtn.onclick = () => {
          G.replayOpen = !G.replayOpen;
          render();
        };
        replayList.classList.toggle('hidden', !G.replayOpen);
        replayList.innerHTML = '';
        if (G.replayOpen) {
          for (let i = 0; i < v.lessonCount; i++) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'small gt-replay-pill';
            b.textContent = tr('L' + (i + 1) + '.title');
            b.onclick = () => { G.replayOpen = false; act({ type: 'jump', lesson: i }); };
            replayList.appendChild(b);
          }
        }
      }
    }
  }

  function wire() {
    const leave = el('gt-exit');
    if (!leave) return;
    leave.onclick = exit;
    el('gt-stock').onclick = () => {
      if (G.view && G.view.phase === 'draw') act({ type: 'draw', from: 'stock' });
      else if (G.view && G.view.phase !== 'intro' && G.view.phase !== 'quiz') {
        G.hint = { key: G.view.phase === 'canClose' ? 'closeNow' : 'discardFirst' };
        render();
      }
    };
    el('gt-discard').onclick = () => {
      if (G.view && G.view.phase === 'draw') act({ type: 'draw', from: 'discard' });
    };
    document.querySelectorAll('#guided .lang-btn').forEach((b) => b.addEventListener('click', () => setTimeout(render, 0)));
  }
  wire();

  window.GuidedTutorial = { start, exit, render, _state: G, _tr: tr };
  try {
    const qs = new URLSearchParams(location.search);
    if (qs.get('tutorial') === '1') {
      qs.delete('tutorial');
      const next = location.pathname + (qs.toString() ? `?${qs.toString()}` : '') + location.hash;
      try { history.replaceState(null, '', next); } catch (_) { /* ignore */ }
      start('landing');
    }
  } catch (_) { /* ignore */ }
})();
