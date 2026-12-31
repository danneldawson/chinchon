'use strict';

// Dec 20, 2026: Red Hot Shuffled Play waiting rooms play one of Dannel's
// six one-shot 6-hit reveal tracks, synced to the lock-in show.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const S = require('../public/sound.js');
const { createReveal, ORDER } = require('../public/shuffled-reveal');

const PUB = path.join(__dirname, '..', 'public');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const SOUND_SRC = fs.readFileSync(path.join(PUB, 'sound.js'), 'utf8');

const EXPECTED_CUES = {
  'beats/red-hot-wait-1.m4a': [800, 5250, 9600, 13450, 15650, 21650],
  'beats/red-hot-wait-2.m4a': [800, 5300, 9500, 13450, 15650, 21600],
  'beats/red-hot-wait-3.m4a': [800, 5250, 9600, 13450, 15600, 21600],
  'beats/red-hot-wait-4.m4a': [850, 5300, 10200, 13500, 16200, 21650],
  'beats/red-hot-wait-5.m4a': [850, 5300, 9100, 14000, 16450, 21650],
  'beats/red-hot-wait-6.m4a': [850, 4800, 9150, 13500, 15650, 21700],
};

const FINALS = {
  deck: 'hispania',
  mode: 'minus10',
  back: 'rosa',
  bots: 3,
  difficulty: 'hard',
  humans: 2,
  out: 87,
  xp: 1250,
};

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function redHotView(code = 'HEAT') {
  return { code, shuffledPlay: true, started: false };
}

function fakeAudioWorld(opts = {}) {
  const instances = [];
  let playCalls = 0;
  class FakeAudio {
    constructor() {
      this.src = '';
      this.loop = false;
      this.preload = '';
      this.volume = 1;
      this.paused = true;
      this.currentTime = 0;
      this.onended = null;
      instances.push(this);
    }
    play() {
      playCalls += 1;
      if (opts.rejectPlay) return Promise.reject(new Error('NotAllowedError'));
      this.paused = false;
      return Promise.resolve();
    }
    pause() { this.paused = true; }
  }
  const document = { hidden: false, addEventListener() {} };
  const root = {
    Audio: FakeAudio,
    document,
    localStorage: { getItem: () => null, setItem() {} },
    addEventListener() {},
  };
  const sandbox = {
    window: root,
    globalThis: root,
    Audio: FakeAudio,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Promise,
    Float32Array,
    Math,
    console: {
      error() { sandbox.consoleErrors += 1; },
      log() {},
      warn() {},
    },
    consoleErrors: 0,
  };
  vm.runInNewContext(SOUND_SRC, sandbox);
  return {
    S: root.ChinchonSound,
    instances,
    playCalls: () => playCalls,
    playingCount: () => instances.filter((el) => !el.paused).length,
    consoleErrors: () => sandbox.consoleErrors,
  };
}

test('all 6 Red Hot wait tracks exist and each has 6 strictly increasing cue times', () => {
  assert.strictEqual(S.RED_HOT_WAIT_TRACKS.length, 6);
  assert.deepStrictEqual([...S.RED_HOT_WAIT_TRACKS], Object.keys(EXPECTED_CUES));
  for (const file of S.RED_HOT_WAIT_TRACKS) {
    assert.ok(fs.existsSync(path.join(PUB, file)), file);
    const cues = S.cuesForRedHotWaitTrack(file);
    assert.deepStrictEqual(cues, EXPECTED_CUES[file], file);
    assert.strictEqual(cues.length, 6, file);
    for (let i = 1; i < cues.length; i++) {
      assert.ok(cues[i] > cues[i - 1], `${file} cue ${i} must increase`);
    }
    assert.deepStrictEqual([...S.RED_HOT_WAIT_CUES[file]], EXPECTED_CUES[file]);
  }
});

test('synced reveal locks each slot at the track cue times and cycles the next slot in between', async () => {
  const cues = EXPECTED_CUES['beats/red-hot-wait-1.m4a'];
  let now = 0;
  const lockedAt = [];
  const reveal = createReveal({
    syncMs: 8,
    onUpdate(snap) {
      if (snap.lockedOrder.length && lockedAt[snap.lockedOrder.length - 1] == null) {
        lockedAt[snap.lockedOrder.length - 1] = now;
      }
    },
  });
  reveal.start(FINALS, { lockTimesMs: cues, getNowMs: () => now });
  assert.strictEqual(reveal.snapshot().lockedOrder.length, 0);
  assert.strictEqual(reveal.snapshot().current, 'deck');

  now = cues[0] - 1;
  reveal.pulse();
  assert.deepStrictEqual(reveal.snapshot().lockedOrder, []);
  assert.ok(reveal.snapshot().display.deck, 'deck slot cycles before hit 1');

  for (let i = 0; i < cues.length; i++) {
    now = cues[i];
    reveal.pulse();
    const snap = reveal.snapshot();
    assert.deepStrictEqual(snap.lockedOrder, ORDER.slice(0, i + 1), `lock after hit ${i + 1}`);
    assert.strictEqual(lockedAt[i], cues[i]);
    if (i < cues.length - 1) {
      now = cues[i + 1] - 1;
      reveal.pulse();
      const mid = reveal.snapshot();
      assert.strictEqual(mid.lockedOrder.length, i + 1);
      assert.strictEqual(mid.current, ORDER[i + 1], `next slot cycles before hit ${i + 2}`);
    }
  }
  const done = reveal.snapshot();
  assert.strictEqual(done.done, true);
  assert.strictEqual(done.display.deck, 'hispania');
  assert.strictEqual(done.display.xp, 1250);
  reveal.stop();
});

test('entering a Red Hot waiting room picks exactly 1 one-shot track and never stacks on repeated updates', async () => {
  const w = fakeAudioWorld();
  const view = redHotView();
  assert.strictEqual(w.S.syncRedHotWait(view, () => 0.2), true);
  await Promise.resolve();
  const first = w.S.redHotWaitCurrent();
  assert.ok(S.RED_HOT_WAIT_TRACKS.includes(first));
  assert.strictEqual(w.S.redHotWaitLoop(), false);
  assert.strictEqual(w.instances.length, 1);
  assert.strictEqual(w.instances[0].loop, false);
  assert.strictEqual(w.playCalls(), 1);
  assert.strictEqual(w.playingCount(), 1);
  assert.strictEqual(w.S.redHotWaitLiveCount(), 1);

  for (let i = 0; i < 5; i++) w.S.syncRedHotWait(view, () => 0.9);
  await Promise.resolve();
  assert.strictEqual(w.S.redHotWaitCurrent(), first, 'same session keeps the chosen track');
  assert.strictEqual(w.instances.length, 1, 'one Audio element');
  assert.strictEqual(w.playCalls(), 1, 'repeated room updates do not start another play');
  assert.strictEqual(w.playingCount(), 1);
  assert.strictEqual(w.S.redHotWaitLiveCount(), 1);
  w.S.stopRedHotWait({ immediate: true });
});

test('non-Red-Hot waiting rooms and the lobby do not trigger Red Hot reveal music', async () => {
  const w = fakeAudioWorld();
  assert.strictEqual(w.S.syncRedHotWait({ code: 'CLAS', shuffledPlay: false, started: false }), false);
  assert.strictEqual(w.S.syncRedHotWait({ code: 'MINU', gameMode: 'minus10', started: false }), false);
  assert.strictEqual(w.S.syncRedHotWait({ code: 'CHIN', gameMode: 'chinchon', started: false }), false);
  assert.strictEqual(w.S.syncRedHotWait(null), false);
  await Promise.resolve();
  assert.strictEqual(w.playCalls(), 0);
  assert.strictEqual(w.S.redHotWaitCurrent(), null);
  assert.strictEqual(w.playingCount(), 0);
});

test('muted entry does not play; the reveal keeps the fast default timer', async () => {
  const w = fakeAudioWorld();
  w.S.setMuted(true);
  assert.strictEqual(w.S.syncRedHotWait(redHotView()), false);
  await Promise.resolve();
  assert.strictEqual(w.playCalls(), 0);
  assert.strictEqual(w.S.isRedHotWaitPlaying(), false);

  const reveal = createReveal({ stepMs: 20, tickMs: 5, lockMs: 5 });
  const t0 = Date.now();
  reveal.start(FINALS);
  const deadline = t0 + 1000;
  while (!reveal.snapshot().done && Date.now() < deadline) await wait(20);
  assert.strictEqual(reveal.snapshot().done, true);
  assert.ok(Date.now() - t0 < 1000, 'muted fallback stays on the fast ~5-6s show, not 22s');
  reveal.stop();
  w.S.setMuted(false);
});

test('autoplay rejection is silent and falls back without stacking tracks', async () => {
  const w = fakeAudioWorld({ rejectPlay: true });
  assert.strictEqual(w.S.syncRedHotWait(redHotView('AUTO')), true);
  const ok = await w.S.whenRedHotWaitPlaying();
  assert.strictEqual(ok, false);
  assert.strictEqual(w.consoleErrors(), 0);
  assert.strictEqual(w.S.isRedHotWaitPlaying(), false);
  w.S.syncRedHotWait(redHotView('AUTO'));
  await Promise.resolve();
  assert.strictEqual(w.instances.length, 1);
  assert.strictEqual(w.playingCount(), 0);
});

test('starting the match, leaving the room, or muting stops the Red Hot track cleanly', async () => {
  const w = fakeAudioWorld();
  w.S.syncRedHotWait(redHotView('STOP'));
  await Promise.resolve();
  assert.strictEqual(w.playingCount(), 1);

  w.S.syncRedHotWait({ code: 'STOP', shuffledPlay: true, started: true });
  assert.strictEqual(w.S.isRedHotWaitPlaying(), false);
  assert.strictEqual(w.playingCount(), 0);
  assert.strictEqual(w.instances[0].currentTime, 0);

  w.S.syncRedHotWait(redHotView('LEFT'));
  await Promise.resolve();
  assert.strictEqual(w.playingCount(), 1);
  w.S.syncRedHotWait(null);
  assert.strictEqual(w.playingCount(), 0);
  assert.strictEqual(w.S.redHotWaitCurrent(), null);

  w.S.syncRedHotWait(redHotView('MUTE'));
  await Promise.resolve();
  assert.strictEqual(w.playingCount(), 1);
  w.S.setMuted(true);
  assert.strictEqual(w.playingCount(), 0);
  assert.strictEqual(w.S.isRedHotWaitPlaying(), false);
  w.S.setMuted(false);
});

test('early match start snaps every reveal slot and clears synced timers', async () => {
  const cues = EXPECTED_CUES['beats/red-hot-wait-4.m4a'];
  let now = 0;
  let updates = 0;
  const reveal = createReveal({
    syncMs: 8,
    onUpdate() { updates += 1; },
  });
  reveal.start(FINALS, { lockTimesMs: cues, getNowMs: () => now });
  now = cues[1];
  reveal.pulse();
  assert.ok(reveal.snapshot().lockedOrder.length < ORDER.length);
  const before = updates;
  reveal.snap();
  const snapped = reveal.snapshot();
  assert.deepStrictEqual(snapped.lockedOrder, ['deck', 'back', 'bots', 'live', 'out', 'xp']);
  assert.strictEqual(snapped.display.xp, 1250);
  assert.strictEqual(snapped.running, false);
  now = cues[5];
  await wait(40);
  reveal.pulse();
  assert.strictEqual(updates, before + 1, 'no late synced ticks after snap');
  reveal.stop();
});

test('client wiring starts one Red Hot reveal track, syncs cues, and stops on start/leave/mute', () => {
  assert.match(APP, /function startRedHotRevealShow/);
  assert.match(APP, /lockTimesMs: cues/);
  assert.match(APP, /redHotWaitNowMs/);
  assert.match(APP, /whenRedHotWaitPlaying/);
  assert.match(APP, /stopRedHotWaitShow\(true\)/);
  assert.match(APP, /syncRedHotWait\(null\)/);
  assert.match(APP, /if \(window\.ChinchonSound\.isMuted\(\)\) snapShuffledReveal\(\)/);
  assert.match(SOUND_SRC, /el\.loop = false/);
  assert.doesNotMatch(SOUND_SRC, /waitEl\.loop = true/);
  assert.match(SOUND_SRC, /redHotWaitHoldsFloor/);
});
