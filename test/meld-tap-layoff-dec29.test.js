'use strict';

// Dec 29, 2026 (Dannel, phone): double-tap a table meld to zoom; one tap
// lays off the selected card. A double tap must not also emit a lay-off.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

function fnSource(name) {
  const start = APP.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} missing`);
  let i = start + `function ${name}(`.length;
  let paren = 1;
  for (; i < APP.length && paren > 0; i++) {
    if (APP[i] === '(') paren++;
    else if (APP[i] === ')') paren--;
  }
  i = APP.indexOf('{', i);
  let depth = 0;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) break;
  }
  return APP.slice(start, i + 1);
}

function fakeMeldEl() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    setPointerCapture() {},
    dispatch(type, extra = {}) {
      const e = {
        button: 0,
        clientX: 10,
        clientY: 10,
        pointerId: 1,
        preventDefault() {},
        stopPropagation() {},
        ...extra,
      };
      for (const fn of listeners.get(type) || []) fn(e);
    },
  };
}

function tap(el) {
  el.dispatch('pointerdown');
  el.dispatch('pointerup');
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadGestures({ selectedIds = [], canAttach = true } = {}) {
  const requests = [];
  const zooms = [];
  const hints = [];
  const status = { textContent: '' };
  const ctx = {
    meldZoom: {
      open: false, index: null, armed: false, pointerDown: false,
      groups: [{ cards: [] }], view: null, pendingTap: null,
    },
    state: { selected: new Set(selectedIds), layoffMsg: null },
    Date,
    setTimeout,
    clearTimeout,
    t: (key) => key,
    $: (id) => (id === 'layoff-status' ? status : { textContent: '' }),
    openMeldZoom(index) { zooms.push(index); },
    doLayoffAction(kind, payload) { requests.push({ kind, payload }); },
  };
  const src = [
    'const MELD_ZOOM_HOLD_MS = 350;',
    'const MELD_DOUBLE_TAP_MS = 280;',
    fnSource('meldPointerIntent'),
    fnSource('clearMeldPendingTap'),
    fnSource('meldTapIsDouble'),
    fnSource('noteMeldTap'),
    fnSource('showMeldTapHint'),
    fnSource('attachTo'),
    fnSource('bindMeldInspect'),
    'return { bindMeldInspect };',
  ].join('\n');
  const { bindMeldInspect } = new Function('ctx', `with (ctx) { ${src} }`)(ctx);
  const el = fakeMeldEl();
  bindMeldInspect(el, 2, { canAttach });
  return { el, ctx, requests, zooms, hints, status, canAttach };
}

test('double-tap window is short and inspectable melds suppress iOS page zoom', () => {
  assert.match(APP, /const MELD_DOUBLE_TAP_MS = 280;/);
  const ms = Number((APP.match(/const MELD_DOUBLE_TAP_MS = (\d+);/) || [])[1]);
  assert.ok(ms >= 250 && ms <= 300, `double-tap window ${ms}ms`);
  assert.match(CSS, /\.felt-meld\.inspectable \{[^}]*touch-action: manipulation/);
  const bind = fnSource('bindMeldInspect');
  assert.match(bind, /noteMeldTap\(meldIndex/);
  assert.match(bind, /doubleTap: true/);
  assert.match(bind, /addEventListener\('dblclick'/);
});

test('double tap opens zoom and does not emit a lay-off', async () => {
  const g = loadGestures({ selectedIds: ['7-Copas-0'], canAttach: true });
  tap(g.el);
  tap(g.el);
  assert.deepStrictEqual(g.zooms, [2]);
  assert.deepStrictEqual(g.requests, []);
  await wait(320);
  assert.deepStrictEqual(g.zooms, [2], 'zoom stays a single open');
  assert.deepStrictEqual(g.requests, [], 'the second tap must not also lay off');
});

test('single tap with a selected card emits a lay-off request', async () => {
  const g = loadGestures({ selectedIds: ['7-Copas-0'], canAttach: true });
  tap(g.el);
  assert.deepStrictEqual(g.requests, [], 'wait out the double-tap window before laying off');
  assert.deepStrictEqual(g.zooms, []);
  await wait(320);
  assert.deepStrictEqual(g.requests, [{
    kind: 'attach',
    payload: { cardId: '7-Copas-0', meldIndex: 2 },
  }]);
  assert.deepStrictEqual(g.zooms, []);
});

test('single tap with nothing selected emits no lay-off request', async () => {
  const g = loadGestures({ selectedIds: [], canAttach: true });
  tap(g.el);
  await wait(320);
  assert.deepStrictEqual(g.requests, []);
  assert.deepStrictEqual(g.zooms, []);
  assert.strictEqual(g.status.textContent, 'meldTapHint');
});

test('single tap when lay-offs are not allowed emits no request', async () => {
  const g = loadGestures({ selectedIds: ['7-Copas-0'], canAttach: false });
  tap(g.el);
  await wait(320);
  assert.deepStrictEqual(g.requests, []);
  assert.deepStrictEqual(g.zooms, []);
  assert.strictEqual(g.status.textContent, 'meldZoomHint');
});

test('attachTo still posts the existing lay-off attach action', () => {
  const attach = fnSource('attachTo');
  assert.match(attach, /doLayoffAction\('attach', \{ cardId: \[\.\.\.state\.selected\]\[0\], meldIndex \}\)/);
  assert.match(APP, /async function doLayoffAction\(kind, payload\)/);
  assert.match(APP, /postJson\(`\/api\/layoff\/\$\{kind\}`/);
});
