'use strict';
// Dec 24, 2026 (Dannel): redesigned shop header, Account modal, and 18+ date of
// birth on new account enrollment. Existing accounts without a DOB still sign in.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createStore, checkDateOfBirth, ageOnDate, parseDateOfBirth } = require('../src/accounts');
const { createServer } = require('../server');
const H = require('./coins-helpers');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');
const shop = HTML.slice(HTML.indexOf('id="shop-panel"'), HTML.indexOf('id="account-panel"'));
const account = HTML.slice(HTML.indexOf('id="account-panel"'), HTML.indexOf('id="guided"'));

function strings(lang) {
  const start = APP.indexOf('  ' + lang + ': {');
  const body = APP.slice(start, APP.indexOf('\n  },', start));
  return new Map([...body.matchAll(/^    (\w+): '((?:[^'\\]|\\.)*)',/gm)].map((m) => [m[1], m[2]]));
}
function fnSource(name) {
  const start = APP.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'function ' + name + ' missing');
  let i = APP.indexOf('{', start);
  let depth = 0;
  for (; i < APP.length; i++) {
    if (APP[i] === '{') depth++;
    else if (APP[i] === '}' && --depth === 0) break;
  }
  return APP.slice(start, i + 1);
}

function ymdOffset(days) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function eighteenthBirthdayYearsAgo(years) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setFullYear(d.getFullYear() - years);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

test('18+ date of birth: turning 18 today is allowed, tomorrow is not, invalid dates fail', () => {
  const today18 = eighteenthBirthdayYearsAgo(18);
  const tomorrow18 = ymdOffset(1);
  const under = (() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 18);
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  assert.strictEqual(ageOnDate(today18), 18);
  assert.deepStrictEqual(checkDateOfBirth(today18), { ok: true, dateOfBirth: today18 });
  assert.strictEqual(checkDateOfBirth(under).error, 'dob-underage');
  assert.strictEqual(checkDateOfBirth('').error, 'dob-required');
  assert.strictEqual(checkDateOfBirth('2010-02-31').error, 'dob-invalid');
  assert.strictEqual(checkDateOfBirth('18-01-1990').error, 'dob-invalid');
  assert.strictEqual(parseDateOfBirth('1990-01-15'), '1990-01-15');
  assert.ok(tomorrow18);
});

test('new sign-up checks 18+ and does not store or return the raw date of birth', () => {
  const s = createStore();
  const r = s.requestCode('adult@example.com', '1.1.1.1');
  const v = s.verifyCode('adult@example.com', r.code, '1.1.1.1');
  assert.strictEqual(s.claimName(v.token, 'Adulta', true).error, 'dob-required');
  assert.strictEqual(s.claimName(v.token, 'Adulta', true, { dateOfBirth: '2015-01-01' }).error, 'dob-underage');
  assert.strictEqual(s.claimName(v.token, 'Adulta', true, { dateOfBirth: 'nope' }).error, 'dob-invalid');
  const ok = s.claimName(v.token, 'Adulta', true, { dateOfBirth: '1990-01-15' });
  assert.ok(ok.ok);
  assert.strictEqual(ok.account.dateOfBirth, undefined);
  assert.strictEqual(s.get(ok.account.id).dateOfBirth, undefined);
  assert.strictEqual(s.get(ok.account.id).ageVerified, true);
  assert.strictEqual(s.get(ok.account.id).birthYear, 1990);
  assert.strictEqual(ok.account.birthYear, undefined, 'claim response is not the private Account payload');
});

test('the same email cannot enroll twice, including a different case or spaces', () => {
  let t = Date.now();
  let n = 0;
  const s = createStore({ now: () => t, randomCode: () => String(100000 + n++).padStart(6, '0') });
  const firstCode = s.requestCode('same@example.com', '1.1.1.1');
  const first = s.verifyCode('same@example.com', firstCode.code, '1.1.1.1');
  t += 31 * 1000;
  const secondCode = s.requestCode('  Same@Example.COM ', '1.1.1.1');
  const second = s.verifyCode('  Same@Example.COM ', secondCode.code, '1.1.1.1');
  assert.ok(first.needsName && second.needsName);
  assert.ok(s.claimName(first.token, 'Firstone', true, { dateOfBirth: '1990-01-15' }).ok);
  assert.strictEqual(s.claimName(second.token, 'Secondone', true, { dateOfBirth: '1991-02-02' }).error, 'email-exists');
  assert.strictEqual(s.accountByEmail('same@example.com').name, 'Firstone');
});

test('existing accounts still sign in, and /api/auth/me never returns a date of birth', () => H.withServer(createServer, async (base) => {
  const s = require('../server')._internals.accounts;
  const pending = s.requestCode('old@example.com', '1.1.1.1');
  const verified = s.verifyCode('old@example.com', pending.code, '1.1.1.1');
  s.claimName(verified.token, 'Oldtimer', true, { dateOfBirth: '1988-04-12' });
  const meOld = await H.api(base, 'GET', '/api/auth/me', null, `${require('../server')._internals.SESSION_COOKIE}=${verified.token}`);
  assert.strictEqual(meOld.status, 200);
  assert.strictEqual(meOld.json.signedIn, true);
  assert.strictEqual(meOld.json.account.name, 'Oldtimer');
  assert.strictEqual(meOld.json.account.dateOfBirth, undefined);
  assert.strictEqual(meOld.json.account.birthYear, 1988);
  assert.strictEqual(meOld.json.account.country, null);
  assert.strictEqual(meOld.json.account.emailFull, 'old@example.com');
  assert.strictEqual(meOld.json.membership.active, false);

  assert.strictEqual((await H.api(base, 'POST', '/api/auth/request', { email: 'new@example.com' })).status, 200);
  const code = [...require('../server')._internals.mailer.outbox].reverse().find((m) => m.to === 'new@example.com').code;
  const v = await H.api(base, 'POST', '/api/auth/verify', { email: 'new@example.com', code });
  const cookie = v.setCookie[0].split(';')[0];
  const named = await H.api(base, 'POST', '/api/auth/name', { name: 'Newbie', confirm: true, dateOfBirth: '1992-02-02' }, cookie);
  assert.strictEqual(named.status, 200, JSON.stringify(named.json));
  assert.strictEqual(named.json.account.dateOfBirth, undefined);
  const me = await H.api(base, 'GET', '/api/auth/me', null, cookie);
  assert.strictEqual(me.json.account.dateOfBirth, undefined);
  assert.strictEqual(me.json.membership.active, false);

  assert.strictEqual((await H.api(base, 'POST', '/api/auth/request', { email: 'kid@example.com' })).status, 200);
  const kidCode = [...require('../server')._internals.mailer.outbox].reverse().find((m) => m.to === 'kid@example.com').code;
  const kidV = await H.api(base, 'POST', '/api/auth/verify', { email: 'kid@example.com', code: kidCode });
  const kidCookie = kidV.setCookie[0].split(';')[0];
  const refused = await H.api(base, 'POST', '/api/auth/name', { name: 'Kiddo', confirm: true, dateOfBirth: ymdOffset(-365 * 10) }, kidCookie);
  assert.strictEqual(refused.status, 400);
  assert.strictEqual(refused.json.error, 'dob-underage');
}));

test('the redesigned shop header has a back arrow, level badge, giant coin and username link', () => {
  assert.doesNotMatch(shop, /Coin shop/);
  assert.doesNotMatch(shop, /Close shop/);
  assert.doesNotMatch(shop, /id="shop-title"/);
  assert.doesNotMatch(shop, /id="btn-shop-close"/);
  assert.match(shop, /id="btn-shop-back"[^>]*>←</);
  assert.match(shop, /id="shop-level-badge"/);
  assert.match(shop, /id="shop-level-num"/);
  assert.match(shop, /id="shop-level-word"/);
  assert.match(shop, /id="shop-coin-flip"/);
  assert.match(shop, /id="shop-coin-amount"/);
  assert.match(shop, /id="shop-account-link"/);
  assert.match(shop, /data-i18n="haveACode">Have a code\?</);
  assert.match(CSS, /\.shop-promo-row \{[^}]*flex-direction:\s*column/);
  assert.match(CSS, /\.shop-promo-row \{[^}]*width:\s*min\(50%,\s*200px\)/);
  assert.match(CSS, /#btn-shop-promo \{[^}]*width:\s*100%/);
  assert.match(CSS, /button\.shop-back \{[^}]*color:\s*var\(--accent\)/);
  assert.match(CSS, /\.shop-level-badge \{[^}]*background:\s*var\(--accent\)/);
  assert.match(CSS, /\.shop-level-badge \{[^}]*color:\s*#111317/);
  assert.match(CSS, /\.shop-giant-coin:hover \.shop-coin-face/);
  assert.match(CSS, /rotateY/);
  assert.match(APP, /id=\"shop-account-link\"|\$\('shop-account-link'\)/);
  assert.match(fnSource('renderShopHeader'), /shop-level-num/);
  assert.match(fnSource('renderShopHeader'), /shop-coin-amount/);
  assert.match(fnSource('setAccountOpen'), /account-panel/);
});

test('the Account modal shows username, email, plan and owned items, and never date of birth', () => {
  for (const id of ['account-detail-name', 'account-detail-email', 'account-detail-membership', 'account-items', 'account-items-body', 'btn-account-back', 'account-username-input', 'account-detail-birth-year', 'account-country-input']) {
    assert.match(account, new RegExp('id="' + id + '"'), id);
  }
  const order = ['account-username-row', 'account-email-row', 'account-pin-row', 'account-birth-year-row', 'account-country-row', 'account-tier-row', 'account-items']
    .map((id) => account.indexOf('id="' + id + '"'));
  assert.ok(order.every((n) => n >= 0) && order.every((n, i) => i === 0 || n > order[i - 1]), 'Account rows stay in Username, Email, Recovery PIN, YOB, Location, Tier, Assets order');
  assert.doesNotMatch(account, /account-detail-dob|Date of birth/);
  assert.match(HTML, /id="auth-country-input"/);
  assert.doesNotMatch(HTML, /id="auth-handle-input"/);
  assert.doesNotMatch(HTML, /id="account-handle-row"/);
  const EN = strings('en');
  const ES = strings('es');
  assert.strictEqual(EN.get('accountName'), 'Username');
  assert.strictEqual(ES.get('accountName'), 'Nombre de usuario');
  assert.strictEqual(EN.get('accountEmail'), 'Email');
  assert.strictEqual(ES.get('accountEmail'), 'Correo');
  assert.strictEqual(EN.get('birthYearLabel'), 'YOB');
  assert.strictEqual(ES.get('birthYearLabel'), 'Año nac.');
  assert.strictEqual(EN.get('countryLabel'), 'Location');
  assert.strictEqual(ES.get('countryLabel'), 'Ubicación');
  assert.strictEqual(EN.get('accountMembership'), 'Tier');
  assert.strictEqual(ES.get('accountMembership'), 'Plan');
  assert.strictEqual(EN.get('pickNameTitle'), 'Pick your username');
  assert.strictEqual(ES.get('pickNameTitle'), 'Elige tu nombre de usuario');
  assert.match(HTML, /id="auth-name-input"[^>]*placeholder="Username"/);
  assert.match(HTML, /data-i18n="accountName">Username</);
  assert.match(HTML, /data-i18n="birthYearLabel">YOB</);
  assert.match(HTML, /data-i18n="accountMembership">Tier</);
  assert.match(HTML, /data-i18n="accountItems">Assets</);
  assert.strictEqual(EN.get('accountFree'), 'Free account');
  assert.strictEqual(ES.get('accountFree'), 'Cuenta gratuita');
  assert.strictEqual(EN.get('accountMember'), 'Premier Pass');
  assert.strictEqual(ES.get('accountMember'), 'Pase Premier');
  assert.strictEqual(EN.get('accountItems'), 'Assets');
  assert.strictEqual(ES.get('accountItems'), 'Artículos');
  assert.strictEqual(EN.get('accountNoItems'), 'None yet');
  assert.strictEqual(ES.get('accountNoItems'), 'Ninguno aún');
  assert.strictEqual(EN.get('accountItemCount'), '{n} items');
  assert.strictEqual(ES.get('accountItemCount'), '{n} artículos');
  assert.strictEqual(EN.get('accountEmailExists'), 'An account with this email already exists.');
  assert.strictEqual(ES.get('accountEmailExists'), 'Ya existe una cuenta con este correo.');
  assert.strictEqual(EN.get('haveACode'), 'Have a code?');
  assert.strictEqual(ES.get('haveACode'), '¿Tienes un código?');
  assert.strictEqual(EN.get('dobUnderage'), 'You must be at least 18 years old to create an account.');
  assert.strictEqual(ES.get('dobUnderage'), 'Debes tener al menos 18 años para crear una cuenta.');
  assert.match(fnSource('membershipLine'), /accountMember/);
  assert.match(fnSource('membershipLine'), /accountFree/);
  assert.match(fnSource('membershipLine'), /accountMember/);
  assert.match(fnSource('accountOwnedGroups'), /shopTabDecks/);
  assert.match(fnSource('accountOwnedGroups'), /shopTabBacks/);
  assert.match(fnSource('accountOwnedGroups'), /shopTabTables/);
  assert.match(fnSource('accountOwnedGroups'), /shopTabLiveHost/);
  assert.match(fnSource('accountOwnedGroups'), /shopTabPass/);
  assert.match(fnSource('renderAccountItems'), /accountNoItems/);
  assert.match(fnSource('renderAccountItems'), /account-assets/);
  assert.match(fnSource('renderAccountItems'), /accountItemCount/);
  assert.match(fnSource('renderAccountModal'), /accountCountryEditing/);
  assert.match(fnSource('renderAccountModal'), /editBtn/);
  assert.match(fnSource('renderAccountModal'), /handleSave/);
  assert.match(APP, /btn\.dataset\.mode === 'edit'/);
  assert.match(HTML, /id="btn-account-country-save"/);
  assert.doesNotMatch(HTML, /id="btn-account-country-save"[^>]*data-i18n=/);
  assert.strictEqual(EN.get('editBtn'), 'Edit');
  assert.strictEqual(ES.get('editBtn'), 'Editar');
  assert.strictEqual(EN.get('handleSave'), 'Save');
  assert.strictEqual(ES.get('handleSave'), 'Guardar');
  assert.match(HTML, /id="auth-dob-input"[^>]*type="date"/);
  assert.match(HTML, /data-i18n="dobLabel">Date of birth</);
});

test('client sign-up checks 18+ before claiming the name', () => {
  assert.match(fnSource('authCheckName'), /checkDobClient/);
  assert.match(fnSource('checkDobClient'), /age < 18/);
  assert.match(fnSource('authConfirmName'), /dateOfBirth: authState\.dateOfBirth/);
});
