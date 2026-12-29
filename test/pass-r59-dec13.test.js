'use strict';
// R59 (Dec 13, 2026, Dannel): the yearly Premier Pass ("Auto-renew yearly
// until cancelled"), USD 6.99 a year, Stripe subscription in the sandbox.
// Signed fake webhook events and a fake Stripe fetch; no network.
process.env.STRIPE_SECRET_KEY = 'sk_test_FAKE_FOR_TESTS_ONLY';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_FAKE_FOR_TESTS_ONLY';
delete process.env.CHINCHON_COINS;
delete process.env.CHINCHON_STRIPE_PASS_PRICE_ID;
const test = require('node:test');
const assert = require('node:assert');
const stripe = require('../src/stripe');
const { createServer, rooms, _internals } = require('../server');
const { mailer } = _internals;
const H = require('./coins-helpers');
const SECRET = process.env.STRIPE_WEBHOOK_SECRET;
const coins = () => _internals.coinsRef();

const DAY = 24 * 60 * 60 * 1000;
const nowS = () => Math.floor(Date.now() / 1000);
let n = 0;
const subs = {}; // fake Stripe subscriptions by id
stripe.setFetch(async (url, init) => {
  const m = /\/v1\/subscriptions\/([^/?]+)$/.exec(url);
  if (m && (!init || init.method === 'GET')) {
    const sub = subs[decodeURIComponent(m[1])];
    return sub ? { ok: true, status: 200, json: async () => sub } : { ok: false, status: 404, json: async () => ({ error: { message: 'no such subscription' } }) };
  }
  n += 1;
  if (/billing_portal/.test(url)) return { ok: true, status: 200, json: async () => ({ id: 'bps_' + n, url: 'https://billing.stripe.com/p/session/test_' + n }) };
  return { ok: true, status: 200, json: async () => ({ id: 'cs_pass_' + n, url: 'https://checkout.stripe.com/c/pay/cs_pass_' + n }) };
});

function ev(type, object, { created = nowS(), id, livemode = false } = {}) {
  n += 1;
  return { id: id || 'evt_pass_' + n, object: 'event', type, created, livemode, data: { object } };
}
function subObj(accountId, subId, cus, { status = 'active', endS, cancel = false } = {}) {
  return { id: subId, object: 'subscription', customer: cus, status, cancel_at_period_end: cancel, current_period_end: endS, metadata: { app: 'chinchon', account_id: accountId, product: 'all-access-pass' } };
}
async function startPass(base, accountId, tag, endS = nowS() + 365 * 86400) {
  const subId = 'sub_' + tag; const cus = 'cus_' + tag; const cs = 'cs_pass_sess_' + tag;
  coins().recordPassCheckout(cs, accountId);
  subs[subId] = subObj(accountId, subId, cus, { endS });
  const e = ev('checkout.session.completed', { id: cs, object: 'checkout.session', mode: 'subscription', payment_status: 'paid', subscription: subId, customer: cus, client_reference_id: accountId, metadata: { app: 'chinchon', account_id: accountId, product: 'all-access-pass' } });
  return H.sendEvent(base, e, SECRET);
}
const coinsOf = async (base, cookie) => (await H.api(base, 'GET', '/api/coins', null, cookie)).json;
const cat = (c, id) => c.catalog.find((x) => x.id === id);

test('R59 checkout: signed-in only; payment mode, one-time USD 8.99, account metadata', () => H.withServer(createServer, async (base) => {
  assert.strictEqual((await H.api(base, 'POST', '/api/pass/checkout', {})).status, 401);
  const u = await H.signUp(base, mailer, 'pass-checkout@x.co', 'Passy');
  const calls = [];
  const prev = null;
  stripe.setFetch(async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({ id: 'cs_pass_new', url: 'https://checkout.stripe.com/c/pay/cs_pass_new' }) }; });
  try {
    const r = await H.api(base, 'POST', '/api/pass/checkout', {}, u.cookie);
    assert.deepStrictEqual([r.status, r.json.url], [200, 'https://checkout.stripe.com/c/pay/cs_pass_new']);
    const form = new URLSearchParams(calls[0].init.body);
    assert.strictEqual(form.get('mode'), 'payment');
    assert.strictEqual(form.get('line_items[0][price_data][unit_amount]'), '899');
    assert.strictEqual(form.get('line_items[0][price_data][recurring][interval]'), null);
    assert.strictEqual(form.get('line_items[0][price_data][product_data][name]'), 'Chinchón Premier Pass');
    assert.strictEqual(form.get('payment_intent_data[metadata][account_id]'), u.id);
    assert.strictEqual(coins().passCheckout('cs_pass_new').account_id, u.id);
    const c = await coinsOf(base, u.cookie);
    assert.deepStrictEqual([c.pass.en, c.pass.es, c.pass.price, c.pass.status, c.pass.active], ['Premier Pass', 'Pase Premier', '$8.99', 'none', false]);
  } finally {
    stripe.setFetch(async (url, init) => {
      const m = /\/v1\/subscriptions\/([^/?]+)$/.exec(url);
      if (m) { const sub = subs[decodeURIComponent(m[1])]; return sub ? { ok: true, status: 200, json: async () => sub } : { ok: false, status: 404, json: async () => ({}) }; }
      return { ok: true, status: 200, json: async () => ({ id: 'bps_x', url: 'https://billing.stripe.com/p/session/x' }) };
    });
  }
  void prev;
}));

test('R59 active: the pass opens every deck, back, table and the Live Host unlock, without buying; duplicates are harmless', () => H.withServer(createServer, async (base) => {
  rooms.clear();
  const u = await H.signUp(base, mailer, 'pass-active@x.co', 'Activa');
  let c = await coinsOf(base, u.cookie);
  assert.strictEqual(cat(c, 'birra').open, false);
  const r = await startPass(base, u.id, 'active');
  assert.strictEqual(r.json.result, 'pass: subscription recorded', JSON.stringify(r.json));
  const again = await startPass(base, u.id, 'active');
  void again;
  c = await coinsOf(base, u.cookie);
  assert.strictEqual(c.pass.active, true);
  assert.strictEqual(c.pass.status, 'active');
  assert.ok(c.pass.renewsAt > Date.now());
  assert.strictEqual(cat(c, 'stained-glass').open, true);
  assert.strictEqual(cat(c, 'stained-glass').free, true, 'Stained Glass is free, not a pass unlock');
  assert.strictEqual(cat(c, 'stained-glass').viaPass, false);
  for (const id of ['birra', 'hispania', 'horizonte', 'negro', 'rosa', 'green-felt', 'bigger-rooms']) {
    assert.strictEqual(cat(c, id).open, true, id);
    assert.strictEqual(cat(c, id).viaPass, true, id + ' via pass');
  }
  assert.deepStrictEqual(c.owned, [], 'the pass never writes ownership');
  assert.strictEqual(c.balance, 200); // R60 welcome coins; the pass adds none
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/equip', { kind: 'deck', item: 'birra' }, u.cookie)).status, 200);
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/equip', { kind: 'table', item: 'green-felt' }, u.cookie)).json.equipped.table, 'green-felt');
  assert.deepStrictEqual((await H.api(base, 'GET', '/api/auth/me', null, u.cookie)).json.unlockedDecks, ['classic', 'stained-glass', 'birra', 'hispania', 'americana']);
  // Live Host: a 5-player private room is allowed with the pass.
  const made = await H.api(base, 'POST', '/api/room/new', { mode: 'multi', name: 'x', visibility: 'private', maxPlayers: 5 }, u.cookie);
  assert.strictEqual(made.status, 200, JSON.stringify(made.json));
  // Already active: no second subscription.
  assert.deepStrictEqual([(await H.api(base, 'POST', '/api/pass/checkout', {}, u.cookie)).status, (await H.api(base, 'POST', '/api/pass/checkout', {}, u.cookie)).json.error], [409, 'pass-already-active']);
  // Portal for managing / cancelling.
  const portal = await H.api(base, 'POST', '/api/pass/portal', {}, u.cookie);
  assert.match(portal.json.url, /^https:\/\/billing\.stripe\.com\//);
}));

test('R59 replayed and out-of-order events are idempotent', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'pass-idem@x.co', 'Idem');
  await startPass(base, u.id, 'idem');
  const t0 = nowS();
  const cancel = ev('customer.subscription.updated', subObj(u.id, 'sub_idem', 'cus_idem', { cancel: true, endS: t0 + 30 * 86400 }), { created: t0, id: 'evt_cancel_1' });
  assert.strictEqual((await H.sendEvent(base, cancel, SECRET)).json.result, 'pass: subscription updated');
  assert.strictEqual((await H.sendEvent(base, cancel, SECRET)).json.result, 'duplicate');
  // An older "not cancelled" update arriving late does not undo the cancel.
  const older = ev('customer.subscription.updated', subObj(u.id, 'sub_idem', 'cus_idem', { cancel: false, endS: t0 + 30 * 86400 }), { created: t0 - 60 });
  assert.strictEqual((await H.sendEvent(base, older, SECRET)).json.result, 'pass: stale event ignored');
  const c = await coinsOf(base, u.cookie);
  assert.deepStrictEqual([c.pass.active, c.pass.status], [true, 'ending']);
}));

test('R59 cancelled but in period keeps access; invoice.paid renews; deleted at period end lapses; bought items stay', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, mailer, 'pass-lapse@x.co', 'Lapso');
  // Bought Negro with coins before the pass.
  coins().creditPurchase({ eventId: 'evt_pl', sessionId: 'cs_pl', paymentIntent: 'pi_pl', accountId: u.id, packId: 'coins-200', amountCents: 199 });
  assert.strictEqual((await H.api(base, 'POST', '/api/shop/buy', { item: 'negro' }, u.cookie)).status, 200);
  const t0 = nowS();
  await startPass(base, u.id, 'lapse', t0 + 365 * 86400);
  // Cancel at period end.
  subs.sub_lapse = subObj(u.id, 'sub_lapse', 'cus_lapse', { cancel: true, endS: t0 + 365 * 86400 });
  await H.sendEvent(base, ev('customer.subscription.updated', subs.sub_lapse, { created: t0 + 10 }), SECRET);
  let c = await coinsOf(base, u.cookie);
  assert.deepStrictEqual([c.pass.active, c.pass.status], [true, 'ending']);
  assert.ok(c.pass.endsAt > Date.now() && c.pass.renewsAt === null);
  assert.strictEqual(cat(c, 'birra').open, true);
  // Renewal a year later (uncancelled case is the same path): invoice.paid extends the period.
  subs.sub_lapse = subObj(u.id, 'sub_lapse', 'cus_lapse', { cancel: true, endS: t0 + 700 * 86400 });
  const inv = ev('invoice.paid', { id: 'in_1', object: 'invoice', subscription: 'sub_lapse', customer: 'cus_lapse', lines: { data: [{ period: { end: t0 + 700 * 86400 } }] } }, { created: t0 + 20 });
  assert.strictEqual((await H.sendEvent(base, inv, SECRET)).json.result, 'pass: paid period recorded');
  assert.strictEqual((await H.sendEvent(base, inv, SECRET)).json.result, 'duplicate');
  assert.ok(coins().passFor(u.id).currentPeriodEnd >= (t0 + 700 * 86400) * 1000 - 1000);
  // Period over: Stripe deletes the subscription.
  subs.sub_lapse = subObj(u.id, 'sub_lapse', 'cus_lapse', { status: 'canceled', cancel: true, endS: t0 - 10 });
  await H.sendEvent(base, ev('customer.subscription.deleted', subs.sub_lapse, { created: t0 + 30 }), SECRET);
  c = await coinsOf(base, u.cookie);
  assert.deepStrictEqual([c.pass.active, c.pass.status], [false, 'ended']);
  assert.strictEqual(cat(c, 'negro').open, true, 'bought with coins: kept');
  assert.strictEqual(cat(c, 'negro').owned, true);
  for (const id of ['birra', 'horizonte', 'green-felt', 'bigger-rooms']) assert.strictEqual(cat(c, id).open, false, id + ' gone after lapse');
  assert.deepStrictEqual(c.owned, ['negro']);
  assert.strictEqual(c.equipped.deck, 'stained-glass');
}));

test('R59 subscription events for unknown subscriptions or other apps are ignored; bad signature refused', () => H.withServer(createServer, async (base) => {
  const r = await H.sendEvent(base, ev('customer.subscription.updated', { id: 'sub_nobody', object: 'subscription', customer: 'cus_nobody', status: 'active', current_period_end: nowS() + 100 }), SECRET);
  assert.match(r.json.result, /ignored/);
  const bad = await H.sendEvent(base, ev('invoice.paid', { id: 'in_x', subscription: 'sub_nobody' }), SECRET, { badSig: true });
  assert.strictEqual(bad.status, 400);
}));

test('R59 page: Pass tab first (Dec 16, Dannel), hidden with coins off; status text EN/ES without accents', () => {
  const fs = require('fs');
  const app = fs.readFileSync(require('path').join(__dirname, '..', 'public/app.js'), 'utf8');
  const tabs = app.slice(app.indexOf('const SHOP_TABS = ['), app.indexOf('];', app.indexOf('const SHOP_TABS = [')));
  assert.ok(tabs.indexOf("id: 'pass'") < tabs.indexOf("id: 'deck'"));
  assert.match(app, /tb\.id === 'pass' \? !!c\.enabled/);
  assert.match(app, /shopTabPass: 'Pass'/);
  assert.match(app, /shopTabPass: 'Pase'/);
  const es = app.slice(app.indexOf("passTitle: 'Pase"), app.indexOf("passIncluded: 'Incluido") + 40);
  assert.match(es, /pago único · Acceso de por vida/);
  assert.doesNotMatch(es, /al ano|cada ano|renueva|suscrip/i);
});
