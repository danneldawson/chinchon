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

  // A new deal in the same room: the round-over pause (roundEnd) gave way to
  // a live round, or a rematch dealt after a game over. Never on the first
  // view (a fresh tab or a reconnect), so joining late or refreshing does not
  // replay a shuffle; never on an ordinary poll of the same round.
  function shouldShuffle(prev, next) {
    if (!prev || !next || !prev.started || !next.started) return false;
    if (prev.code !== next.code || next.gameOver || next.roundEnd) return false;
    if (next.phase !== 'draw' && next.phase !== 'discard') return false;
    return !!prev.roundEnd || !!prev.gameOver;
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
    if (!ctx || muted) return;
    if (root.document.hidden) { ambStop(); if (ctx.state === 'running') ctx.suspend().catch(() => {}); }
    else { wake(); ambSync(); }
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
    if (muted) ambStop();
    if (muted && ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
    if (!muted) unlock();
    ambSync();
    return muted;
  }

  // ---- card-room background (Dec 14, 2026, Dannel) ----
  // Real recordings of the room around the table: betting chips, coins, dice, a drink poured, ice in a glass,
  // a slot machine far off, and someone walking past and away. No voices,
  // and no card sounds: those belong to the player's own table (Dannel).
  // All clips live in one small mono sprite (public/ambience.m4a, CC0, built by
  // tools/ambience/build.py), fetched only the first time the background
  // plays. Everything goes through one distance chain (low-pass and a short,
  // dark echo) over a faint far-off hiss, so it sits well behind the table.
  // A light half-second scheduler runs only while wanted, unmuted and visible.
  const AMB_KEY = 'chinchon-ambience-off';
  const AMB_GAIN = 0.3;
  let ambOff = false;
  try { ambOff = root.localStorage && root.localStorage.getItem(AMB_KEY) === '1'; } catch (_) { /* private mode */ }
  let ambWanted = () => false;
  let amb = null;      // { bus, far, tone, timer, next }
  let sprite = null;   // { buffer, map: { name: [[offset, secs], ...] } }
  let spriteLoading = null;
  const ambRand = Math.random;

  function pan(c, out, x) {
    if (!c.createStereoPanner) return out;
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, x));
    p.connect(out);
    return p;
  }
  function loadSprite(c) {
    if (sprite || spriteLoading || !root.fetch) return spriteLoading;
    spriteLoading = Promise.all([
      root.fetch('ambience.json').then((r) => r.json()),
      root.fetch('ambience.m4a').then((r) => r.arrayBuffer()).then((b) => new Promise((ok, no) => c.decodeAudioData(b, ok, no))),
    ]).then(([map, buffer]) => { sprite = { map, buffer }; })
      .catch(() => { spriteLoading = null; }); // offline: try again next time
    return spriteLoading;
  }
  // Play one random take of `name` at time t; returns how long it lasts.
  function clip(c, out, name, t, rate = 0.94 + ambRand() * 0.12) {
    const takes = sprite && sprite.map[name];
    if (!takes || !takes.length) return 0;
    const [off, secs] = takes[Math.floor(ambRand() * takes.length)];
    const s = c.createBufferSource();
    s.buffer = sprite.buffer;
    s.playbackRate.value = rate;
    s.connect(out);
    s.start(t, off, secs);
    return secs / rate;
  }
  const AMB_EVENTS = {
    coins(c, out, t) { return clip(c, out, 'coins', t); },
    // Betting chips pushed in, collected, stacked: two or three handfuls.
    chips(c, out, t) {
      let d = 0;
      for (let k = 1 + Math.floor(ambRand() * 3); k > 0; k--) d += clip(c, out, 'chips', t + d) + 0.15 + ambRand() * 0.4;
      return d;
    },
    dice(c, out, t) { return clip(c, out, 'dice', t); },
    pour(c, out, t) { return clip(c, out, 'pour', t, 0.97 + ambRand() * 0.06); },
    ice(c, out, t) { return clip(c, out, 'ice', t, 0.97 + ambRand() * 0.06); },
    // The slot machine is the furthest thing in the room: darker and quieter.
    slot(c, out, t) {
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
      lp.connect(out);
      return clip(c, lp, 'slot', t, 1);
    },
    // Someone walks past: steps come closer, cross the room, then fade away,
    // getting quieter and duller as they go.
    steps(c, out, t) {
      const n = 9 + Math.floor(ambRand() * 5);
      const from = ambRand() < 0.5 ? -0.9 : 0.9;
      const pace = 0.5 + ambRand() * 0.08;
      const peak = Math.floor(n * 0.35);
      for (let k = 0; k < n; k++) {
        const x = k <= peak ? 0.35 + 0.65 * (k / peak) : Math.pow(0.78, k - peak); // near, then away
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600 + 3000 * x;
        const g = c.createGain(); g.gain.value = x;
        lp.connect(g); g.connect(pan(c, out, from - (from * 1.6 * k) / n));
        clip(c, lp, 'step', t + k * pace + (ambRand() - 0.5) * 0.04);
      }
      return n * pace;
    },
  };
  const AMB_NAMES = Object.keys(AMB_EVENTS);
  // Rough share of each event and how loud each one is (its distance).
  const AMB_WEIGHTS = { coins: 1, chips: 3, dice: 1, pour: 1, ice: 1, slot: 0.7, steps: 1.5 };
  const AMB_LEVEL = { coins: 0.4, chips: 0.45, dice: 0.35, pour: 0.45, ice: 0.5, slot: 0.3, steps: 0.75 };
  function pickAmbEvent(r) {
    const total = AMB_NAMES.reduce((a, n) => a + AMB_WEIGHTS[n], 0);
    let x = r * total;
    for (const n of AMB_NAMES) { x -= AMB_WEIGHTS[n]; if (x < 0) return n; }
    return AMB_NAMES[0];
  }

  function ambStart() {
    if (amb || !ctx) return;
    const c = ctx;
    loadSprite(c);
    const bus = c.createGain();
    bus.gain.setValueAtTime(0.0001, c.currentTime);
    bus.gain.exponentialRampToValueAtTime(AMB_GAIN, c.currentTime + 2.5); // fade in
    bus.connect(master);
    // Distance: a low-pass and a short, dark echo for the room.
    const far = c.createBiquadFilter();
    far.type = 'lowpass'; far.frequency.value = 3000; far.Q.value = 0.5;
    const dly = c.createDelay(0.5); dly.delayTime.value = 0.13;
    const fb = c.createGain(); fb.gain.value = 0.3;
    const wet = c.createBiquadFilter(); wet.type = 'lowpass'; wet.frequency.value = 1400;
    far.connect(bus); far.connect(dly); dly.connect(wet); wet.connect(fb); fb.connect(dly); wet.connect(bus);
    // Room tone (Dannel: "make silent gaps filled slightly ... just low white
    // noise in the very far"): a faint, distant hiss under everything, so the
    // gaps between sounds are never dead silent.
    const tone = c.createBufferSource();
    tone.buffer = noise(c); tone.loop = true;
    const tlp = c.createBiquadFilter(); tlp.type = 'lowpass'; tlp.frequency.value = 1200; tlp.Q.value = 0.3;
    const thp = c.createBiquadFilter(); thp.type = 'highpass'; thp.frequency.value = 120;
    const tg = c.createGain(); tg.gain.value = 0.1;
    tone.connect(tlp); tlp.connect(thp); thp.connect(tg); tg.connect(bus);
    tone.start(c.currentTime, 0.41);
    amb = { bus, far, tone, next: c.currentTime + 2 + ambRand() * 3, timer: null };
    amb.timer = setInterval(() => ambTick(), 500);
  }
  function ambStop() {
    if (!amb) return;
    const a = amb; amb = null;
    clearInterval(a.timer);
    try {
      const t = ctx.currentTime;
      a.bus.gain.cancelScheduledValues(t);
      a.bus.gain.setTargetAtTime(0.0001, t, 0.3);
      setTimeout(() => { try { a.tone.stop(); } catch (_) {} try { a.bus.disconnect(); } catch (_) {} }, 1500);
    } catch (_) { /* context gone */ }
  }
  // Offline preview: render `secs` of the background on any context (tests,
  // the audition files), given an already-decoded sprite. `order` plays the
  // named events in that order instead of at random.
  function renderAmbience(c, out, secs, opts = {}) {
    const saved = { ctx, master, amb, sprite };
    ctx = c; master = out; amb = null;
    if (opts.sprite) sprite = opts.sprite;
    const order = opts.order ? opts.order.slice() : null;
    const realSet = root.setInterval;
    try {
      root.setInterval = () => 0;
      ambStart();
      amb.next = 1.5;
      if (order) amb.order = order;
      for (let t = 0; t < secs; t += 0.5) ambTick(t);
    } finally {
      root.setInterval = realSet;
      ({ ctx, master, amb, sprite } = saved);
    }
  }
  // Every half second: fire the next far-off event when it is due
  // (1.5 to 5 seconds after the last one ends).
  function ambTick(at) {
    if (!amb || !ctx) return;
    if (at == null && !ambWanted()) { ambStop(); return; }
    const now = at == null ? ctx.currentTime : at;
    if (now < amb.next) return;
    if (!sprite) { amb.next = now + 1; return; } // still loading
    const name = (amb.order && amb.order.shift()) || pickAmbEvent(ambRand());
    const g = ctx.createGain();
    g.gain.value = AMB_LEVEL[name] * (0.7 + ambRand() * 0.5); // each table at its own distance
    g.connect(name === 'steps' ? amb.far : pan(ctx, amb.far, ambRand() * 1.6 - 0.8));
    const len = AMB_EVENTS[name](ctx, g, now + 0.05);
    amb.next = now + len + 1.5 + ambRand() * 3.5;
  }
  // Start or stop the background to match what is wanted right now.
  function ambSync() {
    const on = !muted && !ambOff && !!ctx && !(root.document && root.document.hidden) && !!ambWanted();
    if (on) { wake(); ambStart(); } else ambStop();
  }
  function setAmbienceWanted(fn) { ambWanted = typeof fn === 'function' ? fn : () => false; ambSync(); }
  function isAmbienceOff() { return ambOff; }
  function setAmbienceOff(off) {
    ambOff = !!off;
    try { root.localStorage && root.localStorage.setItem(AMB_KEY, ambOff ? '1' : '0'); } catch (_) { /* private mode */ }
    ambSync();
    return ambOff;
  }

  // ---- Dannel's beats (Dec 14, 2026, Dannel) ----
  // His own GarageBand beats: a "chin" plays whole as every hand is dealt (was the first hand of
  // a table is dealt (never on later shuffles), and a game over plays, whole,
  // when someone goes above 101. Each kind is a shuffled bag: no fixed order
  // and no repeat until every beat has played. One file is fetched only when
  // it is about to play (public/beats/*.m4a).
  const BEATS = {
    chin: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11'].map((n) => 'beats/chin-' + n + '.m4a'),
    over: ['01', '02', '03'].map((n) => 'beats/over-' + n + '.m4a'),
  };
  const BEAT_GAIN = 0.55;
  const beatBags = { chin: [], over: [] };
  let beatLast = { chin: null, over: null };
  let beatNow = null;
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
      if ((next.scoreboard || []).some((p) => (p.eliminatedRank || 0) > 0 && was.get(p.id) === 0)) return 'over';
    }
    if (next.gameOver || next.roundEnd) return null;
    const hand = (next.roundHistory || []).length;
    // Every shuffle (Dec 15, 2026, Dannel): a chin as each new hand is dealt.
    if (!same) return hand ? null : 'chin';
    if (!prev.gameOver && !prev.roundEnd && (prev.roundHistory || []).length === hand) return null;
    return 'chin';
  }
  function playBeat(kind) {
    if (muted || !ctx || !BEATS[kind]) return false;
    if (root.document && root.document.hidden) return false;
    const url = nextBeat(kind);
    wake();
    fetch(url).then((r) => r.arrayBuffer()).then((b) => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no))).then((buf) => {
      if (muted || !ctx) return;
      if (beatNow) { try { beatNow.stop(); } catch (_) { /* already ended */ } }
      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      g.gain.value = BEAT_GAIN;
      src.buffer = buf; src.connect(g); g.connect(master);
      src.onended = () => { if (beatNow === src) beatNow = null; };
      src.start(ctx.currentTime + 0.02);
      beatNow = src;
    }).catch(() => {});
    return true;
  }

  if (root.addEventListener) {
    for (const ev of ['pointerdown', 'touchend', 'keydown']) {
      root.addEventListener(ev, unlock, { passive: true, capture: true });
    }
  }
  if (root.document && root.document.addEventListener) root.document.addEventListener('visibilitychange', onVisibility);

  const api = { soundForStep, shouldShuffle, schedule, play, isMuted, setMuted, unlock, NAMES, MUTE_KEY,
    setAmbienceWanted, renderAmbience, isAmbienceOff, setAmbienceOff, ambSync, pickAmbEvent, AMB_NAMES, AMB_KEY, AMB_GAIN,
    BEATS, beatForView, nextBeat, playBeat };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChinchonSound = api;
})(typeof window !== 'undefined' ? window : globalThis);
