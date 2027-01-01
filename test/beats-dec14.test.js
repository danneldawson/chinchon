// Dannel's beats (Dec 14, 2026): a chin as a table's first hand is dealt,
// a game over when someone goes above 101, each from a shuffled bag.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../public/sound.js');
const SOUND_SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'sound.js'), 'utf8');

const sb = (ranks) => ranks.map((r, i) => ({ id: 's' + i, eliminatedRank: r }));
const v = (o) => ({ code: 'ABCD', started: true, gameOver: false, roundEnd: false, roundHistory: [], scoreboard: sb([0, 0, 0]), ...o });

test('every beat file exists', () => {
  for (const f of [...S.BEATS.chin, ...S.BEATS.over, ...S.BEATS.close]) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', f)), f);
  assert.strictEqual(S.BEATS.chin.length, 16);
  assert.strictEqual(S.BEATS.over.length, 3);
  assert.deepStrictEqual([...S.BEATS.close], ['beats/close-01.m4a']);
});

// Dec 31, 2026: Dannel deleted chin-08 (same as chin-07), chin-13 and chin-17.
test('chin shuffle bag is chin-01.m4a through chin-19.m4a without chin-08, 13 and 17, each present and non-empty', () => {
  const expected = Array.from({ length: 19 }, (_, i) => 'beats/chin-' + String(i + 1).padStart(2, '0') + '.m4a').filter((f) => !['beats/chin-08.m4a', 'beats/chin-13.m4a', 'beats/chin-17.m4a'].includes(f));
  assert.deepStrictEqual([...S.BEATS.chin], expected);
  assert.strictEqual(S.BEATS.chin.length, 16);
  for (const f of S.BEATS.chin) {
    const full = path.join(__dirname, '..', 'public', f);
    assert.ok(fs.existsSync(full), f);
    assert.ok(fs.statSync(full).size > 0, f + ' is empty');
  }
});

test('close beat file is present and non-empty', () => {
  const f = 'beats/close-01.m4a';
  const full = path.join(__dirname, '..', 'public', f);
  assert.ok(S.BEATS.close.includes(f), f);
  assert.ok(fs.existsSync(full), f);
  assert.ok(fs.statSync(full).size > 0, f + ' is empty');
});

test('a close triggers the close beat, unless the close also ends the match', () => {
  const layoff = { phase: 'layoff', closerIndex: 0 };
  assert.strictEqual(S.beatForView(v({ phase: 'discard' }), v({ phase: 'layoff', layoff })), 'close');
  assert.strictEqual(S.beatForView(v({ phase: 'arrange' }), v({ phase: 'layoff', layoff })), 'close');
  assert.strictEqual(S.beatForView(v({ phase: 'discard' }), v({ phase: 'discard', steps: [{ type: 'close', seat: 1 }] })), 'close');
  assert.strictEqual(S.beatForView(v({ phase: 'discard' }), v({ phase: 'roundEnd', roundEnd: true, roundHistory: [{}], steps: [{ type: 'close', seat: 0 }] })), 'close');
  assert.strictEqual(S.beatForView(v({ phase: 'layoff', layoff }), v({ phase: 'layoff', layoff })), null); // later lay-off poll
  assert.strictEqual(S.beatForView(null, v({ phase: 'layoff', layoff, roundHistory: [{}] })), null); // refresh mid lay-off
  assert.strictEqual(S.beatForView(v({ phase: 'discard' }), v({ phase: 'discard', steps: [{ type: 'falseClose', seat: 0 }] })), 'falseClose'); // Dec 29: Dannel's own false-close beat
  const opps = (mine) => [0, 1, 2].map((seat) => ({ seat, name: 'P' + seat, isYou: seat === mine }));
  const overClose = { gameOver: true, winner: 'P0', winnerSeat: 0, scoreboard: sb([0, 0, 0]), steps: [{ type: 'close', seat: 0 }], opponents: opps(0) };
  assert.strictEqual(S.beatForView(v({ opponents: opps(0) }), v(overClose)), 'win', 'winning close plays win, not close');
  assert.strictEqual(S.beatForView(v({ opponents: opps(1) }), v({ ...overClose, opponents: opps(1) })), 'over', 'losing close plays over, not close');
});

test('chin plays on the first hand of a table, not on later hands', () => {
  assert.strictEqual(S.beatForView({ code: 'ABCD', started: false }, v()), 'chin');
  assert.strictEqual(S.beatForView(null, v()), 'chin');
  assert.strictEqual(S.beatForView(v(), v()), null); // an ordinary poll
  assert.strictEqual(S.beatForView(v({ roundEnd: true, roundHistory: [{}] }), v({ roundHistory: [{}] })), 'chin'); // every shuffle (Dec 15)
  assert.strictEqual(S.beatForView(v({ roundHistory: [{}] }), v({ roundHistory: [{}, {}] })), 'chin'); // next hand, end view missed
  assert.strictEqual(S.beatForView(v({ roundHistory: [{}] }), v({ roundHistory: [{}] })), null); // poll mid-hand
  assert.strictEqual(S.beatForView(v(), v({ roundEnd: true, roundHistory: [{}] })), null); // hand ends
  assert.strictEqual(S.beatForView(null, v({ roundHistory: [{}] })), null);
  assert.strictEqual(S.beatForView(v({ gameOver: true, roundHistory: [{}] }), v()), 'chin'); // rematch
});

test('game over plays when someone goes above 101, never on a fresh view', () => {
  assert.strictEqual(S.beatForView(v(), v({ scoreboard: sb([0, 1, 0]), roundHistory: [{}] })), 'over');
  assert.strictEqual(S.beatForView(v({ scoreboard: sb([0, 1, 0]) }), v({ scoreboard: sb([0, 1, 0]) })), null);
  assert.strictEqual(S.beatForView(null, v({ scoreboard: sb([0, 1, 0]), roundHistory: [{}] })), null);
  assert.strictEqual(S.beatForView(v({ scoreboard: sb([0, 1, 0]) }), v({ gameOver: true, scoreboard: sb([2, 1, 0]) })), 'over');
});

test('beats come shuffled, each once per round of the bag, no back-to-back repeat', () => {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let last = null;
  for (let pass = 0; pass < 4; pass++) {
    const got = S.BEATS.chin.map(() => S.nextBeat('chin', rand));
    assert.deepStrictEqual([...got].sort(), [...S.BEATS.chin].sort());
    assert.notStrictEqual(got[0], last);
    last = got[got.length - 1];
  }
});

test('win beats exist and come one at random from a shuffled bag (Dec 18, 2026)', () => {
  for (const f of S.BEATS.win) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', f)), f);
  assert.strictEqual(S.BEATS.win.length, 3);
  let seed = 13;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let last = null;
  for (let pass = 0; pass < 4; pass++) {
    const got = S.BEATS.win.map(() => S.nextBeat('win', rand));
    assert.deepStrictEqual([...got].sort(), [...S.BEATS.win].sort());
    assert.notStrictEqual(got[0], last);
    last = got[got.length - 1];
  }
});

test('winner hears win beat and loser hears game-over beat on their own device (Dec 18, 2026)', () => {
  const opps = (mine) => [0, 1, 2].map((seat) => ({ seat, name: 'P' + seat, isYou: seat === mine }));
  // Seat 0 wins, Seat 1 goes over 101, Seat 2 was already out earlier
  const prev = v({ scoreboard: sb([0, 0, 1]), opponents: opps(0) });
  const nextBase = { gameOver: true, winner: 'P0', winnerSeat: 0, scoreboard: sb([0, 2, 1]) };
  assert.strictEqual(S.beatForView(prev, v({ ...nextBase, opponents: opps(0) })), 'win', 'winner hears win');
  assert.strictEqual(S.beatForView(v({ scoreboard: sb([0, 0, 1]), opponents: opps(1) }), v({ ...nextBase, opponents: opps(1) })), 'over', 'loser hears over');
  assert.strictEqual(S.beatForView(v({ scoreboard: sb([0, 0, 1]), opponents: opps(2) }), v({ ...nextBase, opponents: opps(2) })), null, 'already-eliminated player does not hear over twice');
  // Chinchon win while everyone is still under 101
  const chWin = { gameOver: true, winner: 'P0', winnerSeat: 0, scoreboard: sb([0, 0, 0]) };
  assert.strictEqual(S.beatForView(v({ opponents: opps(0) }), v({ ...chWin, opponents: opps(0) })), 'win');
  assert.strictEqual(S.beatForView(v({ opponents: opps(1) }), v({ ...chWin, opponents: opps(1) })), 'over');
  // Mid-match elimination in 3-player game: only the eliminated player hears over
  assert.strictEqual(S.beatForView(v({ opponents: opps(0) }), v({ scoreboard: sb([0, 1, 0]), opponents: opps(0) })), null);
  assert.strictEqual(S.beatForView(v({ opponents: opps(1) }), v({ scoreboard: sb([0, 1, 0]), opponents: opps(1) })), 'over');
});

function closeBeatWorld({ muted = false } = {}) {
  const listeners = {};
  const fetched = [];
  let inGesture = false;
  class FakeCtx {
    constructor() { this.state = inGesture ? 'running' : 'suspended'; this.currentTime = 0; this.sampleRate = 22050; this.destination = {}; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    decodeAudioData(buf, ok) { ok({ duration: 0.2 }); }
    createGain() { return { gain: { value: 1, setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} }, connect() {}, disconnect() {} }; }
    createBuffer() { return { getChannelData: () => new Float32Array(1) }; }
    createBufferSource() { return { connect() {}, start() {}, stop() {}, buffer: null }; }
    createBiquadFilter() { return { Q: {}, frequency: { setValueAtTime() {} }, connect() {} }; }
    createOscillator() { return { frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
  }
  const store = muted ? { 'chinchon-sound-muted': '1' } : {};
  const document = { hidden: false, addEventListener() {} };
  const root = {
    AudioContext: FakeCtx,
    document,
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    addEventListener: (e, f) => { listeners[e] = f; },
  };
  const sandbox = {
    window: root,
    globalThis: root,
    setTimeout: (f) => { f(); return 1; },
    clearTimeout() {},
    Promise,
    Float32Array,
    Math,
    fetch: async (url) => {
      fetched.push(String(url));
      return { arrayBuffer: async () => new ArrayBuffer(8) };
    },
  };
  vm.runInNewContext(SOUND_SRC, sandbox);
  return {
    S: root.ChinchonSound,
    fetched,
    tap() { inGesture = true; listeners.pointerdown(); inGesture = false; },
  };
}

test('close beat plays after unlock and stays silent while muted', async () => {
  const open = closeBeatWorld();
  open.tap();
  const kind = open.S.beatForView(v({ phase: 'discard' }), v({ phase: 'layoff', layoff: { phase: 'layoff' } }));
  assert.strictEqual(kind, 'close');
  assert.strictEqual(open.S.playBeat(kind), true);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepStrictEqual(open.fetched, ['beats/close-01.m4a']);

  const quiet = closeBeatWorld({ muted: true });
  quiet.tap();
  assert.strictEqual(quiet.S.isMuted(), true);
  assert.strictEqual(quiet.S.playBeat('close'), false);
  await Promise.resolve();
  assert.deepStrictEqual(quiet.fetched, []);
});
