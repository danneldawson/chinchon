'use strict';

// Guided-hand sound hooks (Dec 24, 2026). Four events:
//   guided_hint, guided_meld, guided_close_ready, guided_win
// Drop custom files in public/sounds/guided/ named after the event, as
// .mp3, .wav or .ogg (see public/sounds/guided/README.md). Missing files
// fall back to a quiet Web Audio blip, or to silence when muted. Nothing
// here throws if a file is absent.

(function (root) {
  const EVENTS = ['guided_hint', 'guided_meld', 'guided_close_ready', 'guided_win'];
  const EXTS = ['.mp3', '.wav', '.ogg'];
  const DIR = '/sounds/guided/';
  const MUTE_KEY = 'chinchon-sound-muted';

  const FALLBACK = {
    guided_hint: { f0: 740, f1: 880, dur: 0.09, gain: 0.045 },
    guided_meld: { f0: 520, f1: 660, dur: 0.12, gain: 0.05 },
    guided_close_ready: { f0: 660, f1: 990, dur: 0.14, gain: 0.05 },
    guided_win: { f0: 523, f1: 784, dur: 0.22, gain: 0.06 },
  };

  function defaultMuted() {
    try {
      if (root.ChinchonSound && typeof root.ChinchonSound.isMuted === 'function') {
        return !!root.ChinchonSound.isMuted();
      }
    } catch (_) { /* ignore */ }
    try {
      return !!(root.localStorage && root.localStorage.getItem(MUTE_KEY) === '1');
    } catch (_) { return false; }
  }

  function createRegistry(opts) {
    const o = opts || {};
    const fetchFn = typeof o.fetch === 'function' ? o.fetch : (typeof root.fetch === 'function' ? root.fetch.bind(root) : null);
    const isMuted = typeof o.isMuted === 'function' ? o.isMuted : defaultMuted;
    const getCtx = typeof o.getCtx === 'function' ? o.getCtx : defaultCtx;
    const cache = Object.create(null); // event -> 'missing' | decoded | Promise
    const played = [];

    function urlsFor(event) {
      return EXTS.map((ext) => DIR + event + ext);
    }

    async function tryFiles(event) {
      if (cache[event] === 'missing') return null;
      if (cache[event] && cache[event] !== 'pending') return cache[event];
      if (!fetchFn) { cache[event] = 'missing'; return null; }
      for (const url of urlsFor(event)) {
        try {
          const res = await fetchFn(url);
          if (!res || !res.ok) continue;
          const buf = await res.arrayBuffer();
          if (!buf || !buf.byteLength) continue;
          cache[event] = { url, buf };
          return cache[event];
        } catch (_) { /* missing or blocked: try the next extension */ }
      }
      cache[event] = 'missing';
      return null;
    }

    function defaultCtx() {
      try {
        const AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return null;
        if (!defaultCtx.ctx) defaultCtx.ctx = new AC();
        return defaultCtx.ctx;
      } catch (_) { return null; }
    }

    function playFallback(event) {
      const spec = FALLBACK[event];
      const ctx = getCtx();
      if (!spec || !ctx) return false;
      try {
        if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(() => {});
        const t = ctx.currentTime || 0;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(spec.f0, t);
        if (osc.frequency.exponentialRampToValueAtTime) {
          osc.frequency.exponentialRampToValueAtTime(spec.f1, t + spec.dur);
        }
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(spec.gain, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + spec.dur);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + spec.dur + 0.02);
        return true;
      } catch (_) { return false; }
    }

    async function playFile(hit) {
      const ctx = getCtx();
      if (!ctx || !hit || !hit.buf) return false;
      try {
        if (ctx.state === 'suspended' && ctx.resume) await ctx.resume().catch(() => {});
        const decoded = await new Promise((ok, no) => {
          try { ctx.decodeAudioData(hit.buf.slice(0), ok, no); } catch (e) { no(e); }
        });
        const src = ctx.createBufferSource();
        const g = ctx.createGain();
        g.gain.value = 0.55;
        src.buffer = decoded;
        src.connect(g);
        g.connect(ctx.destination);
        src.start((ctx.currentTime || 0) + 0.01);
        return true;
      } catch (_) { return false; }
    }

    async function play(event) {
      try {
        if (!EVENTS.includes(event)) return false;
        if (isMuted()) return false;
        if (root.document && root.document.hidden) return false;
        played.push(event);
        const hit = await tryFiles(event);
        if (hit && await playFile(hit)) return true;
        return playFallback(event);
      } catch (_) { return false; }
    }

    return {
      EVENTS: EVENTS.slice(),
      urlsFor,
      play,
      isMuted,
      _cache: cache,
      _played: played,
    };
  }

  const registry = createRegistry();
  const api = {
    EVENTS,
    EXTS,
    DIR,
    createRegistry,
    play: (event) => registry.play(event),
    urlsFor: (event) => registry.urlsFor(event),
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GuidedSounds = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
