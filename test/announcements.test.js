'use strict';

// Dec 21, 2026: Coming Soon / Próximamente lobby board. Persistence, two-way
// translation, owner-only writes, and a compact phone layout.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore, announcementsFileFromEnv, MAX_ITEMS, MAX_CHARS } = require('../src/announcements');
const { detectLanguage, translateNotice } = require('../src/translate');
const { createServer, _internals } = require('../server');
const http = require('http');
const H = require('./coins-helpers');
const { adoptAdminAccountId } = require('./admin-account-helpers');

// Node 24 rejects a DELETE with a chunked body (HPE_INVALID_METHOD). Browsers
// send Content-Length; the shared test helper does not, so DELETE goes through
// this small wrapper.
function apiLen(base, method, p, body, cookie) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const url = new URL(base + p);
    const headers = {};
    if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(data);
    }
    if (cookie) headers.Cookie = cookie;
    const req = http.request({ method, hostname: url.hostname, port: url.port, path: url.pathname + url.search, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString();
        let json = null;
        try { json = JSON.parse(text); } catch { /* not json */ }
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

const PUB = path.join(__dirname, '..', 'public');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'soon-')); }
function quiet(fn) {
  const err = console.error;
  console.error = () => {};
  try { return fn(); } finally { console.error = err; }
}

function googlePayload(text) {
  return [[['ES:' + text, text, null, null, 1], ['!', '', null, null, 1]]];
}

function mockFetch(handlers) {
  return async (url) => {
    const href = String(url);
    for (const h of handlers) {
      if (h.match(href)) return h.reply(href);
    }
    throw new Error('unexpected url ' + href);
  };
}

function jsonRes(body, ok = true) {
  return { ok, json: async () => body };
}

test('store: file sits beside accounts.json, with an optional override', () => {
  assert.strictEqual(announcementsFileFromEnv({ CHINCHON_ACCOUNTS_FILE: '/data/accounts.json' }), path.join('/data', 'announcements.json'));
  assert.strictEqual(announcementsFileFromEnv({ CHINCHON_STATE_FILE: '/data/rooms.json' }), path.join('/data', 'announcements.json'));
  assert.strictEqual(announcementsFileFromEnv({ CHINCHON_ANNOUNCEMENTS_FILE: '/x/a.json', CHINCHON_ACCOUNTS_FILE: '/data/accounts.json' }), '/x/a.json');
  assert.strictEqual(announcementsFileFromEnv({}), null);
});

test('store: add, update, delete, clear, max 3, trim and cap', () => {
  const s = createStore();
  assert.deepStrictEqual(s.list(), []);
  const a = s.add({ en: '  Coming soon  ', es: 'Próximamente', sourceLang: 'en' });
  assert.strictEqual(a.ok, true);
  assert.strictEqual(a.item.en, 'Coming soon');
  assert.strictEqual(s.add({ en: 'New deck', es: 'Nueva baraja', sourceLang: 'en' }).ok, true);
  assert.strictEqual(s.add({ en: 'Weekend promo', es: 'Promoción del fin de semana', sourceLang: 'en' }).ok, true);
  assert.strictEqual(s.list().length, MAX_ITEMS);
  assert.strictEqual(s.add({ en: 'Fourth', es: 'Cuarto', sourceLang: 'en' }).error, 'full');
  const id = s.list()[0].id;
  const long = 'x'.repeat(MAX_CHARS + 25);
  const up = s.update(id, { en: long, es: 'Hola' });
  assert.strictEqual(up.item.en.length, MAX_CHARS);
  assert.strictEqual(s.remove(id).ok, true);
  assert.strictEqual(s.list().length, 2);
  assert.strictEqual(s.replace([{ en: 'One', es: 'Uno', sourceLang: 'en' }, { en: '', es: '' }]).items.length, 1);
  assert.strictEqual(s.clear().items.length, 0);
});

test('store: atomic save round-trips and leaves no temp file', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'sub', 'announcements.json');
    const s = createStore({ file });
    assert.strictEqual(s.load(), false);
    assert.strictEqual(s.add({ en: 'Coming soon', es: 'Próximamente', sourceLang: 'en' }).ok, true);
    const again = createStore({ file });
    assert.strictEqual(again.load(), true);
    assert.strictEqual(again.list()[0].es, 'Próximamente');
    assert.deepStrictEqual(fs.readdirSync(path.dirname(file)), ['announcements.json']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('store: a corrupt file is copied aside and saving is refused', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'announcements.json');
    fs.writeFileSync(file, '{"items": [');
    const s = createStore({ file });
    assert.strictEqual(quiet(() => s.load()), false);
    assert.strictEqual(s.saveRefused(), true);
    const copy = s.corruptCopyPath();
    assert.ok(copy && fs.existsSync(copy));
    assert.match(path.basename(copy), /^announcements\.json\.corrupt-/);
    assert.strictEqual(quiet(() => s.save()), false);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{"items": [');
    assert.strictEqual(quiet(() => s.add({ en: 'Nope', es: 'No', sourceLang: 'en' })).error, 'save-failed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('detectLanguage: Spanish marks and words vs English words, then hint', () => {
  assert.strictEqual(detectLanguage('Próximamente: nueva baraja', 'en'), 'es');
  assert.strictEqual(detectLanguage('¿Nueva promoción para jugar?', 'en'), 'es');
  assert.strictEqual(detectLanguage('Coming soon: new deck this weekend', 'es'), 'en');
  assert.strictEqual(detectLanguage('Play at the table with cards', 'es'), 'en');
  assert.strictEqual(detectLanguage('Mesa lista', 'en'), 'es');
  assert.strictEqual(detectLanguage('Update this weekend', 'es'), 'en');
  assert.strictEqual(detectLanguage('xyzzy', 'es'), 'es');
  assert.strictEqual(detectLanguage('xyzzy', ''), 'en');
});

test('translateNotice: EN→ES and ES→EN via Google, joining segments', async () => {
  const fetchImpl = mockFetch([
    {
      match: (u) => u.includes('translate.googleapis.com') && u.includes('sl=en') && u.includes('tl=es'),
      reply: () => jsonRes(googlePayload('Coming soon')),
    },
    {
      match: (u) => u.includes('translate.googleapis.com') && u.includes('sl=es') && u.includes('tl=en'),
      reply: () => jsonRes([[['New deck', 'Nueva baraja', null, null, 1]]]),
    },
  ]);
  const en = await translateNotice('Coming soon', { hint: 'en', fetchImpl });
  assert.strictEqual(en.sourceLang, 'en');
  assert.strictEqual(en.en, 'Coming soon');
  assert.strictEqual(en.es, 'ES:Coming soon!');
  assert.strictEqual(en.translated, true);
  const es = await translateNotice('Nueva baraja', { hint: 'es', fetchImpl });
  assert.strictEqual(es.sourceLang, 'es');
  assert.strictEqual(es.es, 'Nueva baraja');
  assert.strictEqual(es.en, 'New deck');
  assert.strictEqual(es.translated, true);
});

test('translateNotice: MyMemory fallback when Google fails', async () => {
  const fetchImpl = mockFetch([
    { match: (u) => u.includes('translate.googleapis.com'), reply: () => jsonRes({}, false) },
    {
      match: (u) => u.includes('api.mymemory.translated.net') && u.includes('langpair=en|es'),
      reply: () => jsonRes({ responseStatus: 200, responseData: { translatedText: 'Próximamente' } }),
    },
    {
      match: (u) => u.includes('api.mymemory.translated.net') && u.includes('langpair=es|en'),
      reply: () => jsonRes({ responseStatus: 200, responseData: { translatedText: 'Coming soon' } }),
    },
  ]);
  const en = await translateNotice('Coming soon', { fetchImpl });
  assert.strictEqual(en.es, 'Próximamente');
  assert.strictEqual(en.translated, true);
  const es = await translateNotice('Próximamente', { hint: 'es', fetchImpl });
  assert.strictEqual(es.en, 'Coming soon');
});

test('translateNotice: offline keeps the original on both sides', async () => {
  const fetchImpl = async () => { throw new Error('offline'); };
  const out = await translateNotice('Coming soon', { fetchImpl, timeoutMs: 50 });
  assert.strictEqual(out.en, 'Coming soon');
  assert.strictEqual(out.es, 'Coming soon');
  assert.strictEqual(out.translated, false);
});

async function signedIn(base, email, name) {
  const u = await H.signUp(base, _internals.mailer, email, name);
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name }, u.cookie);
  assert.strictEqual(entered.status, 200, JSON.stringify(entered.json));
  return { ...u, token: entered.json.token };
}

let dannelAccount = null;
async function asDannel(base) {
  if (!dannelAccount) {
    dannelAccount = await signedIn(base, 'dannel-soon@x.co', 'Dan');
    adoptAdminAccountId(_internals.accounts, dannelAccount);
  }
  const entered = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Dan' }, dannelAccount.cookie);
  assert.strictEqual(entered.status, 200, JSON.stringify(entered.json));
  dannelAccount.token = entered.json.token;
  return dannelAccount;
}

function resetBoard() {
  _internals.announcements.clear();
  _internals.setTranslateFetch(async (url) => {
    const href = String(url);
    if (href.includes('translate.googleapis.com')) {
      const q = decodeURIComponent((href.split('q=')[1] || '').split('&')[0] || '');
      const tl = (href.match(/tl=([a-z]+)/) || [])[1];
      const text = tl === 'es' ? ('ES:' + q) : ('EN:' + q);
      return jsonRes([[[text, q, null, null, 1]]]);
    }
    throw new Error('no fallback needed');
  });
}

test('lobby state carries announcements and canEditAnnouncements', () => H.withServer(createServer, async (base) => {
  resetBoard();
  const guest = await H.api(base, 'POST', '/api/lobby/enter', { name: 'Guestsoon' });
  const gState = await H.api(base, 'GET', '/api/lobby/state?token=' + guest.json.token);
  assert.deepStrictEqual(gState.json.announcements, []);
  assert.strictEqual(gState.json.canEditAnnouncements, false);

  const dannel = await asDannel(base);
  const dState = await H.api(base, 'GET', '/api/lobby/state?token=' + dannel.token, null, dannel.cookie);
  assert.strictEqual(dState.json.canEditAnnouncements, true);
}));

test('only Dannel can write; guests, players, Lorena and family codes are rejected', () => H.withServer(createServer, async (base) => {
  resetBoard();
  const guest = await H.api(base, 'POST', '/api/lobby/announcements', { text: 'Hello' });
  assert.ok(guest.status === 401 || guest.status === 403);

  const player = await signedIn(base, 'soon-player@x.co', 'Soonplay');
  const pWrite = await H.api(base, 'POST', '/api/lobby/announcements', { text: 'Hello' }, player.cookie);
  assert.strictEqual(pWrite.status, 403);

  const lorena = await signedIn(base, 'soon-lorena@x.co', 'Lorena');
  const lWrite = await H.api(base, 'POST', '/api/lobby/announcements', { text: 'Hello' }, lorena.cookie);
  assert.strictEqual(lWrite.status, 403);
  const lState = await H.api(base, 'GET', '/api/lobby/state?token=' + lorena.token, null, lorena.cookie);
  assert.strictEqual(lState.json.canEditAnnouncements, false);

  const fam = await signedIn(base, 'soon-fam@x.co', 'Famsoon');
  const issued = _internals.accounts.createAccessCode('Soon family');
  const redeem = await H.api(base, 'POST', '/api/shop/redeem', { code: issued.code }, fam.cookie);
  assert.strictEqual(redeem.status, 200, JSON.stringify(redeem.json));
  const fWrite = await H.api(base, 'PUT', '/api/lobby/announcements', { items: [] }, fam.cookie);
  assert.strictEqual(fWrite.status, 403);

  const dannel = await asDannel(base);
  const add = await H.api(base, 'POST', '/api/lobby/announcements', { text: 'Coming soon' }, dannel.cookie);
  assert.strictEqual(add.status, 200, JSON.stringify(add.json));
  assert.strictEqual(add.json.item.en, 'Coming soon');
  assert.strictEqual(add.json.item.es, 'ES:Coming soon');
  assert.strictEqual(add.json.translated, true);

  const esAdd = await H.api(base, 'POST', '/api/lobby/announcements', { text: 'Nueva baraja', lang: 'es' }, dannel.cookie);
  assert.strictEqual(esAdd.status, 200, JSON.stringify(esAdd.json));
  assert.strictEqual(esAdd.json.item.es, 'Nueva baraja');
  assert.strictEqual(esAdd.json.item.en, 'EN:Nueva baraja');

  const both = await H.api(base, 'POST', '/api/lobby/announcements', { en: 'Weekend promo', es: 'Promoción' }, dannel.cookie);
  assert.strictEqual(both.status, 200, JSON.stringify(both.json));
  const full = await H.api(base, 'POST', '/api/lobby/announcements', { text: 'Fourth' }, dannel.cookie);
  assert.strictEqual(full.status, 400);

  const empty = await H.api(base, 'POST', '/api/lobby/announcements', { text: '   ' }, dannel.cookie);
  assert.strictEqual(empty.status, 400);

  const id = add.json.item.id;
  const upd = await H.api(base, 'PUT', '/api/lobby/announcements', { id, text: 'Updated soon' }, dannel.cookie);
  assert.strictEqual(upd.status, 200, JSON.stringify(upd.json));
  assert.strictEqual(upd.json.item.en, 'Updated soon');

  const listed = await H.api(base, 'GET', '/api/lobby/state?token=' + dannel.token, null, dannel.cookie);
  assert.strictEqual(listed.json.announcements.length, 3);
  assert.strictEqual(listed.json.canEditAnnouncements, true);

  const del = await apiLen(base, 'DELETE', '/api/lobby/announcements', { id }, dannel.cookie);
  assert.strictEqual(del.status, 200);
  assert.strictEqual(del.json.items.length, 2);

  const save = await H.api(base, 'PUT', '/api/lobby/announcements', {
    items: del.json.items.map((it) => ({ ...it, en: it.en + '!', es: it.es + '!' })),
  }, dannel.cookie);
  assert.strictEqual(save.status, 200, JSON.stringify(save.json));
  assert.ok(save.json.items.every((it) => it.en.endsWith('!')));

  const wipe = await apiLen(base, 'DELETE', '/api/lobby/announcements', { all: true }, dannel.cookie);
  assert.strictEqual(wipe.status, 200);
  assert.deepStrictEqual(wipe.json.items, []);
}));

test('offline translation still saves and reports translated:false', () => H.withServer(createServer, async (base) => {
  resetBoard();
  _internals.setTranslateFetch(async () => { throw new Error('offline'); });
  const dannel = await asDannel(base);
  const add = await H.api(base, 'POST', '/api/lobby/announcements', { text: 'Coming soon' }, dannel.cookie);
  assert.strictEqual(add.status, 200, JSON.stringify(add.json));
  assert.strictEqual(add.json.translated, false);
  assert.strictEqual(add.json.item.en, 'Coming soon');
  assert.strictEqual(add.json.item.es, 'Coming soon');
}));

test('lobby markup and copy: Board / Cartelera, Spanish accents, compact phone rules', () => {
  assert.match(HTML, /id="lobby-soon"/);
  assert.match(HTML, /id="btn-soon-edit"/);
  assert.match(HTML, /id="soon-editor"/);
  assert.match(HTML, /id="lobby-soon"[\s\S]*id="lobby-chat"/);
  assert.match(HTML, /id="lobby-soon-title"[^>]*>Board</);
  assert.match(APP, /comingSoon: 'Board'/);
  assert.match(APP, /comingSoon: 'Cartelera'/);
  assert.doesNotMatch(APP, /comingSoon: 'Coming Soon'/);
  assert.doesNotMatch(APP, /comingSoon: 'Próximamente'/);
  assert.doesNotMatch(APP, /comingSoon: 'Tablón'/);
  assert.match(APP, /editBoard: 'Editar tablero'/);
  assert.match(APP, /addNotice: 'Añadir aviso'/);
  assert.match(APP, /autoTranslate: 'Traducción automática'/);
  assert.match(APP, /clearSoon: 'Vaciar'/);
  assert.match(APP, /saveSoon: 'Guardar'/);
  assert.match(APP, /editSoon: 'Editar'/);
  assert.match(CSS, /#lobby-soon \{/);
  assert.match(CSS, /#lobby-soon\.hidden \{ display: none; \}/);
  const table = HTML.slice(HTML.indexOf('id="lobby-table"'), HTML.indexOf('id="lobby-chat"'));
  assert.doesNotMatch(table, /<input/, 'the notice board between Quick Play and chat has no typed name field');
});
