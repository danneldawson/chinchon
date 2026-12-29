'use strict';
// Dec 29, 2026: lobby level uses the table card badge; the owner account is
// Admin by account id; rename keeps Admin, Level 20, Premier, purchases, coins, XP.

delete process.env.CHINCHON_COINS;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createServer, _internals } = require('../server');
const acc = require('../src/accounts');
const H = require('./coins-helpers');
const { ADMIN_ACCOUNT_ID, adoptAdminAccountId, releaseAdminAccount } = require('./admin-account-helpers');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');

function grantPass(accountId) {
  _internals.coinsRef().savePass({
    accountId,
    customerId: 'cus_admin_' + accountId,
    subscriptionId: 'sub_admin_' + accountId,
    status: 'active',
    currentPeriodEnd: Date.now() + 365 * 24 * 60 * 60 * 1000,
    cancelAtPeriodEnd: false,
    stateAt: Date.now(),
    lifetime: true,
  });
}

test('lobby header paints the table-style horizontal level card, not a text square', () => {
  assert.match(APP, /function renderCoins\(/);
  const render = APP.slice(APP.indexOf('function renderCoins('), APP.indexOf('function renderShopHeader('));
  assert.match(render, /levelBadgeSvg\(n\)/);
  assert.match(render, /levelAriaLabel\(n\)/);
  assert.match(CSS, /#lobby-main \.lobby-header \.lobby-player-level \.level-badge-svg/);
  assert.match(CSS, /\.level-badge-svg\s*\{[^}]*width:\s*38px;\s*height:\s*24px;/);
  assert.match(APP, /lv\.innerHTML = levelBadgeSvg\(me\.level\)/);
});

test('account tier strings include Admin / Administrador and membershipLine prefers admin', () => {
  assert.match(APP, /accountAdmin: 'Admin'/);
  assert.match(APP, /accountAdmin: 'Administrador'/);
  const fn = APP.slice(APP.indexOf('function membershipLine('), APP.indexOf('function accountOwnedGroups('));
  assert.match(fn, /account\.admin/);
  assert.match(fn, /accountAdmin/);
  assert.ok(fn.indexOf('accountAdmin') < fn.indexOf('accountMember'));
});

test('admin account payload is Admin + full access; other accounts stay Free or Premier', () => H.withServer(createServer, async (base) => {
  releaseAdminAccount(_internals.accounts);
  const admin = await H.signUp(base, _internals.mailer, 'admin-dan@example.com', 'Dan');
  adoptAdminAccountId(_internals.accounts, admin);
  const me = await H.api(base, 'GET', '/api/auth/me', null, admin.cookie);
  assert.strictEqual(me.status, 200, JSON.stringify(me.json));
  assert.strictEqual(me.json.account.id, ADMIN_ACCOUNT_ID);
  assert.strictEqual(me.json.account.admin, true);
  assert.strictEqual(me.json.account.fullAccess, true);
  assert.strictEqual(me.json.account.name, 'Dan');
  assert.strictEqual(me.json.account.level, 20);
  assert.strictEqual(_internals.accounts.get(ADMIN_ACCOUNT_ID).xp, 0, 'stored XP stays real');

  const free = await H.signUp(base, _internals.mailer, 'free-tier@example.com', 'Freebie');
  const freeMe = await H.api(base, 'GET', '/api/auth/me', null, free.cookie);
  assert.strictEqual(freeMe.json.account.admin, false);
  assert.strictEqual(freeMe.json.account.fullAccess, false);
  assert.strictEqual(freeMe.json.membership.active, false);

  const premier = await H.signUp(base, _internals.mailer, 'pass-tier@example.com', 'Passie');
  grantPass(premier.id);
  const passMe = await H.api(base, 'GET', '/api/auth/me', null, premier.cookie);
  assert.strictEqual(passMe.json.account.admin, false);
  assert.strictEqual(passMe.json.membership.active, true);

  const named = await H.signUp(base, _internals.mailer, 'named-dannel@example.com', 'Namedan');
  const namedMe = await H.api(base, 'GET', '/api/auth/me', null, named.cookie);
  assert.strictEqual(namedMe.json.account.admin, false, 'the old display name is not admin');
  assert.strictEqual(namedMe.json.account.fullAccess, false);
  releaseAdminAccount(_internals.accounts);
}));

test('renamed admin account with xp 2950 shows level 22', () => {
  const s = acc.createStore({ testLevels: acc.testLevelsFromEnv({ CHINCHON_TEST_LEVELS: 'Dannel:20' }) });
  const req = s.requestCode('owner-rename@example.com', '1.1.1.1');
  const v = s.verifyCode('owner-rename@example.com', req.code, '1.1.1.1');
  const claimed = s.claimName(v.token, 'Dannel', true, { dateOfBirth: '1990-01-15' });
  adoptAdminAccountId(s, claimed);
  s.get(ADMIN_ACCOUNT_ID).xp = 2950;
  assert.strictEqual(s.publicAccount(s.get(ADMIN_ACCOUNT_ID)).admin, true);
  assert.strictEqual(s.levelOf(ADMIN_ACCOUNT_ID), 22, '2950 XP is Level 2, plus the additive +20 bonus');

  const renamed = s.setHandle(ADMIN_ACCOUNT_ID, 'Dan', { passActive: true });
  assert.strictEqual(renamed.ok, true, JSON.stringify(renamed));
  assert.strictEqual(renamed.name, 'Dan');
  assert.strictEqual(renamed.handle, 'dan');
  const after = s.publicAccount(s.get(ADMIN_ACCOUNT_ID));
  assert.strictEqual(after.admin, true);
  assert.strictEqual(after.fullAccess, true);
  assert.strictEqual(after.level, 22);
  assert.strictEqual(after.xp, 2950 + 20 * 1000);
  assert.strictEqual(s.get(ADMIN_ACCOUNT_ID).xp, 2950);
  assert.strictEqual(s.usernameChangeState(ADMIN_ACCOUNT_ID, false).canChangeUsername, true);

  s.addXp(ADMIN_ACCOUNT_ID, 50, 'after-rename');
  assert.strictEqual(s.get(ADMIN_ACCOUNT_ID).xp, 3000);
  assert.strictEqual(s.levelOf(ADMIN_ACCOUNT_ID), 23, 'earned XP still advances the additive bonus bar');
});

test('admin can rename twice in a row; a normal Premier account is still blocked by the cooldown', () => H.withServer(createServer, async (base) => {
  releaseAdminAccount(_internals.accounts);
  const admin = await H.signUp(base, _internals.mailer, 'admin-rename@example.com', 'Ownerx');
  adoptAdminAccountId(_internals.accounts, admin);
  const first = await H.api(base, 'POST', '/api/auth/handle', { handle: 'Dan' }, admin.cookie);
  assert.strictEqual(first.status, 200, JSON.stringify(first.json));
  assert.strictEqual(first.json.name, 'Dan');
  const second = await H.api(base, 'POST', '/api/auth/handle', { handle: 'Danny' }, admin.cookie);
  assert.strictEqual(second.status, 200, JSON.stringify(second.json));
  assert.strictEqual(second.json.name, 'Danny');
  const me = await H.api(base, 'GET', '/api/auth/me', null, admin.cookie);
  assert.strictEqual(me.json.account.canChangeUsername, true);
  assert.strictEqual(me.json.account.admin, true);
  assert.strictEqual(me.json.account.level, 20);

  const other = await H.signUp(base, _internals.mailer, 'pass-rename@example.com', 'Passkeep');
  grantPass(other.id);
  const blockedTaken = await H.api(base, 'POST', '/api/auth/handle', { handle: 'Danny' }, other.cookie);
  assert.strictEqual(blockedTaken.status, 400);
  assert.strictEqual(blockedTaken.json.error, 'handle-taken');

  const renamed = await H.api(base, 'POST', '/api/auth/handle', { handle: 'Passnext' }, other.cookie);
  assert.strictEqual(renamed.status, 200, JSON.stringify(renamed.json));
  const again = await H.api(base, 'POST', '/api/auth/handle', { handle: 'Passlater' }, other.cookie);
  assert.strictEqual(again.status, 429);
  assert.strictEqual(again.json.error, 'username-change-wait');
  const otherMe = await H.api(base, 'GET', '/api/auth/me', null, other.cookie);
  assert.strictEqual(otherMe.json.account.canChangeUsername, false);
  releaseAdminAccount(_internals.accounts);
}));

test('a Premier player who renames keeps Premier, purchases, coins, and XP', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'keep-rename@example.com', 'Keepme');
  grantPass(u.id);
  const coins = _internals.coinsRef();
  assert.ok(coins, 'coins store is on under Node 24');
  _internals.accounts.addXp(u.id, 2950, 'keep-xp');
  const bought = await H.api(base, 'POST', '/api/shop/buy', { item: 'hispania' }, u.cookie);
  assert.strictEqual(bought.status, 200, JSON.stringify(bought.json));
  const beforeCoins = coins.balance(u.id);
  const beforeOwned = coins.owned(u.id).slice().sort();
  assert.ok(beforeOwned.includes('hispania'));

  const renamed = await H.api(base, 'POST', '/api/auth/handle', { handle: 'Keptname' }, u.cookie);
  assert.strictEqual(renamed.status, 200, JSON.stringify(renamed.json));
  const me = await H.api(base, 'GET', '/api/auth/me', null, u.cookie);
  assert.strictEqual(me.json.account.id, u.id);
  assert.strictEqual(me.json.account.name, 'Keptname');
  assert.strictEqual(me.json.account.handle, 'keptname');
  assert.strictEqual(me.json.account.xp, 2950);
  assert.strictEqual(me.json.account.level, 2);
  assert.strictEqual(me.json.membership.active, true);
  assert.strictEqual(coins.balance(u.id), beforeCoins);
  assert.deepStrictEqual(coins.owned(u.id).slice().sort(), beforeOwned);
  assert.ok(me.json.unlockedDecks.includes('hispania'));
}));

test('HTTP: renamed admin with xp 2950 reports level 22 on /api/auth/me', () => H.withServer(createServer, async (base) => {
  releaseAdminAccount(_internals.accounts);
  const admin = await H.signUp(base, _internals.mailer, 'admin-level22@example.com', 'Dannel');
  adoptAdminAccountId(_internals.accounts, admin);
  _internals.accounts.get(ADMIN_ACCOUNT_ID).xp = 2950;
  const renamed = await H.api(base, 'POST', '/api/auth/handle', { handle: 'Dan' }, admin.cookie);
  assert.strictEqual(renamed.status, 200, JSON.stringify(renamed.json));
  assert.strictEqual(renamed.json.name, 'Dan');
  const me = await H.api(base, 'GET', '/api/auth/me', null, admin.cookie);
  assert.strictEqual(me.status, 200, JSON.stringify(me.json));
  assert.strictEqual(me.json.account.id, ADMIN_ACCOUNT_ID);
  assert.strictEqual(me.json.account.name, 'Dan');
  assert.strictEqual(me.json.account.handle, 'dan');
  assert.strictEqual(me.json.account.admin, true);
  assert.strictEqual(me.json.account.level, 22);
  assert.strictEqual(_internals.accounts.get(ADMIN_ACCOUNT_ID).xp, 2950);
  releaseAdminAccount(_internals.accounts);
}));

test('CHINCHON_TEST_LEVELS can key the bonus by account id', () => {
  const s = acc.createStore({ testLevels: { [ADMIN_ACCOUNT_ID]: 20 } });
  const req = s.requestCode('id-level@example.com', '1.1.1.1');
  const v = s.verifyCode('id-level@example.com', req.code, '1.1.1.1');
  const claimed = s.claimName(v.token, 'Dan', true, { dateOfBirth: '1990-01-15' });
  adoptAdminAccountId(s, claimed);
  assert.strictEqual(s.levelOf(ADMIN_ACCOUNT_ID), 20);
});
