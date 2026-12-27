// Shuffled Play waiting-room reveal (Dec 20, 2026).
// The server already chose the table. This only plays the lock-in show.
(function (root) {
  const ORDER = Object.freeze(['deck', 'back', 'bots', 'live', 'out', 'xp']);
  const STEP_MS = 900;
  const TICK_MS = 70;
  const LOCK_MS = 140;
  const SYNC_MS = 16;
  const WIN_XP = Object.freeze([500, 750, 1000, 1250, 1500]);
  const DECKS = Object.freeze(['classic', 'stained-glass', 'birra', 'hispania', 'americana']);
  const BACKS = Object.freeze(['dos-esquinas', 'horizonte', 'negro', 'rosa']);
  const HISPANIA_BACKS = Object.freeze([
    'andalucia', 'aragon', 'asturias', 'canarias', 'cantabria',
    'castilla-la-mancha', 'castilla-y-leon', 'cataluna', 'ceuta',
    'comunidad-valenciana', 'extremadura', 'galicia', 'islas-baleares',
    'la-rioja', 'llivia', 'madrid', 'melilla', 'murcia', 'navarra', 'pais-vasco',
  ]);
  const DIFFS = Object.freeze(['easy', 'normal', 'hard']);
  const MODES = Object.freeze(['classic', 'minus10', 'chinchon']);

  function pick(list, rng) {
    return list[Math.floor(rng() * list.length)];
  }

  function createReveal(opts = {}) {
    const schedule = opts.setTimeout || setTimeout;
    const cancel = opts.clearTimeout || clearTimeout;
    const rng = opts.random || Math.random;
    const stepMs = Number.isFinite(opts.stepMs) ? opts.stepMs : STEP_MS;
    const tickMs = Number.isFinite(opts.tickMs) ? opts.tickMs : TICK_MS;
    const lockMs = Number.isFinite(opts.lockMs) ? opts.lockMs : LOCK_MS;
    let timers = [];
    let running = false;
    let step = -1;
    let finals = null;
    let display = {};
    let settled = {};
    let lockedOrder = [];
    let syncTick = null;
    let lockTimesMs = null;

    function later(fn, ms) {
      const id = schedule(fn, ms);
      timers.push(id);
      return id;
    }

    function clearTimers() {
      timers.forEach((id) => cancel(id));
      timers = [];
    }

    function snapshot() {
      return {
        order: ORDER.slice(),
        step,
        current: step >= 0 && step < ORDER.length ? ORDER[step] : null,
        display: { ...display },
        settled: { ...settled },
        lockedOrder: lockedOrder.slice(),
        done: lockedOrder.length === ORDER.length,
        running,
      };
    }

    function emit() {
      if (opts.onUpdate) opts.onUpdate(snapshot());
    }

    function cycle(key) {
      if (key === 'deck') {
        display.deck = pick(DECKS, rng);
        display.mode = pick(MODES, rng);
      } else if (key === 'back') {
        display.back = pick(finals && finals.deck === 'hispania' ? HISPANIA_BACKS : BACKS, rng);
      } else if (key === 'bots') {
        display.bots = Math.floor(rng() * 6);
        display.difficulty = pick(DIFFS, rng);
      } else if (key === 'live') {
        display.humans = 1 + Math.floor(rng() * 7);
      } else if (key === 'out') {
        display.out = 45 + Math.floor(rng() * 82);
      } else if (key === 'xp') {
        display.xp = pick(WIN_XP, rng);
      }
    }

    function lock(key) {
      if (!finals) return;
      if (key === 'deck') {
        display.deck = finals.deck;
        display.mode = finals.mode;
      } else if (key === 'back') {
        display.back = finals.back;
      } else if (key === 'bots') {
        display.bots = finals.bots;
        display.difficulty = finals.difficulty;
      } else if (key === 'live') {
        display.humans = finals.humans;
      } else if (key === 'out') {
        display.out = finals.out;
      } else if (key === 'xp') {
        display.xp = finals.xp;
      }
      settled[key] = true;
      if (!lockedOrder.includes(key)) lockedOrder.push(key);
    }

    function settleAll() {
      ORDER.forEach((key) => lock(key));
      step = ORDER.length;
      running = false;
    }

    function runStep(i) {
      if (!running) return;
      step = i;
      if (i >= ORDER.length) {
        running = false;
        emit();
        if (opts.onDone) opts.onDone(snapshot());
        return;
      }
      const key = ORDER[i];
      const started = Date.now();
      const tick = () => {
        if (!running) return;
        if (Date.now() - started < stepMs) {
          cycle(key);
          emit();
          later(tick, tickMs);
          return;
        }
        lock(key);
        emit();
        later(() => runStep(i + 1), lockMs);
      };
      tick();
    }

    function validLockTimes(times) {
      return Array.isArray(times) && times.length === ORDER.length
        && times.every((n, i) => Number.isFinite(n) && n >= 0 && (i === 0 || n > times[i - 1]));
    }

    function runSynced(getNowMs) {
      const clock = typeof getNowMs === 'function' ? getNowMs : () => 0;
      const syncMs = Number.isFinite(opts.syncMs) ? opts.syncMs : SYNC_MS;
      running = true;
      step = 0;
      const tick = () => {
        if (!running) return;
        const now = Number(clock()) || 0;
        while (step < ORDER.length && now >= lockTimesMs[step]) {
          lock(ORDER[step]);
          step += 1;
        }
        if (step >= ORDER.length) {
          running = false;
          syncTick = null;
          emit();
          if (opts.onDone) opts.onDone(snapshot());
          return;
        }
        cycle(ORDER[step]);
        emit();
        later(tick, syncMs);
      };
      syncTick = tick;
      tick();
    }

    function pulse() {
      if (typeof syncTick !== 'function') return snapshot();
      clearTimers();
      syncTick();
      return snapshot();
    }

    function start(nextFinals, startOpts) {
      stop();
      finals = { ...nextFinals };
      display = {};
      settled = {};
      lockedOrder = [];
      step = -1;
      syncTick = null;
      lockTimesMs = null;
      if (opts.reducedMotion) {
        settleAll();
        emit();
        if (opts.onDone) opts.onDone(snapshot());
        return snapshot();
      }
      const times = startOpts && startOpts.lockTimesMs;
      if (validLockTimes(times)) {
        lockTimesMs = times.slice();
        runSynced(startOpts && startOpts.getNowMs);
        return snapshot();
      }
      running = true;
      runStep(0);
      return snapshot();
    }

    function updateLive(humans) {
      if (!finals) return snapshot();
      finals.humans = humans;
      if (settled.live) display.humans = humans;
      emit();
      return snapshot();
    }

    function updateFinals( partial ) {
      if (!finals || !partial) return snapshot();
      finals = { ...finals, ...partial };
      ORDER.forEach((key) => { if (settled[key]) lock(key); });
      emit();
      return snapshot();
    }

    function snap() {
      clearTimers();
      syncTick = null;
      if (finals) settleAll();
      else {
        running = false;
        step = ORDER.length;
      }
      emit();
      return snapshot();
    }

    function stop() {
      clearTimers();
      running = false;
      syncTick = null;
    }

    return { ORDER, STEP_MS, start, updateLive, updateFinals, snap, stop, snapshot, pulse };
  }

  const api = { ORDER, STEP_MS, WIN_XP, SYNC_MS, createReveal };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChinchonShuffledReveal = api;
})(typeof window !== 'undefined' ? window : globalThis);
