'use strict';

// Minimal Stripe client for coins (no npm package). Keys come only from the
// environment and are never logged:
//   STRIPE_SECRET_KEY       sk_test_... (or sk_live_... later, Dannel's call)
//   STRIPE_WEBHOOK_SECRET   whsec_... for /api/stripe/webhook
//   STRIPE_PRICE_200 / STRIPE_PRICE_600  optional Price ids;
//                           without them the pack price in code is sent inline.
//   CHINCHON_STRIPE_MANAGED=on  Stripe Managed Payments: Stripe is the seller of
//                           record (sales tax, receipts, disputes). Dec 14, 2026.

const crypto = require('crypto');

const API = 'https://api.stripe.com/v1';
const TOLERANCE_S = 300;
const API_VERSION = '2024-06-20';
// Managed Payments needs 2025-03-31.basil or later; only its Checkout calls use it.
const MANAGED_API_VERSION = '2025-03-31.basil';
// Eligible Managed Payments tax codes (Stripe's list, Dec 14, 2026).
const TAX_CODE_COINS = 'txcd_10201003'; // Video Games - streamed - non subscription
const TAX_CODE_PASS = 'txcd_10201003';  // One-time Premier Pass uses the same non-subscription code
function managedOn(env = process.env) { return /^(on|1|true|yes)$/i.test(String(env.CHINCHON_STRIPE_MANAGED || '').trim()); }
let fetchImpl = (...a) => globalThis.fetch(...a);
function setFetch(fn) { fetchImpl = fn || ((...a) => globalThis.fetch(...a)); }

function hmac(secret, payload) {
  return crypto.createHmac('sha256', String(secret)).update(payload, 'utf8').digest('hex');
}

// Check a Stripe-Signature header ("t=...,v1=...") against the raw body.
function verifySignature(rawBody, header, secret, nowS = Math.floor(Date.now() / 1000), tolerance = TOLERANCE_S) {
  if (!secret) return { ok: false, error: 'no-webhook-secret' };
  if (!header || typeof header !== 'string') return { ok: false, error: 'no-signature' };
  let t = null;
  const sigs = [];
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === 't') t = Number(v);
    else if (k === 'v1') sigs.push(v);
  }
  if (!Number.isFinite(t) || !sigs.length) return { ok: false, error: 'bad-signature-header' };
  if (Math.abs(nowS - t) > tolerance) return { ok: false, error: 'stale-signature' };
  const body = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
  const want = Buffer.from(hmac(secret, `${t}.${body}`), 'hex');
  const match = sigs.some((s) => {
    const got = /^[0-9a-f]+$/i.test(s) ? Buffer.from(s, 'hex') : Buffer.alloc(0);
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  });
  return match ? { ok: true } : { ok: false, error: 'signature-mismatch' };
}

// Build a header exactly as Stripe does (tests and local self-checks only).
function signPayload(rawBody, secret, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${hmac(secret, `${t}.${rawBody}`)}`;
}

function isLiveKey(key) { return /^(sk|rk)_live_/.test(String(key || '')); }

function form(obj, prefix, out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.join('&');
}

async function call(key, method, p, body, idempotencyKey, version = API_VERSION) {
  if (!key) throw Object.assign(new Error('Stripe is not configured'), { code: 'no-key' });
  const headers = { Authorization: `Bearer ${key}`, 'Stripe-Version': version };
  if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const res = await fetchImpl(API + p, { method, headers, body: body ? form(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch { json = null; }
  if (!res.ok) {
    const err = json && json.error ? json.error : null;
    const msg = err && err.message ? err.message : `Stripe HTTP ${res.status}`;
    throw Object.assign(new Error(msg), {
      code: 'stripe', status: res.status,
      stripeCode: err && (err.code || err.decline_code) || null,
      stripeError: err,
      paymentIntent: err && err.payment_intent || null,
    });
  }
  return json;
}

// One Checkout session for one coin pack. Credit happens only in the webhook.
async function createCheckoutSession({ key, pack, priceId, accountId, email, successUrl, cancelUrl, managed = false }) {
  const lineItem = priceId
    ? { price: priceId, quantity: 1 }
    : { quantity: 1, price_data: { currency: 'usd', unit_amount: pack.cents, product_data: { name: `${pack.coins} Chinchon coins`, tax_code: managed ? TAX_CODE_COINS : undefined } } };
  const metadata = { app: 'chinchon', account_id: accountId, pack: pack.id };
  return call(key, 'POST', '/checkout/sessions', {
    mode: 'payment',
    'line_items[0]': lineItem,
    client_reference_id: accountId,
    customer_email: email || undefined,
    metadata,
    payment_intent_data: { metadata },
    managed_payments: managed ? { enabled: true } : undefined,
    success_url: successUrl,
    cancel_url: cancelUrl,
  }, `checkout-${accountId}-${pack.id}-${crypto.randomBytes(8).toString('hex')}`, managed ? MANAGED_API_VERSION : API_VERSION);
}

// Refund part of a payment. The idempotency key stops a double refund if the
// same request is retried.
async function createRefund({ key, paymentIntent, cents, idempotencyKey, metadata }) {
  return call(key, 'POST', '/refunds', { payment_intent: paymentIntent, amount: cents, metadata }, idempotencyKey);
}

// One-time Checkout session for the Premier Pass. Uses the Price id in
// CHINCHON_STRIPE_PASS_PRICE_ID when set, otherwise sends USD 8.99 inline.
async function createPassCheckoutSession({ key, pass, priceId, accountId, email, customerId, successUrl, cancelUrl, managed = false }) {
  const lineItem = priceId
    ? { price: priceId, quantity: 1 }
    : { quantity: 1, price_data: { currency: pass.currency || 'usd', unit_amount: pass.cents, product_data: { name: pass.checkoutName || 'Chinchón Premier Pass', description: pass.checkoutDescription || 'Lifetime access', tax_code: managed ? TAX_CODE_PASS : undefined } } };
  const metadata = { app: 'chinchon', account_id: accountId, product: pass.id };
  return call(key, 'POST', '/checkout/sessions', {
    mode: 'payment',
    'line_items[0]': lineItem,
    client_reference_id: accountId,
    customer: customerId || undefined,
    customer_email: customerId ? undefined : (email || undefined),
    metadata,
    payment_intent_data: { metadata },
    managed_payments: managed ? { enabled: true } : undefined,
    success_url: successUrl,
    cancel_url: cancelUrl,
  }, 'pass-checkout-' + accountId + '-' + crypto.randomBytes(8).toString('hex'), managed ? MANAGED_API_VERSION : API_VERSION);
}

async function retrieveSubscription({ key, subscriptionId }) {
  return call(key, 'GET', '/subscriptions/' + encodeURIComponent(subscriptionId));
}

async function createCustomer({ key, email, accountId }) {
  return call(key, 'POST', '/customers', {
    email: email || undefined,
    metadata: { app: 'chinchon', account_id: accountId },
  }, 'pass-trial-customer-' + accountId);
}

// Hosted Checkout in setup mode: collect a card, charge $0 today.
async function createPassTrialCheckoutSession({ key, accountId, customerId, successUrl, cancelUrl }) {
  const metadata = { app: 'chinchon', account_id: accountId, product: 'all-access-pass', trial: '1' };
  return call(key, 'POST', '/checkout/sessions', {
    mode: 'setup',
    customer: customerId,
    client_reference_id: accountId,
    metadata,
    setup_intent_data: { metadata },
    success_url: successUrl,
    cancel_url: cancelUrl,
  }, 'pass-trial-' + accountId + '-' + crypto.randomBytes(8).toString('hex'));
}

async function retrieveSetupIntent({ key, setupIntentId }) {
  return call(key, 'GET', '/setup_intents/' + encodeURIComponent(setupIntentId));
}

async function retrieveCheckoutSession({ key, sessionId }) {
  return call(key, 'GET', '/checkout/sessions/' + encodeURIComponent(sessionId));
}

async function setCustomerDefaultPaymentMethod({ key, customerId, paymentMethod }) {
  return call(key, 'POST', '/customers/' + encodeURIComponent(customerId), {
    invoice_settings: { default_payment_method: paymentMethod },
  });
}

async function createOffSessionPaymentIntent({ key, customerId, paymentMethod, amountCents, accountId, idempotencyKey }) {
  return call(key, 'POST', '/payment_intents', {
    amount: amountCents,
    currency: 'usd',
    customer: customerId,
    payment_method: paymentMethod,
    off_session: 'true',
    confirm: 'true',
    metadata: { app: 'chinchon', account_id: accountId, product: 'all-access-pass', trial: '1' },
  }, idempotencyKey);
}

async function retrievePaymentIntent({ key, paymentIntentId }) {
  return call(key, 'GET', '/payment_intents/' + encodeURIComponent(paymentIntentId));
}

// Stripe's customer billing portal: the player cancels there.
async function createPortalSession({ key, customerId, returnUrl }) {
  return call(key, 'POST', '/billing_portal/sessions', { customer: customerId, return_url: returnUrl });
}

module.exports = { managedOn, TAX_CODE_COINS, TAX_CODE_PASS, MANAGED_API_VERSION, createPassCheckoutSession, retrieveSubscription, createPortalSession, verifySignature, signPayload, isLiveKey, createCheckoutSession, createRefund, setFetch, form, TOLERANCE_S, createCustomer, createPassTrialCheckoutSession, retrieveSetupIntent, retrieveCheckoutSession, setCustomerDefaultPaymentMethod, createOffSessionPaymentIntent, retrievePaymentIntent };
