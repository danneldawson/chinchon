// Safari card sounds (Dec 9, 2026, Dannel: "I play in safari"). Safari only
// resumes an AudioContext inside a tap, so an idle suspend left opponents'
// moves silent. The context now stays awake while the tab is visible.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '../public/sound.js'), 'utf8');

function safariWorld() {
  const listeners = {}; const docListeners = {};
  let inGesture = false; const scheduled = [];
  class FakeCtx {
    constructor() { this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 22050; this.destination = {}; if (inGesture) this.state = 'running'; }
    resume() { if (inGesture) this.state = 'running'; return Promise.resolve(); } // Safari: gesture only
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    createGain() { return { gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
    createBufferSource() { const s = { connect() {}, start: () => { if (this.state === 'running') scheduled.push('src'); } }; return s; }
    createBiquadFilter() { return { Q: {}, frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    createOscillator() { return { frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
  }
  const document = { hidden: false, addEventListener: (e, f) => { docListeners[e] = f; } };
  const root = { AudioContext: FakeCtx, document, localStorage: { getItem: () => null, setItem() {} },
    addEventListener: (e, f) => { listeners[e] = f; } };
  const timers = [];
  const sandbox = { window: root, globalThis: root, setTimeout: (f, ms) => { timers.push(f); return timers.length; }, clearTimeout() {}, Promise, Float32Array, Math };
  vm.runInNewContext(SRC, sandbox);
  return {
    S: root.ChinchonSound,
    tap() { inGesture = true; listeners.pointerdown(); inGesture = false; },
    runTimers() { timers.splice(0).forEach(f => f()); },
    hide(h) { document.hidden = h; docListeners.visibilitychange(); },
    scheduled,
  };
}

test('after the first tap, sounds keep playing with no further taps (opponent moves)', () => {
  const w = safariWorld();
  w.tap();
  w.runTimers(); // any idle timer that used to suspend the context
  w.scheduled.length = 0;
  assert.strictEqual(w.S.play('land'), true);
  assert.ok(w.scheduled.length > 0, 'the sound reaches a running context');
});

test('hiding the tab sleeps the context; the next tap wakes it', () => {
  const w = safariWorld();
  w.tap(); w.hide(true); w.hide(false);
  w.tap(); w.scheduled.length = 0;
  w.S.play('swish');
  assert.ok(w.scheduled.length > 0);
});

test('no idle suspend timer is left in sound.js', () => {
  assert.doesNotMatch(SRC, /armIdle|idleTimer/);
  assert.match(SRC, /visibilitychange/);
});
