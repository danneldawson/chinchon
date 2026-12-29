'use strict';

// Dec 21, 2026: generic promo codes. Default Google Ads code UP200 awards
// +200 coins, unlimited total uses, one redemption per account. Welcome coins
// stay unchanged. Owner management is Dannel-only, like the Coming Soon board.

process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || 'whsec_FAKE_FOR_TESTS_ONLY';
delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createStore, promoCodesFileFromEnv, normCode, DEFAULT_CODE, DEFAULT_COINS } = require('../src/promo-codes');
const { createStore: createAccounts } = require('../src/accounts');
const { createCoinStore } = require('../src/coins');
const { createServer, _internals } = require('../server');
const { adoptAdminAccountId } = require('./admin-account-helpers');
const H = require('./coins-helpers');

const PUB = path.join(__dirname, '..', 'public');
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const APP = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(PUB, 'style.css'), 'utf8');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'promo-')); }
function quiet(fn) {
  const err = console.error;
  console.error = () => {};
  try { return fn(); } finally { console.error = err; }
}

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

async function unusedCodeFor(base, email) {
  assert.strictEqual((await H.api(base, 'POST', '/api/auth/request', { email })).status, 200);
  return [..._internals.mailer.outbox].reverse().find((m) => m.to === email).code;
}

async function signUpWithPromo(base, email, name, promo) {
  const code = await unusedCodeFor(base, email);
  const v = await H.api(base, 'POST', '/api/auth/verify', { email, code });
  assert.strictEqual(v.status, 200, JSON.stringify(v.json));
  const cookie = v.setCookie[0].split(';')[0];
  const named = await H.api(base, 'POST', '/api/auth/name', { name, confirm: true, promo, dateOfBirth: '1990-01-15' }, cookie);
  return { named, cookie, id: named.json && named.json.account && named.json.account.id };
}

async function signedIn(base, email, name) {
  return H.signUp(base, _internals.mailer, email, name);
}

let dannelAccount = null;
async function asDannel(base) {
  if (!dannelAccount) {
    dannelAccount = await signedIn(base, 'dannel-promo@example.com', 'Dan');
    adoptAdminAccountId(_internals.accounts, dannelAccount);
  }
  return dannelAccount;
}

test('promo-codes.json sits beside accounts.json, with an optional override', () => {
  assert.strictEqual(promoCodesFileFromEnv({ CHINCHON_ACCOUNTS_FILE: '/data/accounts.json' }), path.join('/data', 'promo-codes.json'));
  assert.strictEqual(promoCodesFileFromEnv({ CHINCHON_STATE_FILE: '/data/rooms.json' }), path.join('/data', 'promo-codes.json'));
  assert.strictEqual(promoCodesFileFromEnv({ CHINCHON_PROMO_CODES_FILE: '/x/p.json', CHINCHON_ACCOUNTS_FILE: '/data/accounts.json' }), '/x/p.json');
  assert.strictEqual(promoCodesFileFromEnv({}), null);
});

test('UP200 is auto-seeded, persisted, and matched case-insensitively after trim', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'promo-codes.json');
    const s = createStore({ file });
    assert.strictEqual(s.load(), false);
    const seeded = s.get('  up200  ');
    assert.ok(seeded, 'UP200 is seeded when the file is missing');
    assert.strictEqual(seeded.code, 'UP200');
    assert.strictEqual(seeded.coins, 200);
    assert.strictEqual(seeded.active, true);
    assert.strictEqual(seeded.maxUses, null);
    assert.strictEqual(seeded.perAccount, 1);
    assert.ok(fs.existsSync(file), 'seed writes promo-codes.json');
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(raw.codes.UP200);
    assert.ok(!raw.codes.CHINCHON200, 'CHINCHON200 is not pre-seeded');
    assert.strictEqual(normCode(' up200 '), 'UP200');
    assert.strictEqual(DEFAULT_CODE, 'UP200');
    assert.strictEqual(DEFAULT_COINS, 200);

    const again = createStore({ file });
    assert.strictEqual(again.load(), true);
    assert.strictEqual(again.get('UP200').coins, 200);
    assert.deepStrictEqual(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('startup seeds UP200 into an existing file that does not contain it yet', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'promo-codes.json');
    fs.writeFileSync(file, JSON.stringify({ version: 1, codes: { SPRING50: { code: 'SPRING50', coins: 50, active: true } } }));
    const s = createStore({ file });
    assert.strictEqual(s.load(), true);
    assert.ok(s.get('SPRING50'));
    assert.ok(s.get('UP200'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an explicit disable or delete of UP200 is respected on the next startup', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'promo-codes.json');
    const s = createStore({ file });
    s.load();
    assert.strictEqual(s.update('UP200', { active: false }).ok, true);
    const disabled = createStore({ file });
    disabled.load();
    assert.strictEqual(disabled.get('UP200').active, false);

    assert.strictEqual(disabled.remove('up200').ok, true);
    const gone = createStore({ file });
    gone.load();
    assert.strictEqual(gone.get('UP200'), null, 'deleted UP200 is not re-seeded');
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(raw.deleted.includes('UP200'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a corrupt promo-codes file is copied aside and never overwritten', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'promo-codes.json');
    fs.writeFileSync(file, '{"codes":');
    const s = createStore({ file });
    assert.strictEqual(quiet(() => s.load()), false);
    assert.strictEqual(s.saveRefused(), true);
    const copy = s.corruptCopyPath();
    assert.ok(copy && fs.existsSync(copy));
    assert.match(path.basename(copy), /^promo-codes\.json\.corrupt-/);
    assert.strictEqual(quiet(() => s.save()), false);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{"codes":');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('redeeming UP200 credits +200 with ledger reason promo_code:UP200; a second claim is blocked', () => {
  const coins = createCoinStore({ file: ':memory:' });
  const accounts = createAccounts({});
  const tokenReq = accounts.requestCode('promo1@example.com');
  const verified = accounts.verifyCode('promo1@example.com', tokenReq.code);
  const named = accounts.claimName(verified.token, 'PromoOne', true, { dateOfBirth: '1990-01-15' });
  const id = named.account.id;
  coins.grantSignupBonus(id, 'promo1@example.com');
  assert.strictEqual(coins.balance(id), 200, 'welcome coins stay 200');

  const first = coins.creditPromo(id, 200, 'up200');
  assert.strictEqual(first.ok, true);
  assert.strictEqual(first.duplicate, false);
  accounts.recordPromoRedemption(id, 'UP200');
  assert.strictEqual(coins.balance(id), 400);
  const hist = coins.history(id, 5);
  assert.ok(hist.some((h) => h.note === 'promo_code:UP200' && h.amount === 200 && h.ref === 'promo_code:UP200'));
  assert.strictEqual(accounts.hasRedeemedPromo(id, 'up200'), true);

  const again = coins.creditPromo(id, 200, 'UP200');
  assert.strictEqual(again.duplicate, true);
  assert.strictEqual(coins.balance(id), 400);
  coins.close();
});

test('POST /api/promo/redeem: case-insensitive UP200, duplicate blocked, invalid and disabled rejected', () => H.withServer(createServer, async (base) => {
  const guest = await H.api(base, 'POST', '/api/promo/redeem', { code: 'UP200' });
  assert.strictEqual(guest.status, 401);
  assert.strictEqual(guest.json.error, 'not-signed-in');
  assert.strictEqual(guest.json.message.es, 'Inicia sesión para canjear un código promocional.');

  const u = await signedIn(base, 'promo-redeem@example.com', 'PromoRed');
  const before = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json.balance;
  assert.strictEqual(before, 200);

  const bad = await H.api(base, 'POST', '/api/promo/redeem', { code: 'NOPE' }, u.cookie);
  assert.strictEqual(bad.status, 400);
  assert.strictEqual(bad.json.error, 'invalid');
  assert.strictEqual(bad.json.message.en, 'Invalid promo code.');
  assert.strictEqual(bad.json.message.es, 'Código no válido.');

  const ok = await H.api(base, 'POST', '/api/promo/redeem', { code: '  up200  ' }, u.cookie);
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.json));
  assert.strictEqual(ok.json.ok, true);
  assert.strictEqual(ok.json.code, 'UP200');
  assert.strictEqual(ok.json.granted, 200);
  assert.strictEqual(ok.json.balance, 400);
  assert.strictEqual(ok.json.message.es, '¡+200 monedas añadidas!');
  const after = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(after.balance, 400);
  assert.ok(after.history.some((h) => h.note === 'promo_code:UP200' && h.amount === 200));
  assert.deepStrictEqual(_internals.accounts.promoCodesOf(u.id), ['UP200']);

  const dup = await H.api(base, 'POST', '/api/promo/redeem', { code: 'UP200' }, u.cookie);
  assert.strictEqual(dup.status, 409);
  assert.strictEqual(dup.json.error, 'already-redeemed');
  assert.strictEqual(dup.json.message.es, 'Ya canjeaste este código.');
  assert.strictEqual((await H.api(base, 'GET', '/api/coins', null, u.cookie)).json.balance, 400);

  const dannel = await asDannel(base);
  const off = await H.api(base, 'PATCH', '/api/admin/promo-codes', { code: 'UP200', active: false }, dannel.cookie);
  assert.strictEqual(off.status, 200, JSON.stringify(off.json));
  const other = await signedIn(base, 'promo-disabled@example.com', 'PromoOff');
  const disabled = await H.api(base, 'POST', '/api/promo/redeem', { code: 'UP200' }, other.cookie);
  assert.strictEqual(disabled.status, 400);
  assert.strictEqual(disabled.json.error, 'disabled');
  assert.strictEqual(disabled.json.message.es, 'Este código está desactivado.');
  const on = await H.api(base, 'PATCH', '/api/admin/promo-codes', { code: 'up200', active: true }, dannel.cookie);
  assert.strictEqual(on.status, 200, JSON.stringify(on.json));
}));

test('sign-up with UP200 adds promo coins after welcome coins; an invalid code still creates the account', () => H.withServer(createServer, async (base) => {
  const good = await signUpWithPromo(base, 'promo-signup@example.com', 'PromoSign', 'up200');
  assert.strictEqual(good.named.status, 200, JSON.stringify(good.named.json));
  assert.strictEqual(good.named.json.welcomeCoins, 200);
  assert.strictEqual(good.named.json.promo.ok, true);
  assert.strictEqual(good.named.json.promo.granted, 200);
  assert.strictEqual(good.named.json.coins, 400);
  const coins = (await H.api(base, 'GET', '/api/coins', null, good.cookie)).json;
  assert.strictEqual(coins.balance, 400);
  assert.strictEqual(coins.bonusCoins, 200);

  const bad = await signUpWithPromo(base, 'promo-bad@example.com', 'PromoBad', 'NOTAREAL');
  assert.strictEqual(bad.named.status, 200, JSON.stringify(bad.named.json));
  assert.ok(bad.named.json.account && bad.named.json.account.id, 'account is created even when the promo is invalid');
  assert.strictEqual(bad.named.json.welcomeCoins, 200);
  assert.strictEqual(bad.named.json.coins, 200);
  assert.strictEqual(bad.named.json.promo.ok, false);
  assert.strictEqual(bad.named.json.promo.error, 'invalid');
  const retry = await H.api(base, 'POST', '/api/promo/redeem', { code: 'UP200' }, bad.cookie);
  assert.strictEqual(retry.status, 200, JSON.stringify(retry.json));
  assert.strictEqual(retry.json.balance, 400);
}));

test('plain sign-up without a promo still grants only the 200 welcome coins', () => H.withServer(createServer, async (base) => {
  const u = await signedIn(base, 'promo-plain@example.com', 'PromoPlain');
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(c.balance, 200);
  assert.strictEqual(c.bonusCoins, 200);
  assert.strictEqual(c.history[0].type, 'bonus');
}));

test('admin promo-codes API is Dannel-only: guests 401, players/Lorena/family 403', () => H.withServer(createServer, async (base) => {
  const guest = await H.api(base, 'GET', '/api/admin/promo-codes');
  assert.strictEqual(guest.status, 401);

  const player = await signedIn(base, 'promo-player@example.com', 'PromoPlay');
  assert.strictEqual((await H.api(base, 'GET', '/api/admin/promo-codes', null, player.cookie)).status, 403);
  assert.strictEqual((await H.api(base, 'POST', '/api/admin/promo-codes', { code: 'EXTRA50', coins: 50 }, player.cookie)).status, 403);

  const lorena = await signedIn(base, 'promo-lorena@example.com', 'Lorena');
  assert.strictEqual((await H.api(base, 'PATCH', '/api/admin/promo-codes', { code: 'UP200', active: false }, lorena.cookie)).status, 403);

  const fam = await signedIn(base, 'promo-fam@example.com', 'PromoFam');
  const issued = _internals.accounts.createAccessCode('Promo family');
  const redeem = await H.api(base, 'POST', '/api/shop/redeem', { code: issued.code }, fam.cookie);
  assert.strictEqual(redeem.status, 200, JSON.stringify(redeem.json));
  assert.strictEqual((await apiLen(base, 'DELETE', '/api/admin/promo-codes', { code: 'UP200' }, fam.cookie)).status, 403);

  const dannel = await asDannel(base);
  const listed = await H.api(base, 'GET', '/api/admin/promo-codes', null, dannel.cookie);
  assert.strictEqual(listed.status, 200, JSON.stringify(listed.json));
  assert.ok(listed.json.codes.some((c) => c.code === 'UP200' && c.coins === 200));
  assert.ok(!listed.json.codes.some((c) => c.code === 'CHINCHON200'));

  const added = await H.api(base, 'POST', '/api/admin/promo-codes', { code: 'EXTRA50', coins: 50, note: 'test' }, dannel.cookie);
  assert.strictEqual(added.status, 200, JSON.stringify(added.json));
  const patched = await H.api(base, 'PATCH', '/api/admin/promo-codes', { code: 'EXTRA50', active: false }, dannel.cookie);
  assert.strictEqual(patched.status, 200);
  assert.strictEqual(patched.json.code.active, false);
  const removed = await apiLen(base, 'DELETE', '/api/admin/promo-codes', { code: 'EXTRA50' }, dannel.cookie);
  assert.strictEqual(removed.status, 200, JSON.stringify(removed.json));
  assert.ok(!removed.json.codes.some((c) => c.code === 'EXTRA50'));
}));

test('signup and shop promo markup, ?promo= prefill logic, EN/ES accents, never at game tables', () => {
  // Dec 27, 2026 (Dannel): promo code box removed from the landing/sign-in page; stays in the Coin Shop.
  assert.doesNotMatch(HTML, /id="auth-promo"/);
  assert.doesNotMatch(HTML, /id="auth-promo-input"/);
  assert.match(HTML, /id="shop-promo"/);
  assert.match(HTML, /id="shop-promo-input"/);
  assert.match(HTML, /id="btn-shop-promo"/);
  assert.match(HTML, /id="shop-promo-input"[^>]*placeholder="Enter Code"/);
  assert.doesNotMatch(HTML, /placeholder="UP200"/);
  assert.match(HTML, /data-i18n="promoApply">Apply</);

  const game = HTML.slice(HTML.indexOf('<section id="gameplay"'), HTML.indexOf('<div id="shop-panel"'));
  assert.doesNotMatch(game, /promo-input|shop-promo|auth-promo/);
  const table = HTML.slice(HTML.indexOf('id="table"'), HTML.indexOf('id="reshuffle-note"'));
  assert.doesNotMatch(table, /promo/i);

  assert.match(APP, /promoCode: 'Promo code'/);
  assert.match(APP, /promoApply: 'Apply'/);
  assert.match(APP, /promoAdded: '\+\{n\} coins added!'/);
  assert.match(APP, /promoCode: 'Código promocional'/);
  assert.match(APP, /promoApply: 'Canjear'/);
  assert.match(APP, /promoAdded: '¡\+\{n\} monedas añadidas!'/);
  assert.match(APP, /promoInvalid: 'Código no válido\.'/);
  assert.match(APP, /promoAlready: 'Ya canjeaste este código\.'/);
  assert.match(APP, /promoPlaceholder: 'Enter Code'/);
  assert.match(APP, /promoPlaceholder: 'Escribe el código'/);
  assert.doesNotMatch(APP, /promoPlaceholder: 'UP200'/);
  assert.match(APP, /sessionStorage/);
  assert.match(APP, /chinchon-promo/);
  assert.match(APP, /function promoFromSearch/);
  assert.match(APP, /get\('promo'\)/);
  assert.match(APP, /\/api\/promo\/redeem/);
  assert.match(APP, /function capturePromoFromUrl/);
  assert.doesNotMatch(APP, /CHINCHON200/);
  assert.doesNotMatch(HTML, /CHINCHON200/);
});

test('390x844 layout guards: table sizing rules stay, lobby chat stays unclipped, promo UI is compact', () => {
  assert.match(CSS, /#game > #table \{/);
  assert.match(CSS, /#game > #table \{[^}]*flex:\s*1 1 430px/);
  assert.match(CSS, /#lobby-chat \{[^}]*height:\s*max-content;/);
  assert.match(CSS, /\.auth-promo \{/);
  assert.match(CSS, /\.shop-promo \{/);
  assert.match(CSS, /\.shop-promo\.hidden \{ display: none; \}/);
  const fit = CSS.slice(CSS.indexOf('Fit to the viewport (Oct 5, 2026)'));
  assert.match(fit, /@media \(max-width: 640px\)/);
  assert.doesNotMatch(CSS, /#game > #table \{[^}]*promo/);
});
