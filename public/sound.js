'use strict';
// Card sounds and the between-round shuffle (Nov 23, 2026, Dannel).
// Every sound is synthesised with the Web Audio API from one shared noise
// buffer: filtered noise bursts with short envelopes, plus a soft sine thump
// for the heavier ones. No audio files. The AudioContext is created on the
// first tap (Safari needs a gesture) and suspended while the tab is hidden.
// Pure helpers (soundForStep, shouldShuffle) are exported for the tests.
(function (root) {
  // ---- which sound for which watched-turn step (src/steps.js) ----
  // One step is one action, and the client dequeues each step once, so one
  // step can never sound twice (re-render, poll, reconnect snap: none replay).
  function soundForStep(step) {
    if (!step || typeof step !== 'object') return null;
    switch (step.type) {
      case 'draw': return step.from === 'discard' ? 'flick' : 'swish';
      case 'discard': return 'land';
      case 'close': return 'spread';
      case 'lay': return 'meld';
      case 'attach': return 'tap';
      default: return null; // ready, pass, falseClose: no card hits the felt
    }
  }

  // Smoking Break time-up: chime only when THIS seat's clock expired. Never
  // for another player or a bot, never on a fresh tab / reconnect snap, and
  // never twice for the same timeout event.
  function shouldTimeUpChime(prev, next, opts = {}) {
    if (!next || next.gameMode !== 'smokingBreak') return false;
    const ev = next.lastTurnTimeout;
    if (!ev || ev.seat == null || !ev.key) return false;
    if (opts.snap || !prev) return false;
    if (prev.code && next.code && prev.code !== next.code) return false;
    if (opts.mySeat == null || ev.seat !== opts.mySeat) return false;
    const prevKey = prev.lastTurnTimeout && prev.lastTurnTimeout.key;
    if (prevKey && prevKey === ev.key) return false;
    if (opts.seenKey && opts.seenKey === ev.key) return false;
    return true;
  }

  // A new deal in the same room: the round-over pause (roundEnd) gave way to
  // a live round, a rematch dealt after a game over, or the first deal of a
  // match this tab just started. Never on a reconnect or refresh (no firstDeal
  // flag), so joining late does not replay a shuffle; never on an ordinary
  // poll of the same round.
  function shouldShuffle(prev, next, opts = {}) {
    if (!next || !next.started) return false;
    if (next.gameOver || next.roundEnd) return false;
    if (next.phase !== 'draw' && next.phase !== 'discard') return false;
    if (prev && prev.code && next.code && prev.code !== next.code) return false;
    if (prev && prev.started && prev.code === next.code && (prev.roundEnd || prev.gameOver)) return true;
    // First deal: the waiting-room / pre-start view gave way to a live hand,
    // or this tab opened the match with no previous view and asked for it.
    if (opts && opts.firstDeal && (!prev || !prev.started)) return true;
    if (prev && !prev.started && prev.code === next.code) return true;
    return false;
  }

  // ---- synthesis (works on any BaseAudioContext, offline included) ----
  const noiseCache = new WeakMap();
  function noise(ctx) {
    let buf = noiseCache.get(ctx);
    if (!buf) {
      const n = Math.floor(ctx.sampleRate * 1);
      buf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let seed = 0x2545f491;
      for (let i = 0; i < n; i++) { // xorshift: same buffer every time
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
        d[i] = ((seed >>> 0) / 4294967296) * 2 - 1;
      }
      noiseCache.set(ctx, buf);
    }
    return buf;
  }
  // A burst of filtered noise. f1 sweeps the filter (a swish), attack/dur
  // shape the envelope. All times in seconds.
  function burst(ctx, out, t, o) {
    const src = ctx.createBufferSource();
    src.buffer = noise(ctx);
    const f = ctx.createBiquadFilter();
    f.type = o.type || 'bandpass';
    f.Q.value = o.q == null ? 1 : o.q;
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    const g = ctx.createGain();
    const a = o.attack || 0.002;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(t, (o.offset || 0) % 0.9, o.dur + 0.02);
  }
  // A soft low knock: the card's weight on the felt.
  function thump(ctx, out, t, o) {
    const s = ctx.createOscillator();
    s.type = 'sine';
    s.frequency.setValueAtTime(o.f0, t);
    s.frequency.exponentialRampToValueAtTime(o.f1 || o.f0 * 0.6, t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    s.connect(g); g.connect(out);
    s.start(t); s.stop(t + o.dur + 0.02);
  }
  // Small seeded jitter so repeated sounds are not machine-identical.
  function jitter(seed) {
    let x = seed >>> 0 || 1;
    return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
  }

  // Each recipe schedules its sound at time t and returns its length (s).
  const RECIPES = {
    // Drawing from the face-down stock: a soft, airy "shh" as the card slides off.
    swish(ctx, out, t) {
      burst(ctx, out, t, { f0: 700, f1: 2600, q: 0.7, dur: 0.22, attack: 0.07, gain: 0.95 });
      return 0.24;
    },
    // Taking the face-up discard: a sharp, bright flick (snap + short whip).
    flick(ctx, out, t) {
      burst(ctx, out, t, { type: 'highpass', f0: 3200, q: 0.7, dur: 0.03, gain: 0.55 });
      burst(ctx, out, t + 0.012, { f0: 5200, f1: 2400, q: 1.6, dur: 0.09, attack: 0.004, gain: 0.3, offset: 0.3 });
      return 0.11;
    },
    // Throwing a card on the table: a short papery slap with a little weight.
    land(ctx, out, t) {
      burst(ctx, out, t, { type: 'lowpass', f0: 2400, q: 0.5, dur: 0.08, attack: 0.002, gain: 0.6, offset: 0.5 });
      thump(ctx, out, t, { f0: 150, f1: 80, dur: 0.07, gain: 0.35 });
      return 0.1;
    },
    // Laying a meld down: three cards slapped down together, firmer than a discard.
    meld(ctx, out, t) {
      [0, 0.055, 0.1].forEach((d, i) => {
        burst(ctx, out, t + d, { type: 'lowpass', f0: 2000 + i * 300, q: 0.6, dur: 0.075, gain: 0.55 + i * 0.1, offset: 0.1 + i * 0.2 });
        thump(ctx, out, t + d, { f0: 120 - i * 8, f1: 70, dur: 0.08, gain: 0.25 + i * 0.12 });
      });
      return 0.2;
    },
    // Adding a card to a meld on the table: a light, short tap.
    tap(ctx, out, t) {
      burst(ctx, out, t, { f0: 2600, q: 2.2, dur: 0.035, gain: 1.1, offset: 0.7 });
      thump(ctx, out, t, { f0: 420, f1: 300, dur: 0.03, gain: 0.15 });
      return 0.05;
    },
    // A close: the hand fanned out across the felt, a quick cascade of
    // card ticks sliding down in pitch, finished by a soft landing.
    spread(ctx, out, t) {
      const r = jitter(7);
      let d = 0;
      for (let i = 0; i < 7; i++) {
        burst(ctx, out, t + d, { f0: 4200 - i * 330, q: 1.4, dur: 0.05, gain: 0.7 + r() * 0.2, offset: r() * 0.8 });
        d += 0.045 + i * 0.004;
      }
      burst(ctx, out, t, { f0: 1800, f1: 900, q: 0.6, dur: d + 0.05, attack: 0.03, gain: 0.18, offset: 0.2 });
      thump(ctx, out, t + d, { f0: 130, f1: 75, dur: 0.08, gain: 0.3 });
      return d + 0.12;
    },
    // Waiting room (Nov 29, 2026): someone joined. Two soft, short sine
    // notes rising a fourth, quiet next to the card sounds.
    chime(ctx, out, t) {
      thump(ctx, out, t, { f0: 660, f1: 655, dur: 0.16, gain: 0.12 });
      thump(ctx, out, t + 0.11, { f0: 880, f1: 875, dur: 0.22, gain: 0.1 });
      return 0.34;
    },
    // Chat @mention of you: a quieter two-note ping, softer than the join chime.
    mention(ctx, out, t) {
      thump(ctx, out, t, { f0: 784, f1: 780, dur: 0.12, gain: 0.08 });
      thump(ctx, out, t + 0.09, { f0: 988, f1: 980, dur: 0.16, gain: 0.07 });
      return 0.26;
    },
    // Smoking Break: your own turn clock ran out. Three clean descending
    // notes, distinct from the waiting-room join chime. Mute and Safari
    // unlock are handled by play() like every other synthesised sound.
    timeup(ctx, out, t) {
      thump(ctx, out, t, { f0: 988, f1: 980, dur: 0.14, gain: 0.14 });
      thump(ctx, out, t + 0.12, { f0: 784, f1: 776, dur: 0.16, gain: 0.13 });
      thump(ctx, out, t + 0.26, { f0: 587, f1: 580, dur: 0.28, gain: 0.12 });
      return 0.56;
    },
    // Between rounds, timed to the 1.5 s animation: gather, a cut (tap),
    // the riffle (a fast run of card flaps over a soft bed), the bridge
    // (a falling cascade as the cards spring together), then the deal.
    shuffle(ctx, out, t) {
      const r = jitter(11);
      burst(ctx, out, t + 0.02, { f0: 600, f1: 1800, q: 0.7, dur: 0.24, attack: 0.08, gain: 0.432 });
      burst(ctx, out, t + 0.33, { type: 'lowpass', f0: 2200, q: 0.5, dur: 0.05, gain: 0.96, offset: 0.4 });
      // Riffle: ~38 flaps, 0.45 → 0.93 s, quick at first then easing out.
      const rs = t + 0.45; const rl = 0.48; const n = 38;
      burst(ctx, out, rs, { f0: 3000, f1: 2200, q: 0.6, dur: rl, attack: 0.04, gain: 0.24, offset: 0.1 });
      for (let i = 0; i < n; i++) {
        const p = i / n;
        const at = rs + rl * (p + 0.25 * p * p) / 1.25;
        burst(ctx, out, at, { f0: 2800 + r() * 2600, q: 1.2 + r(), dur: 0.007 + r() * 0.006, gain: (0.48 + r() * 0.53) * (1 - 0.35 * p), offset: r() * 0.85 });
      }
      // Bridge: the cards spring together, a dense falling "frrrp".
      const bs = t + 0.97;
      for (let i = 0; i < 22; i++) {
        burst(ctx, out, bs + i * 0.0075, { f0: 4600 - i * 120, q: 1.4, dur: 0.008, gain: 0.43 + r() * 0.29, offset: r() * 0.85 });
      }
      burst(ctx, out, bs, { f0: 3600, f1: 1400, q: 0.8, dur: 0.18, attack: 0.01, gain: 0.288, offset: 0.6 });
      burst(ctx, out, bs + 0.17, { type: 'lowpass', f0: 1800, q: 0.5, dur: 0.06, gain: 0.84, offset: 0.33 });
      // Deal: four quick soft flicks.
      [1.2, 1.27, 1.34, 1.41].forEach((d, i) => {
        burst(ctx, out, t + d, { f0: 1800 + i * 200, f1: 3400, q: 0.9, dur: 0.06, attack: 0.012, gain: 0.384, offset: 0.2 * i });
      });
      return 1.5;
    },
  };
  const NAMES = Object.keys(RECIPES);

  // Schedule one sound on any context; returns its length in seconds.
  function schedule(ctx, out, name, t) {
    const fn = RECIPES[name];
    if (!fn) return 0;
    return fn(ctx, out, t == null ? ctx.currentTime : t);
  }

  // ---- runtime: one lazy context, a master gain, mute, idle suspend ----
  const MUTE_KEY = 'chinchon-sound-muted';
  let ctx = null;
  let master = null;
  let muted = false;
  try { muted = root.localStorage && root.localStorage.getItem(MUTE_KEY) === '1'; } catch (_) { /* private mode */ }

  // Safari (Mac and iPhone) only lets a context start or resume inside a tap
  // or key press. The old idle suspend left the context asleep, and an
  // opponent's move (no tap) could not wake it, so Safari went quiet after a
  // few seconds. Now the context stays awake while the tab is visible and
  // sleeps only when the tab is hidden; every tap wakes it if needed
  // ('suspended' or Safari's 'interrupted').
  function wake() {
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
  }
  function unlock() {
    if (muted) return;
    primeRedHotWait(); // create + play() the wait element inside this tap (iOS)
    retryRedHotWait(); // a tap can unlock HTML audio after a blocked autoplay
    if (ctx) { wake(); return; }
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.7;
      master.connect(ctx.destination);
      // A silent blip inside the gesture fully unlocks iOS Safari.
      const b = ctx.createBufferSource();
      b.buffer = ctx.createBuffer(1, 1, 22050);
      b.connect(master); b.start(0);
      wake();
      ambSync(); // the background can only start after the first tap (Safari)
    } catch (_) { ctx = null; }
  }
  function onVisibility() {
    if (root.document.hidden) {
      pauseRedHotWaitForHide();
      if (!ctx || muted) return;
      ambStop();
      if (ctx.state === 'running') ctx.suspend().catch(() => {});
      return;
    }
    if (muted) return;
    if (ctx) wake();
    ambSync();
    retryRedHotWait();
  }
  function play(name) {
    if (muted || !ctx || !RECIPES[name]) return false;
    if (root.document && root.document.hidden) return false;
    try {
      wake();
      schedule(ctx, master, name, ctx.currentTime + 0.01);
      return true;
    } catch (_) { return false; }
  }
  function isMuted() { return muted; }
  function setMuted(m) {
    muted = !!m;
    try { root.localStorage && root.localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (_) { /* private mode */ }
    if (muted) { ambStop(); stopRedHotWait({ immediate: true }); }
    if (muted && ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
    if (!muted) unlock();
    ambSync();
    return muted;
  }

  // ---- card-room background (Dec 16, 2026, Dannel) ----
  // Dannel's own GarageBand loop (public/ambience.m4a, 45 s), played whole and
  // looped as he made it, fades and all. It starts once the hand's intro chin
  // has finished, sits quietly behind the table, and is fetched only the first
  // time it plays. It runs only while wanted, unmuted, switched on and visible.
  const AMB_KEY = 'chinchon-ambience-off';
  const AMB_GAIN = 0.125; // Dec 16: Dannel asked for half the loudness (was 0.25)
  const AMB_GAP_MS = 20000; // Dec 18: 20 s of silence between each repeat
  // Dec 31, 2026 (Dannel): after the round's intro beat, the background comes in
  // as a crescendo from silence, over AMB_FADE_IN_S seconds. Later repeats play as made.
  const AMB_FADE_IN_S = 8;
  const AMB_URL = 'ambience.m4a';
  // Dec 29, 2026 (Dannel): Morning Meditation takes alternate by round, one take
  // repeating for the whole round after the intro beat. Dec 31: he deleted take 3
  // (ambience-2.m4a), so every round now plays take 2.
  const AMB_URLS = [AMB_URL];
  // Dec 29, 2026 (Dannel): ordinary (not Red Hot) waiting rooms loop his general
  // waiting-room track with no gap. The lobby, shop and landing stay silent.
  const AMB_WAIT_URL = 'wait-room.m4a';
  function ambUrlFor(mode) { return mode === 'wait' ? AMB_WAIT_URL : AMB_URLS[ambIdx]; }
  let ambIdx = 0;
  let ambRounds = 0;
  function ambNextRound() {
    if (ambRounds++ > 0) ambIdx = (ambIdx + 1) % AMB_URLS.length;
    if (ctx) loadAmb(ctx, AMB_URLS[ambIdx]);
    return ambIdx;
  }
  const ambBufs = {};
  const ambLoads = {};
  let ambOff = false;
  try { ambOff = root.localStorage && root.localStorage.getItem(AMB_KEY) === '1'; } catch (_) { /* private mode */ }
  let ambWanted = () => false;
  let amb = null;      // { bus, src, timer }
  function loadAmb(c, url) {
    if (ambBufs[url] || ambLoads[url] || !root.fetch) return ambLoads[url];
    ambLoads[url] = root.fetch(url).then((r) => r.arrayBuffer())
      .then((b) => new Promise((ok, no) => c.decodeAudioData(b, ok, no)))
      .then((buf) => { ambBufs[url] = buf; })
      .catch(() => { ambLoads[url] = null; }); // offline: try again next time
    return ambLoads[url];
  }
  function ambStart() {
    if (amb || !ctx) return;
    loadAmb(ctx, ambUrlFor(ambWanted()));
    const bus = ctx.createGain();
    bus.gain.value = AMB_GAIN;
    bus.connect(master);
    amb = { bus, src: null, timer: null, gapTimer: null, mode: null, played: false };
    amb.timer = setInterval(ambTick, 500);
    ambTick();
  }
  // Wait for the file and for the intro chin to finish, then play it whole
  // with AMB_GAP_MS of silence before each repeat.
  function ambTick() {
    if (!amb || !ctx) return;
    const wanted = ambWanted();
    if (!wanted) { ambStop(); return; }
    const mode = wanted === 'wait' ? 'wait' : 'hand';
    if (amb.mode !== mode) {
      // Waiting room to table (or back): drop the old track at once.
      if (amb.src) { try { amb.src.onended = null; amb.src.stop(); } catch (_) {} amb.src = null; }
      clearTimeout(amb.gapTimer); amb.gapTimer = null;
      amb.mode = mode;
    }
    if (amb.gapTimer) return;
    const url = ambUrlFor(mode);
    const ambBuf = ambBufs[url];
    if (!ambBuf) loadAmb(ctx, url);
    if (amb.src || !ambBuf || beatBusy()) return;
    const myAmb = amb;
    const src = ctx.createBufferSource();
    src.buffer = ambBuf;
    src.connect(myAmb.bus);
    src.onended = () => {
      if (amb !== myAmb) return;
      myAmb.src = null;
      myAmb.gapTimer = setTimeout(() => {
        if (amb !== myAmb) return;
        myAmb.gapTimer = null;
        ambTick();
      }, myAmb.mode === 'wait' ? 0 : AMB_GAP_MS);
    };
    const at = ctx.currentTime + 0.05;
    if (mode === 'hand' && !myAmb.played) {
      const g = myAmb.bus.gain;
      g.cancelScheduledValues(at);
      g.setValueAtTime(0.0001, at);
      g.exponentialRampToValueAtTime(AMB_GAIN, at + AMB_FADE_IN_S);
    }
    myAmb.played = true;
    src.start(at);
    myAmb.src = src;
    clearInterval(myAmb.timer); myAmb.timer = setInterval(ambTick, 2000); // only checks it is still wanted
  }
  function ambStop() {
    if (!amb) return;
    const a = amb; amb = null;
    clearInterval(a.timer);
    clearTimeout(a.gapTimer);
    try {
      const t = ctx.currentTime;
      a.bus.gain.cancelScheduledValues(t);
      a.bus.gain.setTargetAtTime(0.0001, t, 0.3);
      setTimeout(() => { try { a.src && a.src.stop(); } catch (_) {} try { a.bus.disconnect(); } catch (_) {} }, 1500);
    } catch (_) { /* context gone */ }
  }
  // Start or stop the background to match what is wanted right now.
  function ambSync() {
    const on = !muted && !ambOff && !!ctx && !(root.document && root.document.hidden) && !!ambWanted() && !redHotWaitHoldsFloor();
    if (on) { wake(); ambStart(); } else ambStop();
  }
  function setAmbienceWanted(fn) { ambWanted = typeof fn === 'function' ? fn : () => false; ambSync(); }
  function isAmbienceOff() { return ambOff; }
  function isAmbiencePlaying() { return !!(amb && amb.src); }
  function setAmbienceOff(off) {
    ambOff = !!off;
    try { root.localStorage && root.localStorage.setItem(AMB_KEY, ambOff ? '1' : '0'); } catch (_) { /* private mode */ }
    ambSync();
    return ambOff;
  }

  // ---- Dannel's beats (Dec 14, 2026, Dannel) ----
  // His own GarageBand beats: a "chin" plays whole as every hand is dealt (was the first hand of
  // a table is dealt (never on later shuffles), and a game over plays, whole,
  // when someone goes above 101. A close plays when someone closes a hand,
  // unless that close also ends the match (win/over take precedence). Each
  // kind is a shuffled bag: no fixed order and no repeat until every beat has
  // played. One file is fetched only when it is about to play (public/beats/*.m4a).
  const BEATS = {
    chin: ['01', '02', '03', '04', '05', '06', '07', '09', '10', '11', '12', '14', '15', '16', '18', '19'].map((n) => 'beats/chin-' + n + '.m4a'),
    over: ['01', '02', '03'].map((n) => 'beats/over-' + n + '.m4a'),
    win: ['01', '02', '03'].map((n) => 'beats/win-' + n + '.m4a'),
    close: ['beats/close-01.m4a'],
    // Dec 29, 2026 (Dannel): his own beat when anyone at the table makes a false close.
    falseClose: ['beats/false-close-01.m4a'],
  };
  const BEAT_GAIN = 0.55;
  const beatBags = { chin: [], over: [], win: [], close: [], falseClose: [] };
  let beatLast = { chin: null, over: null, win: null, close: null, falseClose: null };
  let beatNow = null;
  let beatPending = 0; // a beat is being fetched
  function beatBusy() { return !!beatNow || beatPending > 0; }
  function shuffled(list, rand = Math.random) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  // Next file from a kind's bag; a fresh bag never starts with the last one played.
  function nextBeat(kind, rand) {
    const bag = beatBags[kind];
    if (!bag.length) {
      let fresh = shuffled(BEATS[kind], rand);
      if (fresh.length > 1 && fresh[0] === beatLast[kind]) fresh.push(fresh.shift());
      bag.push(...fresh);
    }
    beatLast[kind] = bag.shift();
    return beatLast[kind];
  }
  // Which beat a new view calls for, if any. Never on the first view of a tab
  // for a game over (a refresh must not replay it); the opener is allowed then,
  // and the page keeps it to once per table with openerSeen.
  function beatForView(prev, next) {
    if (!next || !next.started) return null;
    const same = prev && prev.code === next.code && prev.started;
    if (same) {
      const was = new Map((prev.scoreboard || []).map((p) => [p.id, p.eliminatedRank || 0]));
      const me = Array.isArray(next.opponents) ? next.opponents.find((o) => o && o.isYou) : null;
      const mySeat = me && typeof me.seat === 'number' ? me.seat : null;
      if (mySeat !== null) {
        const myRow = (next.scoreboard || [])[mySeat];
        const myPrev = myRow ? (was.get(myRow.id) || 0) : 0;
        const myNow = myRow ? (myRow.eliminatedRank || 0) : 0;
        if (!prev.gameOver && next.gameOver) {
          const iWon = next.winnerSeat != null
            ? next.winnerSeat === mySeat
            : ((me && next.winner != null && me.name === next.winner) || (!!myRow && myNow === 0));
          if (iWon) return 'win';
          if (myPrev === 0) return 'over';
          return null;
        }
        if (myNow > 0 && myPrev === 0) return 'over';
      } else {
        if ((next.scoreboard || []).some((p) => (p.eliminatedRank || 0) > 0 && was.get(p.id) === 0)) return 'over';
      }
    }
    // Legal close: the close step, or the table entering lay-off. A refresh
    // or first view does not replay it. Game over already returned win/over.
    if (same && !next.gameOver && !next.snap) {
      if (Array.isArray(next.steps) && next.steps.some((s) => s && s.type === 'falseClose')) return 'falseClose';
      const closeStep = Array.isArray(next.steps) ? next.steps.find((s) => s && s.type === 'close') : null;
      const wasLayoff = prev.phase === 'layoff' || !!(prev.layoff && prev.layoff.phase === 'layoff');
      const nowLayoff = next.phase === 'layoff' || !!(next.layoff && next.layoff.phase === 'layoff');
      if (closeStep || (!wasLayoff && nowLayoff)) {
        // Dec 31, 2026 (Dannel): the close beat is for everyone else at the table, not the closer.
        const order = next.layoff && Array.isArray(next.layoff.order) ? next.layoff.order : null;
        const closer = closeStep && typeof closeStep.seat === 'number' ? closeStep.seat : (order ? order[0] : null);
        const me = Array.isArray(next.opponents) ? next.opponents.find((o) => o && o.isYou) : null;
        if (me && typeof me.seat === 'number' && closer === me.seat) return null;
        return 'close';
      }
    }
    if (next.gameOver || next.roundEnd) return null;
    const hand = (next.roundHistory || []).length;
    // Every shuffle (Dec 15, 2026, Dannel): a chin as each new hand is dealt.
    if (!same) return hand ? null : 'chin';
    if (!prev.gameOver && !prev.roundEnd && (prev.roundHistory || []).length === hand) return null;
    return 'chin';
  }
  // The close beats are kept decoded, so they start the moment they are called for.
  // Dec 31, 2026 (Dannel): the close beat must sound the instant the closer closes,
  // so it is fetched and decoded ahead, as each hand's intro plays.
  const beatBufs = {};
  function beatBuffer(url) {
    if (!beatBufs[url]) {
      beatBufs[url] = fetch(url).then((r) => r.arrayBuffer()).then((b) => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no)));
      beatBufs[url].catch(() => { delete beatBufs[url]; });
    }
    return beatBufs[url];
  }
  function preloadCloseBeats() {
    if (!ctx) return;
    for (const url of [...BEATS.close, ...BEATS.falseClose]) beatBuffer(url).catch(() => {});
  }
  function playBeat(kind) {
    if (kind === 'chin') { ambNextRound(); preloadCloseBeats(); }
    if (muted || !ctx || !BEATS[kind]) return false;
    if (root.document && root.document.hidden) return false;
    ambStop();
    const url = nextBeat(kind);
    wake();
    beatPending++;
    const kept = kind === 'close' || kind === 'falseClose'; // short; the long beats are not kept in memory
    (kept ? beatBuffer(url) : fetch(url).then((r) => r.arrayBuffer()).then((b) => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no)))).then((buf) => {
      if (muted || !ctx) return;
      if (beatNow) { try { beatNow.stop(); } catch (_) { /* already ended */ } }
      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      g.gain.value = BEAT_GAIN;
      src.buffer = buf; src.connect(g); g.connect(master);
      src.onended = () => { if (beatNow === src) beatNow = null; };
      src.start(ctx.currentTime + 0.02);
      beatNow = src;
    }).catch(() => {}).finally(() => { beatPending--; });
    return true;
  }

  // ---- Red Hot Shuffled Play reveal tracks (Dec 20, 2026, Dannel) ----
  // Six one-shot 6-hit cues, not background loops. One is picked at random
  // when a player enters a Red Hot waiting room and played once (loop=false).
  // Each hit is timed to one shuffled-reveal lock-in. Repeated waiting-room
  // polls never start a second instance.
  const RED_HOT_WAIT_TRACKS = [1, 2, 3, 4, 5, 6].map((n) => 'beats/red-hot-wait-' + n + '.m4a');
  const RED_HOT_WAIT_CUES = Object.freeze({
    'beats/red-hot-wait-1.m4a': Object.freeze([800, 5250, 9600, 13450, 15650, 21650]),
    'beats/red-hot-wait-2.m4a': Object.freeze([800, 5300, 9500, 13450, 15650, 21600]),
    'beats/red-hot-wait-3.m4a': Object.freeze([800, 5250, 9600, 13450, 15600, 21600]),
    'beats/red-hot-wait-4.m4a': Object.freeze([850, 5300, 10200, 13500, 16200, 21650]),
    'beats/red-hot-wait-5.m4a': Object.freeze([850, 5300, 9100, 14000, 16450, 21650]),
    'beats/red-hot-wait-6.m4a': Object.freeze([850, 4800, 9150, 13500, 15650, 21700]),
  });
  const RED_HOT_WAIT_GAIN = 0.45;
  const RED_HOT_WAIT_FADE_MS = 280;
  // Tiny silent WAV used only to unlock the reused wait Audio element on iOS
  // during the tap, before the waiting-room poll can set the real track.
  const WAIT_UNLOCK_SRC = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
  let waitEl = null;
  let waitTrack = null;
  let waitWanted = false;
  let waitPlaying = false;
  let waitStarting = false;
  let waitGen = 0;
  let waitFadeTimer = null;
  let waitLastView = null;
  let waitSessionCode = null;
  let waitPausedForHide = false;
  let waitPlayFailed = false;
  let waitSessionStarted = false;
  let waitPlayPromise = null;
  let waitUnlocking = false;

  function isRedHotWaitingView(view) {
    return !!(view && view.shuffledPlay && !view.started);
  }
  function pickRedHotWaitTrack(rand) {
    const r = typeof rand === 'function' ? rand : Math.random;
    const i = Math.floor((r() || 0) * RED_HOT_WAIT_TRACKS.length);
    return RED_HOT_WAIT_TRACKS[Math.max(0, Math.min(RED_HOT_WAIT_TRACKS.length - 1, i))];
  }
  function cuesForRedHotWaitTrack(track) {
    const cues = RED_HOT_WAIT_CUES[track];
    return cues ? cues.slice() : null;
  }
  function redHotWaitHoldsFloor() {
    return !!(waitWanted && isRedHotWaitingView(waitLastView) && (waitPlaying || waitStarting));
  }
  function isRedHotWaitPlaying() {
    return !!(waitEl && waitPlaying && !waitEl.paused);
  }
  function redHotWaitCurrent() { return waitTrack; }
  function redHotWaitNowMs() {
    if (!waitEl || typeof waitEl.currentTime !== 'number') return 0;
    return waitEl.currentTime * 1000;
  }
  function redHotWaitLiveCount() {
    if (!waitEl) return 0;
    return (!waitEl.paused && (waitPlaying || waitStarting)) ? 1 : 0;
  }
  function redHotWaitLoop() { return !!(waitEl && waitEl.loop); }
  function whenRedHotWaitPlaying() {
    if (waitPlayPromise) return waitPlayPromise;
    return Promise.resolve(isRedHotWaitPlaying());
  }
  function cancelWaitFade() {
    if (waitFadeTimer) { clearInterval(waitFadeTimer); waitFadeTimer = null; }
  }
  function makeWaitAudio() {
    const Ctor = root.Audio;
    if (typeof Ctor !== 'function') return null;
    try {
      const el = new Ctor();
      el.loop = false;
      el.preload = 'auto';
      el.volume = RED_HOT_WAIT_GAIN;
      el.playsInline = true;
      el.muted = false;
      if (el.setAttribute) {
        el.setAttribute('playsinline', '');
        el.setAttribute('webkit-playsinline', '');
      }
      attachWaitEl(el);
      return el;
    } catch (_) { return null; }
  }
  function attachWaitEl(el) {
    const doc = root.document;
    if (!doc || !doc.body || !el || el.parentNode) return;
    try {
      if (el.setAttribute) el.setAttribute('aria-hidden', 'true');
      if (el.style) el.style.cssText = 'position:absolute;width:0;height:0;opacity:0;pointer-events:none';
      doc.body.appendChild(el);
    } catch (_) { /* fake documents in tests have no body */ }
  }
  function isUnlockSrc(src) {
    const s = String(src || '');
    return !s || s === WAIT_UNLOCK_SRC || s.indexOf('data:audio/wav') !== -1;
  }
  // iOS Safari ties HTML audio permission to the element, and only while
  // play() runs inside the tap. Create and prime waitEl here so a later
  // waiting-room poll can start the real track after the network hop.
  function primeRedHotWait() {
    if (muted) return false;
    if (root.document && root.document.hidden) return false;
    if (!waitEl) waitEl = makeWaitAudio();
    if (!waitEl) return false;
    attachWaitEl(waitEl);
    if (waitPlaying || waitStarting) return true;
    // A real track is already chosen: this tap should retry playback, not
    // replace the song with the silent unlock clip.
    if (waitTrack && waitWanted) return true;
    try {
      waitUnlocking = true;
      waitEl.muted = true;
      waitEl.volume = 0;
      if (isUnlockSrc(waitEl.src)) waitEl.src = WAIT_UNLOCK_SRC;
      const playResult = waitEl.play();
      const finish = () => {
        waitUnlocking = false;
        if (!waitEl) return;
        if (waitPlaying || waitStarting || waitWanted) {
          try { waitEl.muted = false; } catch (_) { /* ignore */ }
          try { waitEl.volume = RED_HOT_WAIT_GAIN; } catch (_) { /* ignore */ }
          return;
        }
        try { waitEl.pause(); } catch (_) { /* ignore */ }
        try { waitEl.currentTime = 0; } catch (_) { /* ignore */ }
        try { waitEl.muted = false; } catch (_) { /* ignore */ }
        try { waitEl.volume = RED_HOT_WAIT_GAIN; } catch (_) { /* ignore */ }
      };
      if (playResult && typeof playResult.then === 'function') {
        playResult.then(finish).catch(() => {
          waitUnlocking = false;
          try { if (waitEl) waitEl.muted = false; } catch (_) { /* ignore */ }
          try { if (waitEl) waitEl.volume = RED_HOT_WAIT_GAIN; } catch (_) { /* ignore */ }
        });
      } else finish();
      return true;
    } catch (_) {
      waitUnlocking = false;
      return false;
    }
  }
  function armWaitPlay(el, gen) {
    waitStarting = true;
    waitPlaying = false;
    let playResult;
    try { playResult = el.play(); } catch (_) {
      if (gen === waitGen) {
        waitStarting = false;
        waitPlaying = false;
        waitPlayFailed = true;
      }
      waitPlayPromise = Promise.resolve(false);
      return waitPlayPromise;
    }
    if (playResult && typeof playResult.then === 'function') {
      waitPlayPromise = playResult.then(() => {
        if (gen !== waitGen) return false;
        waitStarting = false;
        waitPlaying = true;
        waitPlayFailed = false;
        ambStop();
        return true;
      }).catch(() => {
        if (gen !== waitGen) return false;
        waitStarting = false;
        waitPlaying = false;
        waitPlayFailed = true;
        return false;
      });
      return waitPlayPromise;
    }
    waitStarting = false;
    waitPlaying = true;
    waitPlayPromise = Promise.resolve(true);
    return waitPlayPromise;
  }
  function startRedHotWait(rand) {
    if (muted) return false;
    if (root.document && root.document.hidden) return false;
    if (!waitWanted) return false;
    if (waitSessionStarted && waitTrack) return !waitPlayFailed;
    if (waitEl && (waitPlaying || waitStarting) && waitTrack) return true;
    ambStop();
    cancelWaitFade();
    if (!waitTrack) waitTrack = pickRedHotWaitTrack(rand);
    if (!waitEl) waitEl = makeWaitAudio();
    if (!waitEl) {
      waitPlayFailed = true;
      waitPlayPromise = Promise.resolve(false);
      return false;
    }
    waitSessionStarted = true;
    waitPlayFailed = false;
    waitUnlocking = false;
    const gen = ++waitGen;
    try {
      waitEl.loop = false;
      try { waitEl.muted = false; } catch (_) { /* ignore */ }
      // Root-absolute so /es/ does not resolve to /es/beats/... (404).
      waitEl.src = waitTrack.charAt(0) === '/' ? waitTrack : '/' + waitTrack;
      waitEl.volume = RED_HOT_WAIT_GAIN;
      try { waitEl.currentTime = 0; } catch (_) { /* some fakes lack currentTime */ }
      waitEl.onended = () => {
        if (waitEl && gen === waitGen) {
          waitPlaying = false;
          waitStarting = false;
          ambSync();
        }
      };
    } catch (_) {
      waitPlayFailed = true;
      waitPlayPromise = Promise.resolve(false);
      return false;
    }
    armWaitPlay(waitEl, gen);
    return true;
  }
  function haltWaitEl(el) {
    if (!el) return;
    try { el.pause(); } catch (_) { /* already stopped */ }
    try { el.currentTime = 0; } catch (_) { /* ignore */ }
    try { el.volume = RED_HOT_WAIT_GAIN; } catch (_) { /* ignore */ }
    try { el.loop = false; } catch (_) { /* ignore */ }
  }
  function stopRedHotWait(opts) {
    const immediate = !!(opts && opts.immediate);
    waitPlaying = false;
    waitStarting = false;
    waitPausedForHide = false;
    waitPlayPromise = null;
    const gen = ++waitGen;
    cancelWaitFade();
    const el = waitEl;
    if (!el) {
      if (!waitWanted) waitTrack = null;
      ambSync();
      return;
    }
    if (immediate || el.paused) {
      haltWaitEl(el);
      if (!waitWanted) waitTrack = null;
      ambSync();
      return;
    }
    const startVol = typeof el.volume === 'number' ? el.volume : RED_HOT_WAIT_GAIN;
    const steps = 6;
    let i = 0;
    waitFadeTimer = setInterval(() => {
      if (gen !== waitGen) { cancelWaitFade(); return; }
      i++;
      try { el.volume = Math.max(0, startVol * (1 - i / steps)); } catch (_) { /* ignore */ }
      if (i >= steps) {
        cancelWaitFade();
        haltWaitEl(el);
        if (!waitWanted) waitTrack = null;
        ambSync();
      }
    }, Math.max(16, Math.round(RED_HOT_WAIT_FADE_MS / steps)));
  }
  function pauseRedHotWaitForHide() {
    if (!waitEl || (!waitPlaying && !waitStarting)) return;
    waitPausedForHide = true;
    waitPlaying = false;
    waitStarting = false;
    cancelWaitFade();
    try { waitEl.pause(); } catch (_) { /* ignore */ }
  }
  function retryRedHotWait() {
    if (!waitWanted || muted) return;
    if (root.document && root.document.hidden) return;
    if (!isRedHotWaitingView(waitLastView)) return;
    if (waitPausedForHide && waitEl && waitTrack) {
      waitPausedForHide = false;
      armWaitPlay(waitEl, waitGen);
      return;
    }
    if (waitEl && (waitPlaying || waitStarting) && waitTrack) return;
    // Autoplay can fail when the waiting-room poll starts the track after the
    // tap that entered the room. A later tap must be allowed to start it.
    if (waitPlayFailed && waitEl && waitTrack) {
      waitPlayFailed = false;
      armWaitPlay(waitEl, waitGen);
      return;
    }
    if (waitSessionStarted) return;
    startRedHotWait();
  }
  function syncRedHotWait(view, rand) {
    waitLastView = view || null;
    const inWait = isRedHotWaitingView(view);
    if (!inWait) {
      waitWanted = false;
      waitSessionCode = null;
      waitPausedForHide = false;
      waitSessionStarted = false;
      waitPlayFailed = false;
      if (waitEl || waitPlaying || waitStarting || waitTrack) stopRedHotWait({ immediate: true });
      else ambSync();
      return false;
    }
    const code = view.code || '';
    if (waitSessionCode !== code) {
      waitSessionCode = code;
      waitTrack = null;
      waitWanted = true;
      waitSessionStarted = false;
      waitPlayFailed = false;
      waitPlayPromise = null;
      if (waitEl || waitPlaying || waitStarting) stopRedHotWait({ immediate: true });
    }
    waitWanted = true;
    if (muted) {
      if (waitEl && (waitPlaying || waitStarting)) stopRedHotWait({ immediate: true });
      return false;
    }
    if (root.document && root.document.hidden) return false;
    if (waitSessionStarted && waitTrack) {
      if (waitPlaying || waitStarting) ambStop();
      return !waitPlayFailed;
    }
    return startRedHotWait(rand);
  }

  if (root.addEventListener) {
    for (const ev of ['pointerdown', 'touchend', 'keydown']) {
      root.addEventListener(ev, unlock, { passive: true, capture: true });
    }
  }
  if (root.document && root.document.addEventListener) root.document.addEventListener('visibilitychange', onVisibility);

  const api = { soundForStep, shouldShuffle, shouldTimeUpChime, schedule, play, isMuted, setMuted, unlock, NAMES, MUTE_KEY,
    setAmbienceWanted, isAmbienceOff, isAmbiencePlaying, setAmbienceOff, ambSync, AMB_KEY, AMB_GAIN, AMB_GAP_MS, AMB_FADE_IN_S, AMB_URL, AMB_URLS, AMB_WAIT_URL, ambNextRound, AMB_URLS,
    BEATS, beatForView, nextBeat, playBeat,
    RED_HOT_WAIT_TRACKS, RED_HOT_WAIT_CUES, RED_HOT_WAIT_GAIN, RED_HOT_WAIT_FADE_MS,
    isRedHotWaitingView, pickRedHotWaitTrack, cuesForRedHotWaitTrack, syncRedHotWait, stopRedHotWait,
    primeRedHotWait, isRedHotWaitPlaying, redHotWaitCurrent, redHotWaitNowMs, redHotWaitLiveCount, redHotWaitLoop,
    whenRedHotWaitPlaying };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChinchonSound = api;
})(typeof window !== 'undefined' ? window : globalThis);
