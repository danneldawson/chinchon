'use strict';
// 7-day Premier Pass trial: eligibility, one trial, admin exclusion, cancel,
// day-5 reminder once, day-7 charge once, failure path, restart and webhook
// idempotency. Stripe is mocked; no network.
process.env.STRIPE_SECRET_KEY = 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_FAKE_FOR_TESTS_ONLY';
delete process.env.CHINCHON_COINS;
delete process.env.CHINCHON_STRIPE_PASS_PRICE_ID;

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const trial = require('../src/trial');
const pass = require('../src/pass');
const stripe = require('../src/stripe');
const { createCoinStore } = require('../src/coins');
const { createServer, _internals } = require('../server');
const H = require('./coins-helpers');
const { ADMIN_ACCOUNT_ID, adoptAdminAccountId, releaseAdminAccount } = require('./admin-account-helpers');

const SECRET = process.env.STRIPE_WEBHOOK_SECRET;
const coins = () => _internals.coinsRef();
const DAY = trial.DAY_MS;
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

let n = 0;
const stripeCalls = [];
let piMode = 'ok';
stripe.setFetch(async (url, init) => {
  stripeCalls.push({ url, init, body: init && init.body });
  const method = (init && init.method) || 'GET';
  if (/\/v1\/customers$/.test(url) && method === 'POST') {
    n += 1;
    return { ok: true, status: 200, json: async () => ({ id: 'cus_trial_' + n }) };
  }
  if (/\/v1\/customers\//.test(url) && method === 'POST') {
    return { ok: true, status: 200, json: async () => ({ id: 'cus_trial' }) };
  }
  if (/\/v1\/checkout\/sessions$/.test(url) && method === 'POST') {
    n += 1;
    return { ok: true, status: 200, json: async () => ({ id: 'cs_trial_' + n, url: 'https://checkout.stripe.com/c/setup/cs_trial_' + n, setup_intent: 'seti_trial_' + n }) };
  }
  if (/\/v1\/setup_intents\//.test(url)) {
    const id = decodeURIComponent(url.split('/').pop());
    return { ok: true, status: 200, json: async () => ({ id, object: 'setup_intent', status: 'succeeded', payment_method: 'pm_trial_1', customer: 'cus_trial_1' }) };
  }
  if (/\/v1\/payment_intents$/.test(url) && method === 'POST') {
    n += 1;
    if (piMode === 'auth') {
      return { ok: false, status: 402, json: async () => ({ error: { code: 'authentication_required', message: 'auth required', payment_intent: { id: 'pi_trial_fail_' + n } } }) };
    }
    if (piMode === 'fail') {
      return { ok: false, status: 402, json: async () => ({ error: { code: 'card_declined', message: 'declined', payment_intent: { id: 'pi_trial_fail_' + n } } }) };
    }
    return { ok: true, status: 200, json: async () => ({ id: 'pi_trial_' + n, object: 'payment_intent', status: 'succeeded', amount: 899, currency: 'usd' }) };
  }
  n += 1;
  return { ok: true, status: 200, json: async () => ({ id: 'cs_other_' + n, url: 'https://checkout.stripe.com/c/pay/cs_other_' + n }) };
});

function ev(type, object, { created = Math.floor(Date.now() / 1000), id, livemode = false } = {}) {
  n += 1;
  return { id: id || 'evt_trial_' + n, object: 'event', type, created, livemode, data: { object } };
}

async function startTrialCheckout(base, cookie) {
  return H.api(base, 'POST', '/api/pass/trial', {}, cookie);
}

async function confirmSetup(base, accountId, sessionId, eventId) {
  coins().saveTrial({ accountId, status: 'pending_setup', sessionId, customerId: 'cus_trial_1', setupIntent: 'seti_' + sessionId });
  return H.sendEvent(base, ev('checkout.session.completed', {
    id: sessionId, object: 'checkout.session', mode: 'setup', payment_status: 'no_payment_required',
    setup_intent: 'seti_' + sessionId, customer: 'cus_trial_1', client_reference_id: accountId,
    metadata: { app: 'chinchon', account_id: accountId, product: 'all-access-pass', trial: '1' },
  }, { id: eventId }), SECRET);
}

function piPosts() {
  return stripeCalls.filter((c) => /\/v1\/payment_intents$/.test(c.url) && c.init && c.init.method === 'POST');
}

test('trial rules: eligibility, one trial, admin exclusion, days left, charge key', () => {
  assert.strictEqual(trial.eligible({ signedIn: false }).error, 'not-signed-in');
  assert.strictEqual(trial.eligible({ accountId: ADMIN_ACCOUNT_ID, signedIn: true }).error, 'admin-excluded');
  assert.strictEqual(trial.eligible({ accountId: 'acc_x', signedIn: true, ownsPass: true }).error, 'pass-already-active');
  assert.strictEqual(trial.eligible({ accountId: 'acc_x', signedIn: true, trialRow: { status: 'ended' } }).error, 'trial-already-used');
  assert.deepStrictEqual(trial.eligible({ accountId: 'acc_x', signedIn: true }), { ok: true });
  const start = 1_000_000;
  assert.strictEqual(trial.trialEndsAt(start), start + 7 * DAY);
  assert.strictEqual(trial.daysLeft(start + 7 * DAY, start), 7);
  assert.strictEqual(trial.daysLeft(start + DAY, start), 1);
  assert.strictEqual(trial.chargeKey('acc_x'), 'trial-charge:acc_x');
  assert.strictEqual(trial.trialAccessActive({ status: 'cancelled', endsAt: Date.now() + DAY }), true);
  assert.strictEqual(trial.reminderDue({ status: 'trialing', startedAt: Date.now() - 5 * DAY, endsAt: Date.now() + 2 * DAY }, Date.now()), true);
});

test('guest cannot start a trial; signed-in eligible player can; checkout is setup mode', () => H.withServer(createServer, async (base) => {
  assert.strictEqual((await H.api(base, 'POST', '/api/pass/trial', {})).status, 401);
  const guestCoins = (await H.api(base, 'GET', '/api/coins')).json;
  assert.strictEqual(guestCoins.pass.trial.eligible, false);
  const u = await H.signUp(base, _internals.mailer, 'trial-elig@x.co', 'Trialy');
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(c.pass.trial.eligible, true);
  const r = await startTrialCheckout(base, u.cookie);
  assert.strictEqual(r.status, 200, JSON.stringify(r.json));
  assert.match(r.json.url, /checkout\.stripe\.com/);
  const last = [...stripeCalls].reverse().find((x) => /checkout\/sessions$/.test(x.url));
  const form = new URLSearchParams(last.init.body);
  assert.strictEqual(form.get('mode'), 'setup');
  assert.strictEqual(form.get('metadata[trial]'), '1');
  assert.strictEqual(form.get('line_items[0][price_data][unit_amount]'), null);
}));

test('admin account is excluded and keeps access as now', () => H.withServer(createServer, async (base) => {
  releaseAdminAccount(_internals.accounts);
  const admin = await H.signUp(base, _internals.mailer, 'trial-admin@x.co', 'Dan');
  adoptAdminAccountId(_internals.accounts, admin);
  const me = await H.api(base, 'GET', '/api/auth/me', null, admin.cookie);
  assert.strictEqual(me.json.account.id, ADMIN_ACCOUNT_ID);
  assert.strictEqual(me.json.account.fullAccess, true);
  const c = (await H.api(base, 'GET', '/api/coins', null, admin.cookie)).json;
  assert.strictEqual(c.pass.trial.eligible, false);
  const r = await startTrialCheckout(base, admin.cookie);
  assert.strictEqual(r.status, 403);
  assert.strictEqual(r.json.error, 'admin-excluded');
  releaseAdminAccount(_internals.accounts);
}));

test('confirmed setup webhook starts the trial once; a repeat is a duplicate', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'trial-hook@x.co', 'Hooky');
  const started = await confirmSetup(base, u.id, 'cs_trial_hook', 'evt_trial_hook_1');
  assert.strictEqual(started.json.result, 'trial: started', JSON.stringify(started.json));
  const row = coins().trialFor(u.id);
  assert.strictEqual(row.status, 'trialing');
  assert.ok(row.endsAt > Date.now());
  assert.strictEqual(trial.trialAccessActive(row), true);
  assert.strictEqual(pass.isPassActive(coins().passFor(u.id)), false);
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(c.pass.active, false);
  assert.strictEqual(c.pass.trial.access, true);
  assert.ok(c.pass.trial.daysLeft >= 6);
  const hispania = c.catalog.find((x) => x.id === 'hispania');
  assert.strictEqual(hispania.open, true);
  const again = await H.sendEvent(base, ev('checkout.session.completed', {
    id: 'cs_trial_hook', object: 'checkout.session', mode: 'setup',
    setup_intent: 'seti_cs_trial_hook', customer: 'cus_trial_1', client_reference_id: u.id,
    metadata: { app: 'chinchon', account_id: u.id, product: 'all-access-pass', trial: '1' },
  }, { id: 'evt_trial_hook_1' }), SECRET);
  assert.strictEqual(again.json.result, 'duplicate');
  const second = await startTrialCheckout(base, u.cookie);
  assert.strictEqual(second.status, 409);
  assert.strictEqual(second.json.error, 'trial-already-used');
}));

test('cancel keeps access until day 7 and the day-7 job never charges a cancelled trial', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'trial-cancel@x.co', 'Cancely');
  await confirmSetup(base, u.id, 'cs_trial_cancel', 'evt_trial_cancel_1');
  const cancel = await H.api(base, 'POST', '/api/pass/trial/cancel', {}, u.cookie);
  assert.strictEqual(cancel.status, 200, JSON.stringify(cancel.json));
  const row = coins().trialFor(u.id);
  assert.strictEqual(row.status, 'cancelled');
  assert.strictEqual(trial.trialAccessActive(row), true);
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(c.pass.trial.access, true);
  assert.strictEqual(c.pass.trial.cancelled, true);
  const before = piPosts().length;
  coins().saveTrial({ accountId: u.id, endsAt: Date.now() - 1000, startedAt: Date.now() - 7 * DAY });
  await _internals.runPassTrialJob();
  assert.strictEqual(piPosts().length, before);
  assert.strictEqual(coins().trialFor(u.id).status, 'ended');
  assert.strictEqual(trial.trialAccessActive(coins().trialFor(u.id)), false);
  assert.strictEqual(pass.isPassActive(coins().passFor(u.id)), false);
}));

test('day-5 reminder email is sent once', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'trial-remind@x.co', 'Remind');
  await confirmSetup(base, u.id, 'cs_trial_remind', 'evt_trial_remind_1');
  const startedAt = Date.now() - 5 * DAY - 1000;
  coins().saveTrial({ accountId: u.id, startedAt, endsAt: startedAt + 7 * DAY });
  const before = _internals.mailer.outbox.filter((m) => m.kind === 'plain' && m.to === 'trial-remind@x.co').length;
  await _internals.runPassTrialJob();
  await _internals.runPassTrialJob();
  const mails = _internals.mailer.outbox.filter((m) => m.kind === 'plain' && m.to === 'trial-remind@x.co');
  assert.strictEqual(mails.length, before + 1);
  assert.match(mails[mails.length - 1].text, /\$8\.99/);
  assert.match(mails[mails.length - 1].text, /Lifetime access/);
  assert.match(mails[mails.length - 1].text, /Cancel trial:/);
  assert.ok(coins().trialFor(u.id).reminderSentAt);
}));

test('day-7 charge runs once, grants Lifetime access, and a restart does not charge again', () => H.withServer(createServer, async (base) => {
  piMode = 'ok';
  const u = await H.signUp(base, _internals.mailer, 'trial-charge@x.co', 'Chargey');
  await confirmSetup(base, u.id, 'cs_trial_charge', 'evt_trial_charge_1');
  coins().saveTrial({
    accountId: u.id, startedAt: Date.now() - 7 * DAY - 1000, endsAt: Date.now() - 1000,
    customerId: 'cus_trial_1', paymentMethod: 'pm_trial_1',
  });
  const before = piPosts().length;
  await _internals.runPassTrialJob();
  await _internals.runPassTrialJob();
  const posts = piPosts().slice(before);
  assert.strictEqual(posts.length, 1);
  assert.strictEqual(posts[0].init.headers['Idempotency-Key'], 'trial-charge:' + u.id);
  const row = coins().passFor(u.id);
  assert.strictEqual(row.lifetime, true);
  assert.strictEqual(pass.isPassActive(row), true);
  assert.strictEqual(coins().trialFor(u.id).status, 'charged');
  const paid = await H.sendEvent(base, ev('payment_intent.succeeded', {
    id: coins().trialFor(u.id).chargePaymentIntent, object: 'payment_intent', status: 'succeeded',
    amount: 899, currency: 'usd', customer: 'cus_trial_1',
    metadata: { app: 'chinchon', account_id: u.id, product: 'all-access-pass', trial: '1' },
  }, { id: 'evt_trial_pi_1' }), SECRET);
  assert.match(paid.json.result, /trial: charged|duplicate/);
  const again = await H.sendEvent(base, ev('payment_intent.succeeded', {
    id: coins().trialFor(u.id).chargePaymentIntent, object: 'payment_intent', status: 'succeeded',
    amount: 899, currency: 'usd', customer: 'cus_trial_1',
    metadata: { app: 'chinchon', account_id: u.id, product: 'all-access-pass', trial: '1' },
  }, { id: 'evt_trial_pi_1' }), SECRET);
  assert.strictEqual(again.json.result, 'duplicate');
}));

test('day-7 authentication_required ends trial access, asks to confirm payment, emails once', () => H.withServer(createServer, async (base) => {
  piMode = 'auth';
  const u = await H.signUp(base, _internals.mailer, 'trial-fail@x.co', 'Failer');
  await confirmSetup(base, u.id, 'cs_trial_fail', 'evt_trial_fail_1');
  coins().saveTrial({
    accountId: u.id, startedAt: Date.now() - 7 * DAY - 1000, endsAt: Date.now() - 1000,
    customerId: 'cus_trial_1', paymentMethod: 'pm_trial_1',
  });
  await _internals.runPassTrialJob();
  await _internals.runPassTrialJob();
  piMode = 'ok';
  const row = coins().trialFor(u.id);
  assert.strictEqual(row.status, 'failed');
  assert.strictEqual(row.needsConfirm, true);
  assert.strictEqual(trial.trialAccessActive(row), false);
  assert.strictEqual(pass.isPassActive(coins().passFor(u.id)), false);
  const c = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(c.pass.trial.needsConfirm, true);
  assert.strictEqual(c.pass.trial.access, false);
  const mails = _internals.mailer.outbox.filter((m) => m.kind === 'plain' && m.to === 'trial-fail@x.co');
  assert.strictEqual(mails.length, 1);
  assert.match(mails[0].text, /Confirm payment to keep Premier/);
}));

test('persisted trial state survives a store restart and still charges only once', async () => {
  const file = path.join(__dirname, '..', 'coins-trial-restart-test.db');
  for (const f of [file, file + '-wal', file + '-shm']) { try { fs.unlinkSync(f); } catch { /* none */ } }
  const a = createCoinStore({ file });
  a.saveTrial({
    accountId: 'acc_restart', status: 'trialing', startedAt: Date.now() - 7 * DAY,
    endsAt: Date.now() - 10, customerId: 'cus_r', paymentMethod: 'pm_r',
    chargeKey: 'trial-charge:acc_restart', chargePaymentIntent: 'pi_restart_1',
  });
  a.savePass({ accountId: 'acc_restart', lifetime: true, status: 'active', paymentIntent: 'pi_restart_1', stateAt: Date.now() });
  a.saveTrial({ accountId: 'acc_restart', status: 'charged' });
  a.close();
  const b = createCoinStore({ file });
  const row = b.trialFor('acc_restart');
  assert.strictEqual(row.status, 'charged');
  assert.strictEqual(row.chargeKey, 'trial-charge:acc_restart');
  assert.strictEqual(pass.isPassActive(b.passFor('acc_restart')), true);
  b.close();
  for (const f of [file, file + '-wal', file + '-shm']) { try { fs.unlinkSync(f); } catch { /* none */ } }
});

test('EN/ES trial strings use Premier Pass wording and never yearly or Premium Pass', () => {
  assert.match(APP, /passTrialStart: 'Start 7-day free trial'/);
  assert.match(APP, /passTrialStart: 'Prueba gratis 7 días'/);
  assert.match(APP, /passTrialDays: 'Prueba: quedan \{n\} días'/);
  assert.match(APP, /passTrialDay: 'Prueba: queda 1 día'/);
  assert.match(APP, /passTrialCancelled: 'Prueba cancelada. El acceso sigue hasta el final del día 7 y no se cobra nada.'/);
  assert.match(APP, /passTrialSignIn: 'Inicia sesión con tu correo para empezar la prueba gratis de 7 días.'/);
  assert.match(APP, /\$8\.99 charged once on \{date\} for Lifetime access unless you cancel\. No renewals\./);
  assert.match(APP, /Trial: \{n\} days left/);
  assert.match(APP, /Cancel trial/);
  assert.match(APP, /Confirm payment to keep Premier/);
  assert.doesNotMatch(APP, /Premium Pass/);
  assert.doesNotMatch(APP, /Yearly Pass/);
});
