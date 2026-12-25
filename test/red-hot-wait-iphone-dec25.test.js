'use strict';

// Dec 25, 2026: The Red Table waiting-room song stayed silent on iPhone.
// Two independent causes:
// 1. play() ran only after the shuffled-play fetch and the /api/state poll,
//    so iOS Safari dropped the tap's audio permission (NotAllowedError).
// 2. Static .m4a responses ignored Range and answered 200 with the whole
//    file. iOS Safari probes with Range: bytes=0-1 and stays silent unless
//    the server returns Accept-Ranges: bytes and 206 Partial Content.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const { createServer } = require('../server');

const PUB = path.join(__dirname, '..', 'public');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const SOUND_SRC = fs.readFileSync(path.join(PUB, 'sound.js'), 'utf8');

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function request(port, opts) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, ...opts }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

function iphoneWorld() {
  const instances = [];
  const listeners = {};
  let playCalls = 0;
  let gestureOpen = false;
  class FakeAudio {
    constructor() {
      this.src = '';
      this.loop = false;
      this.preload = '';
      this.volume = 1;
      this.muted = false;
      this.paused = true;
      this.currentTime = 0;
      this.playsInline = false;
      this.onended = null;
      this._unlocked = false;
      instances.push(this);
    }
    setAttribute() {}
    play() {
      playCalls += 1;
      if (!gestureOpen && !this._unlocked) {
        const err = new Error('NotAllowedError');
        err.name = 'NotAllowedError';
        return Promise.reject(err);
      }
      this._unlocked = true;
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
    addEventListener(ev, fn) { listeners[ev] = fn; },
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
    console: { error() {}, log() {}, warn() {} },
  };
  vm.runInNewContext(SOUND_SRC, sandbox);
  return {
    S: root.ChinchonSound,
    instances,
    playCalls: () => playCalls,
    playingCount: () => instances.filter((el) => !el.paused).length,
    tap() {
      gestureOpen = true;
      if (listeners.pointerdown) listeners.pointerdown();
      gestureOpen = false;
    },
    withGesture(fn) {
      gestureOpen = true;
      try { return fn(); } finally { gestureOpen = false; }
    },
  };
}

test('Red Hot wait tracks answer iOS Range probes with Accept-Ranges and 206', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  try {
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const full = await request(port, { method: 'GET', path: `/beats/red-hot-wait-${n}.m4a` });
      assert.strictEqual(full.status, 200, `track ${n} full GET`);
      assert.strictEqual(full.headers['content-type'], 'audio/mp4', `track ${n} MIME`);
      assert.strictEqual(full.headers['accept-ranges'], 'bytes', `track ${n} Accept-Ranges`);
      assert.ok(full.body.length > 1000, `track ${n} is a real file`);
      assert.strictEqual(Number(full.headers['content-length']), full.body.length);

      const probe = await request(port, {
        method: 'GET',
        path: `/beats/red-hot-wait-${n}.m4a`,
        headers: { Range: 'bytes=0-1' },
      });
      assert.strictEqual(probe.status, 206, `track ${n} Range probe status`);
      assert.strictEqual(probe.headers['content-type'], 'audio/mp4');
      assert.strictEqual(probe.headers['accept-ranges'], 'bytes');
      assert.strictEqual(probe.headers['content-range'], `bytes 0-1/${full.body.length}`);
      assert.strictEqual(probe.body.length, 2);
      assert.deepStrictEqual(probe.body, full.body.subarray(0, 2));

      const mid = await request(port, {
        method: 'GET',
        path: `/beats/red-hot-wait-${n}.m4a`,
        headers: { Range: 'bytes=2-9' },
      });
      assert.strictEqual(mid.status, 206);
      assert.strictEqual(mid.headers['content-range'], `bytes 2-9/${full.body.length}`);
      assert.deepStrictEqual(mid.body, full.body.subarray(2, 10));
    }

    const bad = await request(port, {
      method: 'GET',
      path: '/beats/red-hot-wait-1.m4a',
      headers: { Range: 'bytes=999999999-' },
    });
    assert.strictEqual(bad.status, 416);
    assert.match(String(bad.headers['content-range'] || ''), /^bytes \*\//);
  } finally {
    server.close();
  }
});

test('The Red Table tap primes wait audio before the shuffled-play fetch', () => {
  const tap = APP.slice(APP.indexOf('async function tapShuffledPlay('), APP.indexOf('if ($(\'btn-shuffled-play\'))'));
  assert.match(tap, /primeRedHotWaitAudio\(\)/);
  assert.ok(tap.indexOf('primeRedHotWaitAudio()') < tap.indexOf("postJson('/api/lobby/shuffled-play'"),
    'prime must run synchronously in the click handler, before await fetch');
  assert.match(APP, /function primeRedHotWaitAudio/);
  assert.match(SOUND_SRC, /function primeRedHotWait/);
  assert.match(SOUND_SRC, /primeRedHotWait\(\);/);
  const quick = APP.slice(APP.indexOf('async function tapQuickPlay('), APP.indexOf('if ($(\'btn-quick-play\'))'));
  assert.ok(quick.indexOf('primeRedHotWaitAudio()') < quick.indexOf("postJson('/api/lobby/quick-play'"));
  const join = APP.slice(APP.indexOf('async function joinByCode('), APP.indexOf('async function enterGame('));
  assert.ok(join.indexOf('primeRedHotWaitAudio()') < join.indexOf("postJson('/api/room/join'"));
});

test('priming during the tap lets the later waiting-room poll play on iPhone', async () => {
  const w = iphoneWorld();
  w.withGesture(() => {
    assert.strictEqual(w.S.primeRedHotWait(), true);
  });
  await wait(10);
  assert.strictEqual(w.instances.length, 1, 'prime creates the reused wait element during the tap');

  const view = { code: 'HEAT', shuffledPlay: true, started: false };
  assert.strictEqual(w.S.syncRedHotWait(view, () => 0.2), true);
  const ok = await w.S.whenRedHotWaitPlaying();
  assert.strictEqual(ok, true, 'later play() reuses the element unlocked on tap');
  assert.strictEqual(w.instances.length, 1, 'no second Audio instance');
  assert.strictEqual(w.playingCount(), 1);
  assert.strictEqual(w.S.isRedHotWaitPlaying(), true);
  assert.match(w.instances[0].src, /^\/beats\/red-hot-wait-[1-6]\.m4a$/);
  assert.strictEqual(w.instances[0].muted, false);
  assert.strictEqual(w.instances[0].volume, w.S.RED_HOT_WAIT_GAIN);
  w.S.stopRedHotWait({ immediate: true });
});

test('without a tap prime, a delayed waiting-room play stays blocked like iOS Safari', async () => {
  const w = iphoneWorld();
  const view = { code: 'SILENT', shuffledPlay: true, started: false };
  assert.strictEqual(w.S.syncRedHotWait(view, () => 0.1), true);
  const ok = await w.S.whenRedHotWaitPlaying();
  assert.strictEqual(ok, false);
  assert.strictEqual(w.playingCount(), 0);

  w.tap();
  await wait(20);
  assert.strictEqual(w.S.isRedHotWaitPlaying(), true, 'the next tap still retries playback');
  assert.strictEqual(w.instances.length, 1);
  w.S.stopRedHotWait({ immediate: true });
});

test('a Red Table waiting-room poll still starts exactly one track after priming', async () => {
  const w = iphoneWorld();
  w.tap();
  await wait(10);
  const view = { code: 'ONCE', shuffledPlay: true, started: false };
  w.S.syncRedHotWait(view, () => 0.4);
  await w.S.whenRedHotWaitPlaying();
  const track = w.S.redHotWaitCurrent();
  for (let i = 0; i < 4; i++) w.S.syncRedHotWait(view, () => 0.9);
  await wait(10);
  assert.strictEqual(w.S.redHotWaitCurrent(), track);
  assert.strictEqual(w.instances.length, 1);
  assert.strictEqual(w.playingCount(), 1);
  w.S.syncRedHotWait({ code: 'ONCE', shuffledPlay: true, started: true });
  assert.strictEqual(w.playingCount(), 0);
});
