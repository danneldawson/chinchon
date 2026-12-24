'use strict';
// Shared helpers for the coin tests (Dec 11, 2026). Not a test file itself.
const http = require('http');
const assert = require('node:assert');
const stripe = require('../src/stripe');

function request(base, method, p, { body, raw, cookie, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = raw !== undefined ? raw : body ? JSON.stringify(body) : null;
    const url = new URL(base + p);
    const h = { ...headers };
    if (data && !h['Content-Type']) h['Content-Type'] = 'application/json';
    if (cookie) h.Cookie = cookie;
    const req = http.request({ method, hostname: url.hostname, port: url.port, path: url.pathname + url.search, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString();
        let json = null;
        try { json = JSON.parse(text); } catch { /* not json */ }
        resolve({ status: res.statusCode, json, text, setCookie: res.headers['set-cookie'] || [] });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const api = (base, method, p, body, cookie, headers) => request(base, method, p, { body, cookie, headers });

async function withServer(createServer, fn) {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  try { return await fn(`http://127.0.0.1:${server.address().port}`); } finally { await new Promise((r) => server.close(r)); }
}

async function signUp(base, mailer, email, name) {
  assert.strictEqual((await api(base, 'POST', '/api/auth/request', { email })).status, 200);
  const code = [...mailer.outbox].reverse().find((m) => m.to === email).code;
  const v = await api(base, 'POST', '/api/auth/verify', { email, code });
  assert.strictEqual(v.status, 200, JSON.stringify(v.json));
  const cookie = v.setCookie[0].split(';')[0];
  if (name) assert.strictEqual((await api(base, 'POST', '/api/auth/name', { name, confirm: true, dateOfBirth: '1990-01-15' }, cookie)).status, 200);
  const me = await api(base, 'GET', '/api/auth/me', null, cookie);
  return { cookie, id: me.json.account.id };
}

// Post a Stripe-style event signed with the test secret.
function sendEvent(base, event, secret, { t, badSig } = {}) {
  const raw = JSON.stringify(event);
  const sig = badSig ? 't=1,v1=00' : stripe.signPayload(raw, secret, t);
  return request(base, 'POST', '/api/stripe/webhook', { raw, headers: { 'Stripe-Signature': sig, 'Content-Type': 'application/json' } });
}

let n = 0;
function paidSession(accountId, { pack = 'coins-600', cents = 499, session, pi, eventId, livemode = false, paid = true, currency = 'usd', type = 'checkout.session.completed' } = {}) {
  n += 1;
  return {
    id: eventId || `evt_test_${n}`,
    object: 'event',
    type,
    livemode,
    data: { object: {
      id: session || `cs_test_${n}`, object: 'checkout.session', mode: 'payment', payment_status: paid ? 'paid' : 'unpaid',
      amount_total: cents, currency, client_reference_id: accountId, payment_intent: pi || `pi_test_${n}`,
      metadata: { app: 'chinchon', account_id: accountId, pack },
    } },
  };
}
function chargeRefunded(pi, amountRefunded, eventId) {
  n += 1;
  return { id: eventId || `evt_test_${n}`, object: 'event', type: 'charge.refunded', livemode: false,
    data: { object: { id: `ch_test_${n}`, object: 'charge', payment_intent: pi, amount_refunded: amountRefunded } } };
}
function disputeCreated(pi, eventId) {
  n += 1;
  return { id: eventId || `evt_test_${n}`, object: 'event', type: 'charge.dispute.created', livemode: false,
    data: { object: { id: `dp_test_${n}`, object: 'dispute', payment_intent: pi } } };
}

module.exports = { request, api, withServer, signUp, sendEvent, paidSession, chargeRefunded, disputeCreated };
