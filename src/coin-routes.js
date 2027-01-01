'use strict';

// HTTP routes for coins and the shop (Dec 11, 2026). server.js hands every
// /api/coins, /api/shop, /api/stripe and /api/admin request here.
//
//   GET  /api/coins                 balance, history, catalog, packs (anyone; guests see the catalog)
//   POST /api/coins/checkout        { pack } -> Stripe Checkout url (signed in only)
//   POST /api/stripe/webhook        Stripe events (raw body + signature check)
//   POST /api/shop/buy              { item } spend coins on an item or pack (signed in)
//   POST /api/shop/equip            { kind, item } save the choice (signed in; free or owned only)
//   GET  /api/admin/coins?account=  lots, history, flags (Bearer CHINCHON_ADMIN_TOKEN)
//   POST /api/admin/refund          { lotId } refund one purchase, only if wholly unused and within 14 days (Bearer token)
//
// Coins are credited ONLY from a verified checkout.session.completed (or
// async_payment_succeeded) webhook, once per event, session and payment.

const crypto = require('crypto');
const shop = require('../public/deck-levels.js');
const coinsMod = require('./coins');
const stripeMod = require('./stripe');
const passMod = require('./pass');
const trialMod = require('./trial');
const { createTrialJob } = require('./trial-job');
const { createAdminAuth, tokenMatches } = require('./admin-auth');
const suspensionsMod = require('./suspensions');

const MAX_WEBHOOK_BYTES = 512 * 1024;

function readRaw(req, max = MAX_WEBHOOK_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (c) => {
      if (tooBig) return;
      size += c.length;
      if (size > max) { tooBig = true; chunks.length = 0; reject(Object.assign(new Error('request body too large'), { status: 413 })); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!tooBig) resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}

function createCoinRoutes(deps) {
  const { getCoins, accounts, requestAccount, readBody, sendJson, env = process.env, log = console, lookupCoinPromo, redeemCoinPromo, mailer } = deps;
  const trialJob = createTrialJob({ getCoins, accounts, mailer, env, log });
  const coins = () => getCoins();
  const key = () => env.STRIPE_SECRET_KEY || '';
  const webhookSecret = () => env.STRIPE_WEBHOOK_SECRET || '';
  const adminAuth = createAdminAuth(env);
  const adminToken = () => env.CHINCHON_ADMIN_TOKEN || '';
  // Dec 13, 2026: a suspended account cannot buy coins or the pass (or spend
  // coins). Sign-in is already refused and sessions ended; this is the guard
  // if a suspended account's request ever got this far.
  function suspendedReply(a) {
    const s = a && accounts.suspensionForAccount ? accounts.suspensionForAccount(a.id) : null;
    return s ? { status: 403, body: { error: 'account-suspended', message: suspensionsMod.playerMessage(s) } } : null;
  }
  const liveKey = () => stripeMod.isLiveKey(key());
  const passPriceId = () => env.CHINCHON_STRIPE_PASS_PRICE_ID || '';
  // R59: the pass was sandbox-only at first; Dec 15, 2026 Dannel said yes to
  // selling it with the live key too ("Yes, go ahead").
  const passBuyEnabled = () => !!coins() && !!key();

  function passActiveFor(accountId) {
    if (!coins() || !accountId) return false;
    if (passMod.isPassActive(coins().passFor(accountId))) return true;
    return trialMod.trialAccessActive(coins().trialFor(accountId));
  }
  function trialSummary(a) {
    const row = a && coins() ? coins().trialFor(a.id) : null;
    const now = Date.now();
    const access = trialMod.trialAccessActive(row, now);
    const owns = !!(a && coins() && passMod.isPassActive(coins().passFor(a.id)));
    const admin = !!(a && accounts.isAdminAccount && accounts.isAdminAccount(a.id));
    const elig = trialMod.eligible({
      accountId: a && a.id, signedIn: !!a, ownsPass: owns, trialRow: row, isAdmin: admin,
    });
    return {
      eligible: !!(a && elig.ok && passBuyEnabled()),
      access,
      active: !!(row && row.status === 'trialing' && access),
      cancelled: !!(row && row.status === 'cancelled' && access),
      daysLeft: access ? trialMod.daysLeft(row.endsAt, now) : 0,
      endsAt: row && row.endsAt || null,
      chargeAt: row && row.endsAt || null,
      needsConfirm: !!(row && row.needsConfirm && !owns),
      status: row ? row.status : 'none',
      used: trialMod.hasTrialled(row),
    };
  }
  // Full-access tester, or an active pass for this catalog kind.
  function opensAll(a, kind) {
    return fullAccess(a) || passMod.passCovers(kind, passActiveFor(a && a.id));
  }
  const priceIdFor = (pack) => env[`STRIPE_PRICE_${pack.coins}`] || '';

  function fullAccess(a) { return !!(a && accounts.hasFullAccess(a.id)); }

  // The catalog as this player sees it: price, owned, open (usable now).
  function catalogFor(a) {
    const owned = a && coins() ? coins().owned(a.id) : [];
    const passOn = passActiveFor(a && a.id);
    return shop.CATALOG.map((x) => {
      if (x.kind === 'pack') {
        const price = shop.packPrice(x.id, owned);
        return { id: x.id, kind: x.kind, en: x.en, es: x.es, items: x.items, listPrice: x.price, price, owned: price === 0, open: false, dollars: shop.dollars(price) };
      }
      const open = shop.isOpen(x.id, owned, fullAccess(a) || passMod.passCovers(x.kind, passOn));
      const bought = owned.includes(x.id);
      // viaPass: usable only thanks to the pass (not free, not bought).
      return { id: x.id, kind: x.kind, en: x.en, es: x.es, price: x.price, free: x.price === 0, owned: bought, open, viaPass: open && !bought && x.price !== 0 && !fullAccess(a) && passMod.passCovers(x.kind, passOn), dollars: shop.dollars(x.price) };
    });
  }

  function equippedFor(a) {
    const owned = coins() ? coins().owned(a.id) : [];
    const full = fullAccess(a);
    const saved = coins() ? coins().equipped(a.id) : {};
    const out = {};
    for (const kind of shop.KINDS) {
      const id = saved[kind];
      out[kind] = id && shop.isOpen(id, owned, full || passMod.passCovers(kind, passActiveFor(a && a.id))) && shop.item(id).kind === kind ? id : shop.DEFAULTS[kind];
    }
    return out;
  }

  // R59: the pass as the shop shows it.
  function passSummary(a) {
    const row = a && coins() ? coins().passFor(a.id) : null;
    const st = passMod.passState(row);
    return {
      id: passMod.PASS.id, en: passMod.PASS.en, es: passMod.PASS.es,
      price: '$' + (passMod.PASS.cents / 100).toFixed(2), lifetime: true,
      buyEnabled: passBuyEnabled(),
      active: st.active, status: st.status, renewsAt: st.renewsAt, endsAt: st.endsAt,
      expiresAt: st.expiresAt, cancelAtPeriodEnd: st.cancelAtPeriodEnd,
      canManage: !!(row && row.customerId && !row.lifetime && !st.lifetime) && !!key(),
      trial: trialSummary(a),
    };
  }

  function summary(a) {
    const base = {
      enabled: !!coins(),
      buyEnabled: !!coins() && !!key(),
      testMode: !!key() && !liveKey(),
      signedIn: !!a,
      packs: coinsMod.PACKS.map((p) => ({ id: p.id, coins: p.coins, cents: p.cents, price: `$${(p.cents / 100).toFixed(2)}` })),
      catalog: catalogFor(a),
      defaults: shop.DEFAULTS,
      pass: passSummary(a && coins() ? a : null),
    };
    if (!a || !coins()) return { ...base, balance: 0, owned: [], equipped: { ...shop.DEFAULTS }, history: [] };
    return {
      ...base,
      balance: coins().balance(a.id),
      // R60: welcome coins still held (0 if none). Shown as a small note.
      bonusCoins: coins().bonusRemaining(a.id),
      owned: coins().owned(a.id),
      equipped: equippedFor(a),
      history: coins().history(a.id, 10),
      fullAccess: fullAccess(a),
    };
  }

  function baseUrl(req) {
    if (env.CHINCHON_PUBLIC_URL) return String(env.CHINCHON_PUBLIC_URL).replace(/\/+$/, '');
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
    return `${proto === 'https' ? 'https' : 'http'}://${req.headers.host || 'localhost'}`;
  }

  // ---- webhook ---------------------------------------------------------
  function packFromSession(s) {
    const md = (s && s.metadata) || {};
    if (md.app && md.app !== 'chinchon') return null;
    const known = s && s.id && coins().checkoutSession(s.id);
    const packId = (known && known.pack_id) || md.pack;
    return coinsMod.packById(packId);
  }

  function handleCheckoutPaid(event) {
    const s = event.data && event.data.object;
    if (!s || s.object !== 'checkout.session') return { status: 200, result: 'ignored: not a session' };
    if (s.mode === 'subscription') return handlePassCheckout(event);
    if (s.mode === 'setup') return handleTrialSetupCheckout(event);
    if (s.mode && s.mode !== 'payment') return { status: 200, result: 'ignored: not a payment' };
    if (isPassPaymentSession(s)) return handleLifetimePassCheckout(event);
    if (s.payment_status !== 'paid') return { status: 200, result: 'waiting: not paid yet' };
    if (!!event.livemode !== liveKey()) return { status: 200, result: 'ignored: live/test mode mismatch' };
    const pack = packFromSession(s);
    if (!pack) return { status: 200, result: 'ignored: not a chinchon coin pack' };
    const known = coins().checkoutSession(s.id);
    const accountId = (known && known.account_id) || s.client_reference_id || (s.metadata && s.metadata.account_id);
    if (!accountId || !accounts.get(accountId)) return { status: 200, result: 'ignored: unknown account' };
    if (String(s.currency || '').toLowerCase() !== 'usd' || Number(s.amount_total) !== pack.cents) {
      log.error(`[coins] amount mismatch on ${s.id}: ${s.amount_total} ${s.currency} for ${pack.id}`);
      coins().noteEvent(event.id, event.type, 'amount mismatch');
      return { status: 200, result: 'ignored: amount mismatch' };
    }
    const r = coins().creditPurchase({
      eventId: event.id, sessionId: s.id, paymentIntent: typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent && s.payment_intent.id) || null,
      accountId, packId: pack.id, amountCents: Number(s.amount_total), currency: 'usd', livemode: !!event.livemode,
    });
    if (!r.ok) return { status: 200, result: `ignored: ${r.error}` };
    return { status: 200, result: r.duplicate ? 'duplicate' : `credited ${r.coins}` };
  }

  function handleChargeRefunded(event) {
    const ch = event.data && event.data.object;
    const pi = ch && (typeof ch.payment_intent === 'string' ? ch.payment_intent : ch.payment_intent && ch.payment_intent.id);
    if (!pi) return { status: 200, result: 'ignored: no payment id' };
    if (coins().seenEvent(event.id)) return { status: 200, result: 'duplicate' };
    const r = coins().applyRefund({ paymentIntent: pi, cumulativeCents: Number(ch.amount_refunded) || 0, ref: ch.id });
    if (!r.ok && r.error === 'no-such-purchase') {
      const passR = coins().revokePassByPayment({ paymentIntent: pi, status: 'refunded', stateAt: (Number(event.created) || 0) * 1000 });
      coins().noteEvent(event.id, event.type, passR.ok ? (passR.duplicate ? 'duplicate' : 'pass: refund revoked') : passR.error);
      return { status: 200, result: passR.ok ? (passR.duplicate ? 'duplicate' : 'pass: refund revoked') : `ignored: ${passR.error}` };
    }
    if (r.ok && r.partialRefund) log.error(`[coins] partial refund in Stripe for purchase ${r.lotId}: account flagged for review (R57: no partial refunds)`);
    coins().noteEvent(event.id, event.type, r.ok ? (r.duplicate ? 'duplicate' : `took ${r.coinsTaken}, short ${r.coinsShort}${r.partialRefund ? ', partial refund flagged' : ''}`) : r.error);
    return { status: 200, result: r.ok ? (r.duplicate ? 'duplicate' : (r.partialRefund ? 'refund applied; partial refund flagged' : 'refund applied')) : `ignored: ${r.error}` };
  }

  function handleDispute(event) {
    const d = event.data && event.data.object;
    const pi = d && (typeof d.payment_intent === 'string' ? d.payment_intent : d.payment_intent && d.payment_intent.id);
    if (!pi) return { status: 200, result: 'ignored: no payment id' };
    if (coins().seenEvent(event.id)) return { status: 200, result: 'duplicate' };
    const r = coins().applyDispute({ paymentIntent: pi, ref: d.id });
    if (!r.ok && r.error === 'no-such-purchase') {
      const passR = coins().revokePassByPayment({ paymentIntent: pi, status: 'disputed', stateAt: (Number(event.created) || 0) * 1000 });
      coins().noteEvent(event.id, event.type, passR.ok ? (passR.duplicate ? 'duplicate' : 'pass: dispute revoked') : passR.error);
      return { status: 200, result: passR.ok ? (passR.duplicate ? 'duplicate' : 'pass: dispute revoked') : `ignored: ${passR.error}` };
    }
    coins().noteEvent(event.id, event.type, r.ok ? `took ${r.coinsTaken || 0}` : r.error);
    return { status: 200, result: r.ok ? (r.duplicate ? 'duplicate' : 'dispute applied') : `ignored: ${r.error}` };
  }

  // ---- R59 All-access pass webhooks -------------------------------------
  const idOf = (v) => (typeof v === 'string' ? v : (v && v.id) || null);
  function subPeriodEndMs(sub) {
    if (!sub) return undefined;
    if (sub.current_period_end) return Number(sub.current_period_end) * 1000;
    const items = sub.items && Array.isArray(sub.items.data) ? sub.items.data : [];
    const ends = items.map((i) => Number(i.current_period_end) || 0).filter(Boolean);
    return ends.length ? Math.max(...ends) * 1000 : undefined;
  }
  function invoiceSubscriptionId(inv) {
    return idOf(inv.subscription) || idOf(inv.parent && inv.parent.subscription_details && inv.parent.subscription_details.subscription);
  }
  function invoicePeriodEndMs(inv) {
    const lines = inv && inv.lines && Array.isArray(inv.lines.data) ? inv.lines.data : [];
    const ends = lines.map((l) => l && l.period && Number(l.period.end) || 0).filter(Boolean);
    return ends.length ? Math.max(...ends) * 1000 : undefined;
  }
  function metaAccount(md) { return md && md.app === 'chinchon' && md.account_id ? String(md.account_id) : null; }
  function isPassPaymentSession(s) {
    if (!s) return false;
    const md = s.metadata || {};
    if (md.app && md.app !== 'chinchon') return false;
    if (s.id && coins().passCheckout(s.id)) return true;
    return md.product === passMod.PASS.id;
  }
  function paymentIntentOf(s) {
    return typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent && s.payment_intent.id) || null;
  }
  function accountForSubscription({ subscriptionId, customerId, metadata, sessionId, clientRef }) {
    const known = coins().passCheckout(sessionId);
    const bySub = coins().passBySubscription(subscriptionId);
    const byCus = coins().passByCustomer(customerId);
    const id = (known && known.account_id) || metaAccount(metadata) || clientRef || (bySub && bySub.accountId) || (byCus && byCus.accountId) || null;
    return id && accounts.get(id) ? id : null;
  }
  async function fetchSubscription(id) {
    if (!id || !key()) return null;
    try { return await stripeMod.retrieveSubscription({ key: key(), subscriptionId: id }); } catch (e) { log.error('[pass] could not read subscription:', e.message); return null; }
  }

  function isTrialSetupSession(s) {
    if (!s) return false;
    const md = s.metadata || {};
    if (md.app && md.app !== 'chinchon') return false;
    if (s.id && coins().trialBySession(s.id)) return true;
    return md.trial === '1' || md.trial === 1;
  }

  async function confirmTrialSetup({ event, accountId, sessionId, setupIntentId, customerId }) {
    if (coins().seenEvent(event.id)) return { status: 200, result: 'duplicate' };
    if (!accountId || !accounts.get(accountId)) return { status: 200, result: 'ignored: unknown account' };
    if (trialMod.isAdminExcluded(accountId) || (accounts.isAdminAccount && accounts.isAdminAccount(accountId))) {
      coins().noteEvent(event.id, event.type, 'trial: admin excluded');
      return { status: 200, result: 'ignored: admin excluded' };
    }
    if (passMod.isPassActive(coins().passFor(accountId))) {
      coins().noteEvent(event.id, event.type, 'trial: already owns pass');
      return { status: 200, result: 'ignored: pass already active' };
    }
    const cur = coins().trialFor(accountId);
    if (trialMod.hasTrialled(cur) && trialMod.trialAccessActive(cur)) {
      coins().noteEvent(event.id, event.type, 'trial: already started');
      return { status: 200, result: 'duplicate' };
    }
    if (trialMod.hasTrialled(cur)) {
      coins().noteEvent(event.id, event.type, 'trial: already used');
      return { status: 200, result: 'ignored: trial already used' };
    }
    let paymentMethod = cur && cur.paymentMethod;
    let siId = setupIntentId || (cur && cur.setupIntent);
    if (siId && key()) {
      try {
        const si = await stripeMod.retrieveSetupIntent({ key: key(), setupIntentId: siId });
        paymentMethod = idOf(si && si.payment_method) || paymentMethod;
        customerId = customerId || idOf(si && si.customer);
        if (si && si.status && si.status !== 'succeeded') {
          return { status: 200, result: 'waiting: setup not confirmed' };
        }
      } catch (e) {
        log.error('[trial] could not read setup intent:', e.message);
      }
    }
    if (customerId && paymentMethod && key()) {
      try { await stripeMod.setCustomerDefaultPaymentMethod({ key: key(), customerId, paymentMethod }); } catch (e) {
        log.error('[trial] could not set default payment method:', e.message);
      }
    }
    const startedAt = Date.now();
    coins().saveTrial({
      accountId, status: 'trialing', startedAt, endsAt: trialMod.trialEndsAt(startedAt),
      customerId: customerId || (cur && cur.customerId) || undefined,
      paymentMethod: paymentMethod || undefined,
      setupIntent: siId || undefined, sessionId: sessionId || (cur && cur.sessionId) || undefined,
      cancelToken: (cur && cur.cancelToken) || crypto.randomBytes(24).toString('hex'),
      needsConfirm: false,
    });
    coins().noteEvent(event.id, event.type, 'trial: started');
    return { status: 200, result: 'trial: started' };
  }

  async function handleTrialSetupCheckout(event) {
    const s = event.data && event.data.object;
    if (!s || s.object !== 'checkout.session') return { status: 200, result: 'ignored: not a session' };
    if (coins().seenEvent(event.id)) return { status: 200, result: 'duplicate' };
    if (!!event.livemode !== liveKey()) return { status: 200, result: 'ignored: live/test mode mismatch' };
    if (!isTrialSetupSession(s) && s.mode !== 'setup') return { status: 200, result: 'ignored: not a trial setup' };
    const known = coins().trialBySession(s.id);
    const accountId = (known && known.accountId) || s.client_reference_id || metaAccount(s.metadata) || (s.metadata && s.metadata.account_id);
    return confirmTrialSetup({
      event, accountId, sessionId: s.id, setupIntentId: idOf(s.setup_intent), customerId: idOf(s.customer),
    });
  }

  async function handleSetupIntentSucceeded(event) {
    const si = event.data && event.data.object;
    if (!si || si.object !== 'setup_intent') return { status: 200, result: 'ignored: not a setup intent' };
    if (coins().seenEvent(event.id)) return { status: 200, result: 'duplicate' };
    if (!!event.livemode !== liveKey()) return { status: 200, result: 'ignored: live/test mode mismatch' };
    const md = si.metadata || {};
    if (md.app && md.app !== 'chinchon') return { status: 200, result: 'ignored: not a chinchon setup' };
    if (md.trial !== '1' && md.trial !== 1) return { status: 200, result: 'ignored: not a trial setup' };
    const known = coins().trialBySetupIntent(si.id) || coins().trialByCustomer(idOf(si.customer));
    const accountId = (known && known.accountId) || metaAccount(md) || md.account_id;
    return confirmTrialSetup({
      event, accountId, sessionId: known && known.sessionId, setupIntentId: si.id, customerId: idOf(si.customer),
    });
  }

  function handleTrialPaymentIntent(event) {
    const pi = event.data && event.data.object;
    if (!pi || pi.object !== 'payment_intent') return { status: 200, result: 'ignored: not a payment intent' };
    if (coins().seenEvent(event.id)) return { status: 200, result: 'duplicate' };
    if (!!event.livemode !== liveKey()) return { status: 200, result: 'ignored: live/test mode mismatch' };
    const md = pi.metadata || {};
    const known = coins().trialByChargeIntent(pi.id);
    if (!known && md.trial !== '1' && md.trial !== 1) return { status: 200, result: 'ignored: not a trial charge' };
    const accountId = (known && known.accountId) || metaAccount(md) || md.account_id;
    if (!accountId || !accounts.get(accountId)) return { status: 200, result: 'ignored: unknown account' };
    const row = coins().trialFor(accountId);
    if (!row) return { status: 200, result: 'ignored: no trial' };
    if (row.status === 'cancelled' || row.status === 'ended') {
      coins().noteEvent(event.id, event.type, 'trial: cancelled, not charged');
      return { status: 200, result: 'ignored: cancelled trial' };
    }
    if (event.type === 'payment_intent.succeeded' && pi.status === 'succeeded' && Number(pi.amount) === passMod.PASS.cents) {
      if (row.status === 'charged' && passMod.isPassActive(coins().passFor(accountId))) {
        coins().noteEvent(event.id, event.type, 'duplicate');
        return { status: 200, result: 'duplicate' };
      }
      coins().savePass({
        accountId, customerId: idOf(pi.customer) || row.customerId || undefined,
        paymentIntent: pi.id, sessionId: row.sessionId || undefined,
        lifetime: true, status: 'active', currentPeriodEnd: 0, cancelAtPeriodEnd: false,
        stateAt: (Number(event.created) || 0) * 1000,
      });
      coins().saveTrial({ accountId, status: 'charged', chargePaymentIntent: pi.id, needsConfirm: false });
      coins().noteEvent(event.id, event.type, 'trial: charged');
      return { status: 200, result: 'trial: charged' };
    }
    if (event.type === 'payment_intent.payment_failed' || pi.status === 'requires_action' || pi.status === 'requires_payment_method') {
      if (row.status === 'charged') {
        coins().noteEvent(event.id, event.type, 'trial: already charged');
        return { status: 200, result: 'ignored: already charged' };
      }
      coins().saveTrial({ accountId, status: 'failed', needsConfirm: true, chargePaymentIntent: pi.id, endsAt: Date.now() });
      coins().noteEvent(event.id, event.type, 'trial: charge failed');
      return { status: 200, result: 'trial: charge failed' };
    }
    return { status: 200, result: 'ignored' };
  }

  function handleLifetimePassCheckout(event) {
    const s = event.data && event.data.object;
    if (!s || s.object !== 'checkout.session') return { status: 200, result: 'ignored: not a session' };
    if (coins().seenEvent(event.id)) return { status: 200, result: 'duplicate' };
    if (s.payment_status && s.payment_status !== 'paid') return { status: 200, result: 'waiting: not paid yet' };
    if (!!event.livemode !== liveKey()) return { status: 200, result: 'ignored: live/test mode mismatch' };
    const known = coins().passCheckout(s.id);
    const accountId = (known && known.account_id) || s.client_reference_id || metaAccount(s.metadata) || (s.metadata && s.metadata.account_id);
    if (!accountId || !accounts.get(accountId)) return { status: 200, result: 'ignored: unknown account' };
    if (String(s.currency || '').toLowerCase() !== 'usd' || Number(s.amount_total) !== passMod.PASS.cents) {
      log.error(`[pass] amount mismatch on ${s.id}: ${s.amount_total} ${s.currency}`);
      coins().noteEvent(event.id, event.type, 'pass: amount mismatch');
      return { status: 200, result: 'ignored: amount mismatch' };
    }
    const r = coins().savePass({
      accountId, customerId: idOf(s.customer) || undefined, paymentIntent: paymentIntentOf(s) || undefined,
      sessionId: s.id, lifetime: true, status: 'active', currentPeriodEnd: 0, cancelAtPeriodEnd: false,
      stateAt: (Number(event.created) || 0) * 1000,
    });
    coins().noteEvent(event.id, event.type, r.stale ? 'pass: stale' : 'pass: lifetime recorded');
    return { status: 200, result: r.stale ? 'pass: stale event ignored' : 'pass: lifetime recorded' };
  }

  async function handlePassCheckout(event) {
    const s = event.data && event.data.object;
    if (!s || s.object !== 'checkout.session') return { status: 200, result: 'ignored: not a session' };
    if (coins().seenEvent(event.id)) return { status: 200, result: 'duplicate' };
    if (s.payment_status && !['paid', 'no_payment_required'].includes(s.payment_status)) return { status: 200, result: 'waiting: not paid yet' };
    const subId = idOf(s.subscription);
    const accountId = accountForSubscription({ subscriptionId: subId, customerId: idOf(s.customer), metadata: s.metadata, sessionId: s.id, clientRef: s.client_reference_id });
    if (!accountId) return { status: 200, result: 'ignored: unknown account' };
    const sub = await fetchSubscription(subId);
    const r = coins().savePass({
      accountId, customerId: idOf(s.customer) || undefined, subscriptionId: subId || undefined,
      status: sub ? sub.status : 'active',
      currentPeriodEnd: subPeriodEndMs(sub),
      cancelAtPeriodEnd: sub ? !!sub.cancel_at_period_end : undefined,
      stateAt: (Number(event.created) || 0) * 1000,
    });
    coins().noteEvent(event.id, event.type, r.stale ? 'pass: stale' : 'pass: checkout');
    return { status: 200, result: r.stale ? 'pass: stale event ignored' : 'pass: subscription recorded' };
  }

  async function handleSubscriptionEvent(event) {
    const sub = event.data && event.data.object;
    if (!sub || sub.object !== 'subscription') return { status: 200, result: 'ignored: not a subscription' };
    if (coins().seenEvent(event.id)) return { status: 200, result: 'duplicate' };
    const md = sub.metadata || {};
    if (md.app && md.app !== 'chinchon') return { status: 200, result: 'ignored: not a chinchon subscription' };
    const accountId = accountForSubscription({ subscriptionId: sub.id, customerId: idOf(sub.customer), metadata: md });
    if (!accountId) return { status: 200, result: 'ignored: unknown subscription' };
    const cur = coins().passFor(accountId);
    if (cur && cur.lifetime) {
      coins().noteEvent(event.id, event.type, 'pass: lifetime kept');
      return { status: 200, result: 'ignored: lifetime pass' };
    }
    const deleted = event.type === 'customer.subscription.deleted';
    const r = coins().savePass({
      accountId, customerId: idOf(sub.customer) || undefined, subscriptionId: sub.id,
      status: deleted ? 'canceled' : sub.status,
      currentPeriodEnd: subPeriodEndMs(sub),
      cancelAtPeriodEnd: deleted ? undefined : !!sub.cancel_at_period_end,
      stateAt: (Number(event.created) || 0) * 1000,
    });
    coins().noteEvent(event.id, event.type, r.stale ? 'pass: stale' : 'pass: ' + (deleted ? 'canceled' : sub.status));
    return { status: 200, result: r.stale ? 'pass: stale event ignored' : 'pass: subscription updated' };
  }

  async function handleInvoicePaid(event) {
    const inv = event.data && event.data.object;
    if (!inv) return { status: 200, result: 'ignored' };
    const subId = invoiceSubscriptionId(inv);
    if (!subId) return { status: 200, result: 'ignored: not a subscription invoice' };
    if (coins().seenEvent(event.id)) return { status: 200, result: 'duplicate' };
    const md = (inv.subscription_details && inv.subscription_details.metadata)
      || (inv.parent && inv.parent.subscription_details && inv.parent.subscription_details.metadata) || {};
    const accountId = accountForSubscription({ subscriptionId: subId, customerId: idOf(inv.customer), metadata: md });
    if (!accountId) return { status: 200, result: 'ignored: unknown subscription' };
    const existing = coins().passFor(accountId);
    if (existing && existing.lifetime) {
      coins().noteEvent(event.id, event.type, 'pass: lifetime kept');
      return { status: 200, result: 'ignored: lifetime pass' };
    }
    const sub = await fetchSubscription(subId);
    const cur = coins().passFor(accountId);
    const end = subPeriodEndMs(sub) || invoicePeriodEndMs(inv);
    const r = coins().savePass({
      accountId, customerId: idOf(inv.customer) || undefined, subscriptionId: subId,
      status: sub ? sub.status : 'active',
      // A renewal moves the end forward; never backwards.
      currentPeriodEnd: end ? Math.max(end, cur && cur.subscriptionId === subId ? cur.currentPeriodEnd : 0) : undefined,
      cancelAtPeriodEnd: sub ? !!sub.cancel_at_period_end : undefined,
      stateAt: (Number(event.created) || 0) * 1000,
    });
    coins().noteEvent(event.id, event.type, r.stale ? 'pass: stale' : 'pass: invoice paid');
    return { status: 200, result: r.stale ? 'pass: stale event ignored' : 'pass: paid period recorded' };
  }

  async function webhook(req, res) {
    const raw = await readRaw(req);
    if (!coins()) return sendJson(res, 404, { error: 'coins are off' });
    const v = stripeMod.verifySignature(raw, req.headers['stripe-signature'], webhookSecret());
    if (!v.ok) return sendJson(res, 400, { error: v.error });
    let event;
    try { event = JSON.parse(raw.toString('utf8')); } catch { return sendJson(res, 400, { error: 'bad json' }); }
    if (!event || typeof event !== 'object' || !event.id || !event.type) return sendJson(res, 400, { error: 'bad event' });
    let out;
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        out = await handleCheckoutPaid(event); break;
      case 'setup_intent.succeeded':
        out = await handleSetupIntentSucceeded(event); break;
      case 'payment_intent.succeeded':
      case 'payment_intent.payment_failed':
        out = handleTrialPaymentIntent(event); break;
      case 'charge.refunded':
        out = handleChargeRefunded(event); break;
      case 'charge.dispute.created':
        out = handleDispute(event); break;
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        out = !!event.livemode !== liveKey() ? { status: 200, result: 'ignored: live/test mode mismatch' } : await handleSubscriptionEvent(event); break;
      case 'invoice.paid':
        out = !!event.livemode !== liveKey() ? { status: 200, result: 'ignored: live/test mode mismatch' } : await handleInvoicePaid(event); break;
      default:
        out = { status: 200, result: 'ignored' };
    }
    return sendJson(res, out.status, { received: true, result: out.result });
  }

  // ---- admin refund ----------------------------------------------------
  const isAdmin = (req) => adminAuth.isAdmin(req);
  // Family access-code admin: Bearer token, or the signed-in owner account id.
  const isDannelOwner = (req) => {
    const a = requestAccount ? requestAccount(req) : null;
    return !!(a && accounts.isAdminAccount && accounts.isAdminAccount(a.id));
  };
  function denyAccessCodeAdmin(req, res) {
    const a = requestAccount ? requestAccount(req) : null;
    if (a) return sendJson(res, 403, { error: 'forbidden', code: 'owner-only' });
    if (!adminToken()) return sendJson(res, 404, { error: 'not found' });
    return sendJson(res, 401, { error: 'unauthorised' });
  }

  async function adminRefund(req, res) {
    const body = await readBody(req);
    const quote = coins().refundQuote(body.lotId);
    if (!quote.ok) return sendJson(res, 400, quote.message ? { error: quote.error, message: quote.message } : { error: quote.error });
    if (!key()) return sendJson(res, 503, { error: 'stripe-not-configured' });
    coins().notePendingRefund(quote.lotId, quote.cents, quote.coins);
    let refund;
    try {
      refund = await stripeMod.createRefund({
        key: key(), paymentIntent: quote.paymentIntent, cents: quote.cents,
        idempotencyKey: `chinchon-refund-lot${quote.lotId}-${quote.coins}-${quote.cents}`,
        metadata: { app: 'chinchon', lot: String(quote.lotId), coins: String(quote.coins) },
      });
    } catch (e) {
      return sendJson(res, 502, { error: 'stripe-refund-failed', message: e.message });
    }
    if (refund && (refund.status === 'failed' || refund.status === 'canceled')) {
      return sendJson(res, 502, { error: 'stripe-refund-' + refund.status });
    }
    const l = coins().lot(quote.lotId);
    // Ledger now (the charge.refunded webhook that follows is then a duplicate).
    const r = coins().applyRefund({ lotId: quote.lotId, cumulativeCents: l.refundedCents + quote.cents, coins: quote.coins, ref: refund && refund.id });
    return sendJson(res, 200, { ok: true, refundId: refund && refund.id, refundStatus: refund && refund.status, cents: quote.cents, coins: quote.coins, paidCents: quote.paidCents, grossCents: quote.grossCents, feeCents: quote.feeCents, feeDeductedCents: quote.feeDeductedCents, ledger: r });
  }

  // ---- router ----------------------------------------------------------
  // Returns a promise/result when it handled the request, or null.
  function handle(req, res, url) {
    const p = url.pathname;
    const method = req.method;
    if (!/^\/api\/(coins|shop|stripe|pass)(\/|$)/.test(p) && !/^\/api\/admin\/(coins|refund|access-codes)(\/revoke)?$/.test(p)) return null;
    if (method === 'POST' && p === '/api/stripe/webhook') return webhook(req, res);
    if (method === 'GET' && p === '/api/coins') return sendJson(res, 200, summary(requestAccount(req)));
    if (!coins()) {
      // Kill switch (CHINCHON_COINS=off) or no node:sqlite: no shop, no buying.
      return readBody(req).then(() => sendJson(res, 404, { error: 'coins are off' }));
    }
    if (method === 'POST' && p === '/api/coins/checkout') {
      return readBody(req).then(async (body) => {
        const a = requestAccount(req);
        if (!a) return sendJson(res, 401, { error: 'not-signed-in' });
        const sus = suspendedReply(a);
        if (sus) return sendJson(res, sus.status, sus.body);
        const pack = coinsMod.packById(body.pack);
        if (!pack) return sendJson(res, 400, { error: 'unknown-pack' });
        if (!key()) return sendJson(res, 503, { error: 'buying-not-set-up' });
        const base = baseUrl(req);
        try {
          const s = await stripeMod.createCheckoutSession({
            key: key(), pack, priceId: priceIdFor(pack), accountId: a.id, email: a.email,
            successUrl: `${base}/coins-success.html?session_id={CHECKOUT_SESSION_ID}&v=${(pack.cents / 100).toFixed(2)}`, cancelUrl: `${base}/coins-cancel.html`,
            managed: stripeMod.managedOn(env),
          });
          if (!s || !s.id || !s.url) return sendJson(res, 502, { error: 'checkout-failed' });
          coins().recordCheckout(s.id, a.id, pack.id);
          return sendJson(res, 200, { ok: true, url: s.url });
        } catch (e) {
          log.error('[coins] checkout failed:', e.message);
          return sendJson(res, 502, { error: 'checkout-failed' });
        }
      });
    }
    if (method === 'POST' && p === '/api/pass/trial') {
      return readBody(req).then(async () => {
        const a = requestAccount(req);
        if (!a) return sendJson(res, 401, { error: 'not-signed-in' });
        const sus = suspendedReply(a);
        if (sus) return sendJson(res, sus.status, sus.body);
        if (!passBuyEnabled()) return sendJson(res, 503, { error: 'buying-not-set-up' });
        const row = coins().trialFor(a.id);
        const elig = trialMod.eligible({
          accountId: a.id, signedIn: true,
          ownsPass: passMod.isPassActive(coins().passFor(a.id)),
          trialRow: row,
          isAdmin: !!(accounts.isAdminAccount && accounts.isAdminAccount(a.id)),
        });
        if (!elig.ok) {
          const st = elig.error === 'admin-excluded' ? 403 : 409;
          return sendJson(res, st, { error: elig.error });
        }
        const base = baseUrl(req);
        try {
          let customerId = (row && row.customerId) || (coins().passFor(a.id) && coins().passFor(a.id).customerId) || null;
          if (!customerId) {
            const cus = await stripeMod.createCustomer({ key: key(), email: a.email, accountId: a.id });
            customerId = cus && cus.id;
          }
          if (!customerId) return sendJson(res, 502, { error: 'checkout-failed' });
          const cs = await stripeMod.createPassTrialCheckoutSession({
            key: key(), accountId: a.id, customerId,
            successUrl: `${base}/coins-success.html?trial=1&session_id={CHECKOUT_SESSION_ID}`,
            cancelUrl: base + '/coins-cancel.html',
          });
          if (!cs || !cs.id || !cs.url) return sendJson(res, 502, { error: 'checkout-failed' });
          coins().saveTrial({
            accountId: a.id, status: 'pending_setup', customerId, sessionId: cs.id,
            setupIntent: typeof cs.setup_intent === 'string' ? cs.setup_intent : (cs.setup_intent && cs.setup_intent.id) || undefined,
            cancelToken: (row && row.cancelToken) || crypto.randomBytes(24).toString('hex'),
          });
          return sendJson(res, 200, { ok: true, url: cs.url });
        } catch (e) {
          log.error('[trial] checkout failed:', e.message);
          return sendJson(res, 502, { error: 'checkout-failed' });
        }
      });
    }
    if ((method === 'POST' || method === 'GET') && p === '/api/pass/trial/cancel') {
      const runCancel = async (token) => {
        const a = requestAccount(req);
        let row = null;
        if (token) row = coins().trialByCancelToken(token);
        else if (a) row = coins().trialFor(a.id);
        if (!row) return sendJson(res, a || token ? 404 : 401, { error: a || token ? 'no-trial' : 'not-signed-in' });
        if (a && row.accountId !== a.id && !token) return sendJson(res, 403, { error: 'forbidden' });
        if (row.status === 'cancelled' || row.status === 'ended') {
          return sendJson(res, 200, { ok: true, already: true, trial: trialSummary(accounts.get(row.accountId)) });
        }
        if (row.status !== 'trialing' || !trialMod.trialAccessActive(row)) {
          return sendJson(res, 409, { error: 'trial-not-active' });
        }
        coins().saveTrial({ accountId: row.accountId, status: 'cancelled', cancelledAt: Date.now() });
        return sendJson(res, 200, { ok: true, trial: trialSummary(accounts.get(row.accountId)) });
      };
      if (method === 'GET') {
        return runCancel(url.searchParams.get('token') || '');
      }
      return readBody(req).then((body) => runCancel(body && body.token));
    }
    if (method === 'POST' && p === '/api/pass/checkout') {
      return readBody(req).then(async () => {
        const a = requestAccount(req);
        if (!a) return sendJson(res, 401, { error: 'not-signed-in' });
        const sus = suspendedReply(a);
        if (sus) return sendJson(res, sus.status, sus.body);
        if (!passBuyEnabled()) return sendJson(res, 503, { error: 'buying-not-set-up' });
        if (passActiveFor(a.id)) return sendJson(res, 409, { error: 'pass-already-active' });
        const row = coins().passFor(a.id);
        const base = baseUrl(req);
        try {
          const cs = await stripeMod.createPassCheckoutSession({
            key: key(), pass: passMod.PASS, priceId: passPriceId(), accountId: a.id, email: a.email,
            customerId: row && row.customerId, successUrl: `${base}/coins-success.html?pass=1&session_id={CHECKOUT_SESSION_ID}&v=${(passMod.PASS.cents / 100).toFixed(2)}`, cancelUrl: base + '/coins-cancel.html',
            managed: stripeMod.managedOn(env),
          });
          if (!cs || !cs.id || !cs.url) return sendJson(res, 502, { error: 'checkout-failed' });
          coins().recordPassCheckout(cs.id, a.id);
          return sendJson(res, 200, { ok: true, url: cs.url });
        } catch (e) {
          log.error('[pass] checkout failed:', e.message);
          return sendJson(res, 502, { error: 'checkout-failed' });
        }
      });
    }
    if (method === 'POST' && p === '/api/pass/portal') {
      return readBody(req).then(async () => {
        const a = requestAccount(req);
        if (!a) return sendJson(res, 401, { error: 'not-signed-in' });
        const row = coins().passFor(a.id);
        if (!row || !row.customerId) return sendJson(res, 400, { error: 'no-pass' });
        if (!key()) return sendJson(res, 503, { error: 'buying-not-set-up' });
        try {
          const ps = await stripeMod.createPortalSession({ key: key(), customerId: row.customerId, returnUrl: baseUrl(req) + '/' });
          if (!ps || !ps.url) return sendJson(res, 502, { error: 'portal-failed' });
          return sendJson(res, 200, { ok: true, url: ps.url });
        } catch (e) {
          log.error('[pass] portal failed:', e.message);
          return sendJson(res, 502, { error: 'portal-failed' });
        }
      });
    }
    if (method === 'POST' && p === '/api/shop/buy') {
      return readBody(req).then((body) => {
        const a = requestAccount(req);
        if (!a) return sendJson(res, 401, { error: 'not-signed-in' });
        const sus = suspendedReply(a);
        if (sus) return sendJson(res, sus.status, sus.body);
        const it = shop.item(body.item);
        if (!it) return sendJson(res, 400, { error: 'unknown-item' });
        let cost;
        let ids;
        if (it.kind === 'pack') {
          const owned = coins().owned(a.id);
          cost = shop.packPrice(it.id, owned);
          ids = it.items.filter((i) => !owned.includes(i));
        } else {
          cost = it.price;
          ids = [it.id];
        }
        if (it.price === 0 || cost === 0) return sendJson(res, 400, { error: it.price === 0 ? 'free-item' : 'already-owned' });
        const r = coins().spend(a.id, cost, ids, `shop:${it.id}`);
        if (!r.ok) return sendJson(res, r.error === 'not-enough-coins' ? 402 : 409, { error: r.error, balance: coins().balance(a.id), need: cost });
        return sendJson(res, 200, { ok: true, ...summary(a) });
      });
    }
    if (method === 'POST' && p === '/api/shop/equip') {
      return readBody(req).then((body) => {
        const a = requestAccount(req);
        if (!a) return sendJson(res, 401, { error: 'not-signed-in' });
        const it = shop.item(body.item);
        // Only cosmetics are equipped; packs and unlocks (R54) are not.
        if (!it || !shop.KINDS.includes(it.kind) || it.kind !== body.kind) return sendJson(res, 400, { error: 'unknown-item' });
        if (!shop.isOpen(it.id, coins().owned(a.id), opensAll(a, it.kind))) return sendJson(res, 403, { error: 'not-owned' });
        coins().equip(a.id, it.kind, it.id);
        return sendJson(res, 200, { ok: true, equipped: equippedFor(a) });
      });
    }
    if (method === 'POST' && p === '/api/shop/redeem') {
      return readBody(req).then((body) => {
        const a = requestAccount(req);
        if (!a) return sendJson(res, 401, { error: 'not-signed-in' });
        const sus = suspendedReply(a);
        if (sus) return sendJson(res, sus.status, sus.body);
        const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '').split(',')[0].trim();
        const r = accounts.redeemAccessCode(a.id, body.code, ip);
        if (!r.ok) {
          const promoFallback = (r.error === 'invalid-code' || r.error === 'already-full-access')
            && typeof lookupCoinPromo === 'function' && typeof redeemCoinPromo === 'function';
          if (promoFallback) {
            const looked = lookupCoinPromo(body.code);
            if (looked && looked.ok) {
              const promo = redeemCoinPromo(a, body.code);
              if (promo && promo.ok) {
                return sendJson(res, 200, { ok: true, ...summary(a), ...promo, kind: 'promo' });
              }
              const pst = promo && promo.error === 'already-redeemed' ? 409
                : promo && promo.error === 'not-signed-in' ? 401
                : promo && promo.error === 'coins-off' ? 404
                : 400;
              return sendJson(res, pst, promo || { error: 'invalid-code' });
            }
          }
          const st = r.error === 'too-many-tries' ? 429 : (r.error === 'code-used' || r.error === 'already-full-access' ? 409 : 400);
          return sendJson(res, st, { error: r.error });
        }
        return sendJson(res, 200, { ok: true, kind: 'access-code', ...summary(a) });
      });
    }
    // Family access codes: Bearer CHINCHON_ADMIN_TOKEN or the signed-in Dannel owner.
    if (p === '/api/admin/access-codes' || p === '/api/admin/access-codes/revoke') {
      if (!isAdmin(req) && !isDannelOwner(req)) {
        return readBody(req).then(() => denyAccessCodeAdmin(req, res));
      }
      if (method === 'GET' && p === '/api/admin/access-codes') {
        return sendJson(res, 200, { codes: accounts.listAccessCodes() });
      }
      if (method === 'POST' && p === '/api/admin/access-codes') {
        return readBody(req).then((body) => {
          const note = (body && body.note) || '';
          const custom = body && body.code != null ? String(body.code).trim() : '';
          if (custom) {
            const created = accounts.createAccessCode(note, custom);
            if (created.error === 'invalid-code') return sendJson(res, 400, { error: 'invalid-code' });
            if (created.error === 'code-exists') return sendJson(res, 409, { error: 'code-exists' });
            if (created.error) return sendJson(res, 400, { error: created.error });
            return sendJson(res, 200, { ok: true, codes: [created] });
          }
          const count = Math.max(1, Math.min(20, Math.floor(Number((body && body.count)) || 1)));
          const created = [];
          for (let i = 0; i < count; i++) created.push(accounts.createAccessCode(note));
          return sendJson(res, 200, { ok: true, codes: created });
        });
      }
      if (method === 'POST' && p === '/api/admin/access-codes/revoke') {
        return readBody(req).then((body) => {
          const r = accounts.revokeAccessCode(body.code);
          if (!r.ok) return sendJson(res, r.error === 'already-used' ? 409 : 404, { error: r.error });
          return sendJson(res, 200, r);
        });
      }
    }
    // Coin admin routes stay Bearer-token only. /api/admin/backup and the suspension routes live elsewhere.
    if (p === '/api/admin/coins' || p === '/api/admin/refund') {
      if (!adminToken()) return readBody(req).then(() => sendJson(res, 404, { error: 'not found' }));
      if (!isAdmin(req)) return readBody(req).then(() => sendJson(res, 401, { error: 'unauthorised' }));
      if (method === 'GET' && p === '/api/admin/coins') {
        const id = url.searchParams.get('account') || '';
        if (!id) return sendJson(res, 200, { flags: coins().flags(), verify: coins().verify() });
        return sendJson(res, 200, { balance: coins().balance(id), lots: coins().lots(id), history: coins().history(id, 200), flags: coins().flags(id), owned: coins().owned(id) });
      }
      if (method === 'POST' && p === '/api/admin/refund') return adminRefund(req, res);
    }
    return readBody(req).then(() => sendJson(res, 404, { error: 'not found' }));
  }

  return { handle, summary, catalogFor, equippedFor, runTrialJob: (at) => trialJob.run(at) };
}

module.exports = { createCoinRoutes, readRaw, tokenMatches };
