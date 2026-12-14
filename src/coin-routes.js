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

function tokenMatches(given, want) {
  if (!want || !given) return false;
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(String(want)).digest();
  return crypto.timingSafeEqual(a, b);
}

function createCoinRoutes(deps) {
  const { getCoins, accounts, requestAccount, readBody, sendJson, env = process.env, log = console } = deps;
  const coins = () => getCoins();
  const key = () => env.STRIPE_SECRET_KEY || '';
  const webhookSecret = () => env.STRIPE_WEBHOOK_SECRET || '';
  const adminToken = () => env.CHINCHON_ADMIN_TOKEN || '';
  const liveKey = () => stripeMod.isLiveKey(key());
  const priceIdFor = (pack) => env[`STRIPE_PRICE_${pack.coins}`] || '';

  function fullAccess(a) { return !!(a && accounts.hasFullAccess(a.id)); }

  // The catalog as this player sees it: price, owned, open (usable now).
  function catalogFor(a) {
    const owned = a && coins() ? coins().owned(a.id) : [];
    const full = fullAccess(a);
    return shop.CATALOG.map((x) => {
      if (x.kind === 'pack') {
        const price = shop.packPrice(x.id, owned);
        return { id: x.id, kind: x.kind, en: x.en, es: x.es, items: x.items, listPrice: x.price, price, owned: price === 0, open: false, dollars: shop.dollars(price) };
      }
      return { id: x.id, kind: x.kind, en: x.en, es: x.es, price: x.price, free: x.price === 0, owned: owned.includes(x.id), open: shop.isOpen(x.id, owned, full), dollars: shop.dollars(x.price) };
    });
  }

  function equippedFor(a) {
    const owned = coins() ? coins().owned(a.id) : [];
    const full = fullAccess(a);
    const saved = coins() ? coins().equipped(a.id) : {};
    const out = {};
    for (const kind of shop.KINDS) {
      const id = saved[kind];
      out[kind] = id && shop.isOpen(id, owned, full) && shop.item(id).kind === kind ? id : shop.DEFAULTS[kind];
    }
    return out;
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
    };
    if (!a || !coins()) return { ...base, balance: 0, owned: [], equipped: { ...shop.DEFAULTS }, history: [] };
    return {
      ...base,
      balance: coins().balance(a.id),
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
    if (s.mode && s.mode !== 'payment') return { status: 200, result: 'ignored: not a payment' };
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
    coins().noteEvent(event.id, event.type, r.ok ? `took ${r.coinsTaken || 0}` : r.error);
    return { status: 200, result: r.ok ? (r.duplicate ? 'duplicate' : 'dispute applied') : `ignored: ${r.error}` };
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
        out = handleCheckoutPaid(event); break;
      case 'charge.refunded':
        out = handleChargeRefunded(event); break;
      case 'charge.dispute.created':
        out = handleDispute(event); break;
      default:
        out = { status: 200, result: 'ignored' };
    }
    return sendJson(res, out.status, { received: true, result: out.result });
  }

  // ---- admin refund ----------------------------------------------------
  function isAdmin(req) {
    const h = String(req.headers.authorization || '');
    return h.startsWith('Bearer ') && tokenMatches(h.slice(7).trim(), adminToken());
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
    if (!/^\/api\/(coins|shop|stripe|admin)(\/|$)/.test(p)) return null;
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
        const pack = coinsMod.packById(body.pack);
        if (!pack) return sendJson(res, 400, { error: 'unknown-pack' });
        if (!key()) return sendJson(res, 503, { error: 'buying-not-set-up' });
        const base = baseUrl(req);
        try {
          const s = await stripeMod.createCheckoutSession({
            key: key(), pack, priceId: priceIdFor(pack), accountId: a.id, email: a.email,
            successUrl: `${base}/coins-success.html?session_id={CHECKOUT_SESSION_ID}`, cancelUrl: `${base}/coins-cancel.html`,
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
    if (method === 'POST' && p === '/api/shop/buy') {
      return readBody(req).then((body) => {
        const a = requestAccount(req);
        if (!a) return sendJson(res, 401, { error: 'not-signed-in' });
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
        if (!shop.isOpen(it.id, coins().owned(a.id), fullAccess(a))) return sendJson(res, 403, { error: 'not-owned' });
        coins().equip(a.id, it.kind, it.id);
        return sendJson(res, 200, { ok: true, equipped: equippedFor(a) });
      });
    }
    if (p.startsWith('/api/admin/')) {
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

  return { handle, summary, catalogFor, equippedFor };
}

module.exports = { createCoinRoutes, readRaw, tokenMatches };
