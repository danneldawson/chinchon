'use strict';

// The Hispania deck is a third art deck. Faces live under /decks/hispania/,
// the 1 de Oros (Spanish flag) is also the wild/joker, and the table uses
// 20 rotating Spanish regional flag backs while that deck is active.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawnSync } = require('child_process');
const { SUITS, RANKS } = require('../src/cards');
const { createServer, rooms, _internals } = require('../server');
const shop = require('../public/deck-levels.js');
const pass = require('../src/pass');

const PUB = path.join(__dirname, '..', 'public');
const DECK = path.join(PUB, 'decks', 'hispania');
const BACKS_DIR = path.join(DECK, 'backs');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');

const HISPANIA_BACKS = [
  'andalucia', 'aragon', 'asturias', 'canarias', 'cantabria',
  'castilla-la-mancha', 'castilla-y-leon', 'cataluna', 'ceuta',
  'comunidad-valenciana', 'extremadura', 'galicia', 'islas-baleares',
  'la-rioja', 'llivia', 'madrid', 'melilla', 'murcia', 'navarra', 'pais-vasco',
];

function srcFor(cardDeck) {
  const start = APP.indexOf('const SG_SUIT_FILE');
  const end = APP.indexOf('function applyDeckChoice');
  return new Function('state', APP.slice(start, end) + '\nreturn stainedGlassSrc;')({ cardDeck });
}

function webpSize(file) {
  const b = fs.readFileSync(file);
  assert.strictEqual(b.toString('ascii', 0, 4), 'RIFF');
  assert.strictEqual(b.toString('ascii', 8, 12), 'WEBP');
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8L') { const bits = b.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]; }
  if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

function api(base, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const url = new URL(base + p);
    const req = http.request({
      method, hostname: url.hostname, port: url.port, path: url.pathname + url.search,
      headers: data ? { 'Content-Type': 'application/json' } : {},
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        let json = null;
        const type = String(res.headers['content-type'] || '');
        if (type.includes('json')) {
          try { json = JSON.parse(buf.toString()); } catch { json = null; }
        }
        resolve({ status: res.statusCode, type, json, buf });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('hispania files cover every rank and suit, plus preview and 20 regional flag backs', () => {
  const src = srcFor('hispania');
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      const file = `${String(rank).padStart(2, '0')}-${suit.toLowerCase()}.webp`;
      assert.strictEqual(src({ suit, rank }), '/decks/hispania/' + file + '?v=20261223b');
      const full = path.join(DECK, file);
      assert.ok(fs.existsSync(full), file);
      assert.deepStrictEqual(webpSize(full), [200, 330], file);
    }
  }
  const preview = path.join(DECK, 'preview.webp');
  assert.ok(fs.existsSync(preview), 'preview.webp');
  assert.deepStrictEqual(webpSize(preview), [96, 158], 'preview.webp');
  assert.deepStrictEqual([..._internals.HISPANIA_BACKS], HISPANIA_BACKS);
  for (const slug of HISPANIA_BACKS) {
    const file = path.join(BACKS_DIR, slug + '.webp');
    assert.ok(fs.existsSync(file), slug);
    assert.deepStrictEqual(webpSize(file), [228, 330], slug);
    assert.ok(fs.statSync(file).size < 20000, slug + ' size');
  }
  // Dec 23, 2026: landscape flags fill the portrait card (rotated 90°, Llivia
  // covered upright). Card backs still paint with cover so the flag is edge to edge.
  assert.match(CSS, /\.pile-stock \.card-back \{[^}]*center\/cover/);
  assert.match(CSS, /\.mini-back \{[^}]*center\/cover/);
  assert.strictEqual(fs.readdirSync(BACKS_DIR).filter((n) => n.endsWith('.webp')).length, 20);
});

function decodeWebpRgb(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {
    maxBuffer: 10_000_000,
  });
  if (r.error || r.status !== 0) return null;
  assert.strictEqual(r.stdout.length, 228 * 330 * 3, file);
  return r.stdout;
}

function rgbAt(buf, x, y) {
  const i = (y * 228 + x) * 3;
  return [buf[i], buf[i + 1], buf[i + 2]];
}

function isCream(p) {
  return p[0] >= 228 && p[1] >= 216 && p[2] >= 200 && Math.abs(p[0] - p[1]) <= 22 && Math.abs(p[1] - p[2]) <= 30;
}

test('Hispania flag backs fill the portrait card edge to edge', (t) => {
  // Letterboxed originals had a cream band across the top of every back.
  // After the landscape fill, these solid-colour flags reach the long edges.
  const cataluna = decodeWebpRgb(path.join(BACKS_DIR, 'cataluna.webp'));
  if (!cataluna) {
    t.skip('ffmpeg is needed to read the Hispania flag backs');
    return;
  }
  const catTop = rgbAt(cataluna, 114, 10);
  const catBot = rgbAt(cataluna, 114, 320);
  assert.ok(!isCream(catTop) && !isCream(catBot), 'cataluna still letterboxed: ' + catTop + ' / ' + catBot);
  assert.ok((catTop[0] > 180 && catTop[1] > 140 && catTop[2] < 90) || (catTop[0] > 160 && catTop[1] < 80 && catTop[2] < 80),
    'cataluna top is a senyera stripe, got ' + catTop);
  const madrid = decodeWebpRgb(path.join(BACKS_DIR, 'madrid.webp'));
  const mTop = rgbAt(madrid, 114, 10);
  const mBot = rgbAt(madrid, 114, 320);
  assert.ok(mTop[0] > 140 && mTop[1] < 90 && mTop[2] < 90, 'madrid top is flag red, got ' + mTop);
  assert.ok(mBot[0] > 140 && mBot[1] < 90 && mBot[2] < 90, 'madrid bottom is flag red, got ' + mBot);
  const aragon = decodeWebpRgb(path.join(BACKS_DIR, 'aragon.webp'));
  const aTop = rgbAt(aragon, 114, 10);
  assert.ok(!isCream(aTop), 'aragon top is still cream letterbox, got ' + aTop);
});

function decodeFaceRgb(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {
    maxBuffer: 10_000_000,
  });
  if (r.error || r.status !== 0) return null;
  assert.strictEqual(r.stdout.length, 200 * 330 * 3, file);
  return r.stdout;
}

function faceRgbAt(buf, x, y) {
  const i = (y * 200 + x) * 3;
  return [buf[i], buf[i + 1], buf[i + 2]];
}

function isCrimsonBadge(p) {
  return p[0] > 100 && p[0] < 190 && p[1] < 70 && p[2] < 70 && p[0] > p[1] + 50 && p[0] > p[2] + 50;
}

function isGoldBadge(p) {
  return p[0] > 170 && p[1] > 130 && p[2] < 140 && p[0] > p[2] + 40 && p[1] > p[2] + 20;
}

function badgeCounts(buf, x0, y0, x1, y1) {
  let crimson = 0;
  let gold = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = faceRgbAt(buf, x, y);
      if (isCrimsonBadge(p)) crimson += 1;
      else if (isGoldBadge(p)) gold += 1;
    }
  }
  return { crimson, gold };
}

test('Hispania face cards keep 200×330 WebP art and crimson/gold corner badges', (t) => {
  // Dec 24, 2026: Avenue B badges sit at (36, 39) and (164, 291). Unbadged
  // originals never reached 500 crimson pixels in those corner boxes.
  const sample = decodeFaceRgb(path.join(DECK, '01-bastos.webp'));
  if (!sample) {
    t.skip('ffmpeg is needed to read the Hispania face cards');
    return;
  }
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      const file = `${String(rank).padStart(2, '0')}-${suit.toLowerCase()}.webp`;
      const full = path.join(DECK, file);
      assert.deepStrictEqual(webpSize(full), [200, 330], file);
      const buf = file === '01-bastos.webp' ? sample : decodeFaceRgb(full);
      assert.ok(buf, file + ' decoded');
      const tl = badgeCounts(buf, 16, 18, 56, 60);
      const br = badgeCounts(buf, 144, 270, 184, 312);
      assert.ok(tl.crimson >= 500, file + ' top-left crimson ' + tl.crimson);
      assert.ok(tl.gold >= 150, file + ' top-left gold ' + tl.gold);
      assert.ok(br.crimson >= 500, file + ' bottom-right crimson ' + br.crimson);
      assert.ok(br.gold >= 150, file + ' bottom-right gold ' + br.gold);
    }
  }
});

test('the Coin Shop sells Hispania for 200 coins and the Yearly Pass unlocks it', () => {
  assert.strictEqual(_internals.cardDeckOf('hispania'), 'hispania');
  assert.strictEqual(_internals.isCardDeck('hispania'), true);
  assert.deepStrictEqual(_internals.CARD_DECKS, ['classic', 'stained-glass', 'birra', 'hispania']);
  const item = shop.item('hispania');
  assert.deepStrictEqual({ id: item.id, kind: item.kind, price: item.price, en: item.en, es: item.es }, {
    id: 'hispania', kind: 'deck', price: 200, en: 'Hispania', es: 'Hispania',
  });
  assert.ok(shop.unlockedDecks(['hispania'], false).includes('hispania'));
  assert.ok(shop.unlockedDecks([], true).includes('hispania'), 'full access / pass catalog');
  assert.strictEqual(pass.passCovers('deck', true), true);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'public', 'deck-levels.js'), 'utf8'), /id: 'hispania', kind: 'deck', price: 200/);
  assert.match(APP, /deckHispania: 'Hispania'/);
  assert.match(APP, /shopDesc_hispania: 'Spanish deck art/);
  assert.match(APP, /shopDesc_hispania: 'Arte de baraja española/);
  assert.match(APP, /20 reversos rotativos con banderas regionales españolas/);
  assert.doesNotMatch(HTML, /deck-hispania-preview/, 'no deck art on the page until the shop opens');
});

test('the Hispania joker / wild card resolves to the Spanish-flag 1 de Oros', () => {
  const src = srcFor('hispania');
  assert.strictEqual(src({ suit: 'Oros', rank: 1 }), '/decks/hispania/01-oros.webp?v=20261223b');
  assert.match(APP, /Hispania: 01-oros\.webp \(the Spanish flag\) is both the 1 de Oros and the wild\/joker/);
  const face = APP.slice(APP.indexOf('function cardFaceHtml'), APP.indexOf('const SUIT_SVG'));
  assert.match(face, /usingStainedGlass\(\) \? stainedGlassSrc\(card\)/);
  const shopFace = APP.slice(APP.indexOf('function deckFaceHtml'), APP.indexOf('function setDeckPreview'));
  assert.match(shopFace, /\/decks\/\$\{deck\}\/\$\{nn\}-\$\{suit\}\.webp/);
  assert.match(shopFace, /\?v=20261223b/);
  assert.match(APP, /dir === 'hispania' \? '\?v=20261223b'/);
});

test('hispaniaBack rotation picks from all 20 slugs and never repeats the previous slug', () => {
  const { nextHispaniaBack, rotateHispaniaBack, HISPANIA_BACKS: backs } = _internals;
  const seen = new Set();
  let prev = null;
  for (let i = 0; i < 400; i++) {
    const next = nextHispaniaBack(prev);
    assert.ok(backs.includes(next), next);
    if (prev) assert.notStrictEqual(next, prev);
    seen.add(next);
    prev = next;
  }
  assert.strictEqual(seen.size, 20, 'every regional flag appears');
  for (let i = 0; i < 20; i++) {
    const forced = nextHispaniaBack('madrid', () => i / 20);
    assert.notStrictEqual(forced, 'madrid');
    assert.ok(backs.includes(forced));
  }
  const room = { cardDeck: 'hispania', hispaniaBack: 'navarra' };
  const after = rotateHispaniaBack(room, () => 0);
  assert.notStrictEqual(after, 'navarra');
  assert.strictEqual(room.hispaniaBack, after);
  assert.strictEqual(rotateHispaniaBack({ cardDeck: 'birra', hispaniaBack: 'madrid' }), null);
});

test('a Hispania room keeps one shared hispaniaBack across deal, reshuffle, views and reload', async () => {
  rooms.clear();
  const room = _internals.createRoom({ mode: 'solo', name: 'You', deck: 'hispania', family: false });
  assert.strictEqual(room.cardDeck, 'hispania');
  assert.ok(HISPANIA_BACKS.includes(room.hispaniaBack), room.hispaniaBack);
  const first = room.hispaniaBack;
  const view = _internals.serialize(room, room.players[0].id);
  assert.strictEqual(view.cardDeck, 'hispania');
  assert.strictEqual(view.hispaniaBack, first);

  _internals.maybeRedeal(room);
  assert.ok(HISPANIA_BACKS.includes(room.hispaniaBack));
  assert.notStrictEqual(room.hispaniaBack, first, 'a new hand never repeats the previous flag');
  const afterDeal = room.hispaniaBack;

  const st = room.state;
  st.discard = [...st.stock, ...st.discard];
  st.stock = [];
  const seat = room.players[0];
  // Put the human on draw if a bot already moved.
  if (st.phase !== 'draw' || room.players[st.turn].isBot) {
    st.turn = 0;
    st.phase = 'draw';
  }
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const drawn = await api(base, 'POST', '/api/draw', { code: room.code, seat: seat.id, from: 'stock' });
    assert.strictEqual(drawn.status, 200, drawn.json && drawn.json.error);
    assert.ok(drawn.json.lastReshuffle, 'stock reshuffle is reported');
    assert.ok(HISPANIA_BACKS.includes(drawn.json.hispaniaBack));
    assert.notStrictEqual(drawn.json.hispaniaBack, afterDeal, 'mid-hand reshuffle never repeats the previous flag');
    assert.strictEqual(rooms.get(room.code).hispaniaBack, drawn.json.hispaniaBack);

    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-hispania-')), 'rooms.json');
    assert.ok(_internals.saveRooms(file));
    const kept = rooms.get(room.code).hispaniaBack;
    rooms.clear();
    assert.ok(_internals.loadRooms(file) >= 1);
    assert.strictEqual(rooms.get(room.code).cardDeck, 'hispania');
    assert.strictEqual(rooms.get(room.code).hispaniaBack, kept);
    assert.strictEqual(_internals.serialize(rooms.get(room.code), seat.id).hispaniaBack, kept);

    const art = await api(base, 'GET', '/decks/hispania/01-oros.webp');
    assert.strictEqual(art.status, 200);
    assert.match(art.type, /image\/webp/);
    const back = await api(base, 'GET', '/decks/hispania/backs/' + kept + '.webp');
    assert.strictEqual(back.status, 200);
    assert.match(back.type, /image\/webp/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('the client overrides --card-back only while a Hispania table is active', () => {
  assert.match(APP, /function applyHispaniaTableBack\(/);
  assert.match(APP, /url\("' \+ src \+ '"\)/);
  assert.match(APP, /\/decks\/hispania\/backs\//);
  assert.match(APP, /\.webp\?v=20261223/);
  assert.match(APP, /document\.body\.style\.removeProperty\('--card-back'\)/);
  assert.match(APP, /state\.hispaniaBack = null/);
  const apply = APP.slice(APP.indexOf('function applyCardBack'), APP.indexOf('const HISPANIA_BACK_OK'));
  assert.match(apply, /applyHispaniaTableBack\(\)/);
  assert.doesNotMatch(apply, /localStorage\.setItem\(BACK_KEY/, 'Hispania does not overwrite the saved back');
});
