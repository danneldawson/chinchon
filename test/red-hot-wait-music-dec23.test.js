'use strict';

// Dec 23, 2026: the Red Hot waiting-room song did not play. The tracks were
// served as text/plain, /es/ resolved beats/ relatively to a 404, and a blocked
// autoplay never retried on the next tap.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createServer } = require('../server');

const PUB = path.join(__dirname, '..', 'public');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');
const SOUND_SRC = fs.readFileSync(path.join(PUB, 'sound.js'), 'utf8');

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryWorld() {
  const instances = [];
  const listeners = {};
  let playCalls = 0;
  let rejectPlay = true;
  class FakeAudio {
    constructor() {
      this.src = '';
      this.loop = false;
      this.preload = '';
      this.volume = 1;
      this.paused = true;
      this.currentTime = 0;
      this.playsInline = false;
      this.onended = null;
      instances.push(this);
    }
    setAttribute() {}
    play() {
      playCalls += 1;
      if (rejectPlay) {
        const err = new Error('NotAllowedError');
        err.name = 'NotAllowedError';
        return Promise.reject(err);
      }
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
    allowPlay() { rejectPlay = false; },
    tap() { if (listeners.pointerdown) listeners.pointerdown(); },
  };
}

test('Red Hot wait tracks are served as audio/mp4, not text/plain', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const res = await fetch(`${base}/beats/red-hot-wait-${n}.m4a`);
      assert.strictEqual(res.status, 200, `track ${n} status`);
      assert.strictEqual(res.headers.get('content-type'), 'audio/mp4', `track ${n} MIME`);
      const buf = Buffer.from(await res.arrayBuffer());
      assert.ok(buf.length > 1000, `track ${n} is a real file`);
      assert.strictEqual(buf.toString('ascii', 4, 8), 'ftyp', `track ${n} is MP4/M4A`);
    }
    const esMiss = await fetch(`${base}/es/beats/red-hot-wait-1.m4a`);
    assert.strictEqual(esMiss.status, 404, 'relative /es/beats path is not a real asset URL');
  } finally {
    server.close();
  }
});

test('waiting-room audio uses a root-absolute track URL so /es/ still loads the song', () => {
  assert.match(SOUND_SRC, /waitEl\.src = waitTrack\.charAt\(0\) === '\/' \? waitTrack : '\/' \+ waitTrack/);
});

test('a blocked Red Hot autoplay retries on the next tap and starts the same track', async () => {
  const w = retryWorld();
  const view = { code: 'HEAT', shuffledPlay: true, started: false };
  assert.strictEqual(w.S.syncRedHotWait(view, () => 0.2), true);
  const failed = await w.S.whenRedHotWaitPlaying();
  assert.strictEqual(failed, false);
  assert.strictEqual(w.playingCount(), 0);
  const track = w.S.redHotWaitCurrent();
  assert.ok(track);

  w.S.syncRedHotWait(view, () => 0.9);
  await Promise.resolve();
  assert.strictEqual(w.playCalls(), 1, 'polls do not stack another play after a block');
  assert.strictEqual(w.instances.length, 1);

  w.allowPlay();
  w.tap();
  await wait(20);
  assert.strictEqual(w.playCalls(), 2, 'the next tap retries play');
  assert.strictEqual(w.S.redHotWaitCurrent(), track, 'retry keeps the chosen track');
  assert.strictEqual(w.instances.length, 1, 'retry reuses the same Audio element');
  assert.strictEqual(w.playingCount(), 1);
  assert.strictEqual(w.S.isRedHotWaitPlaying(), true);
  assert.match(w.instances[0].src, /^\/beats\/red-hot-wait-[1-6]\.m4a$/);
  w.S.stopRedHotWait({ immediate: true });
});

test('lobby join label and Red Hot info copy match the Dec 23 wording', () => {
  assert.match(HTML, /id="btn-go-join"[^>]*><span class="mode-name" data-i18n="waitingRoomCode">Join with Code</);
  assert.match(APP, /waitingRoomCode: 'Join with Code'/);
  assert.match(APP, /waitingRoomCode: 'Unirse con código'/);
  assert.match(APP, /shuffledPlayExplain: '[^']*Premier Pass only\.'/);
  assert.match(APP, /shuffledPlayExplain: '[^']*Solo con Pase Premier\.'/);
  assert.doesNotMatch(APP, /shuffledPlayExplain: '[^']*not available for free accounts/);
  assert.doesNotMatch(APP, /shuffledPlayExplain: '[^']*no disponible para cuentas gratuitas/);
  assert.match(HTML, /Premier Pass only\./);
  assert.doesNotMatch(HTML, /not available for free accounts/);
});

test('lobby action buttons rest outlined and fill on press', () => {
  assert.match(HTML, /id="btn-go-join" class="outline"/);
  assert.match(HTML, /id="btn-gameplay" class="outline"/);
  assert.match(HTML, /id="btn-quick-play" class="outline"/);
  assert.match(HTML, /id="btn-go-create" class="outline"/);
  assert.match(CSS, /#lobby-main #btn-go-join:active,[\s\S]*#lobby-main #btn-go-create:active \{[^}]*background: var\(--accent\);[^}]*color: #111317;/);
  assert.match(CSS, /#lobby-table #btn-shuffled-play \{[^}]*border: 2px solid #d4483c;[^}]*background: transparent;/);
  assert.match(CSS, /#lobby-table #btn-shuffled-play:active \{[^}]*background: #e4453a;/);
});

test('in-table buttons rest outlined and fill yellow or red on press', () => {
  assert.match(CSS, /#game button\.primary,[\s\S]*#game #btn-pause-match,[\s\S]*background: transparent;[\s\S]*border: 1px solid var\(--accent\);/);
  assert.match(CSS, /#game button\.primary:active:not\(:disabled\),[\s\S]*background: var\(--accent\);[\s\S]*color: #111317;/);
  assert.match(CSS, /#game button#btn-leave-match,[\s\S]*border: 1px solid #ff5a5a;/);
  assert.match(CSS, /#game button#btn-leave-match:active:not\(:disabled\)[\s\S]*background: #e4453a;/);
  assert.match(CSS, /#game button:disabled,[\s\S]*opacity: 0\.42;[\s\S]*border-color: var\(--oros-border\);/);
});
