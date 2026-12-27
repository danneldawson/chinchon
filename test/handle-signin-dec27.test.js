'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createServer, _internals } = require('../server');
const accountsMod = require('../src/accounts');
const { accounts } = _internals;

function api(base, method, p, body, cookie) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const headers = { 'Content-Type': 'application/json' };
    if (data) headers['Content-Length'] = Buffer.byteLength(data);
    if (cookie) headers.Cookie = cookie;
    const req = http.request(`${base}${p}`, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const sc = res.headers['set-cookie'];
        resolve({
          status: res.statusCode,
          cookie: Array.isArray(sc) ? sc[0].split(';')[0] : (sc ? sc.split(';')[0] : ''),
          json: JSON.parse(Buffer.concat(chunks).toString() || 'null'),
        });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('accounts: @handle or email works for email-code and PIN sign-in; bare handle without @ is rejected', () => {
  let clock = 1_700_000_000_000;
  const store = accountsMod.createStore({ file: null, now: () => clock });
  const email = 'dannel@example.com';
  const r0 = store.requestCode(email, '127.0.0.1');
  assert.strictEqual(r0.ok, true);
  const v0 = store.verifyCode(email, r0.code, '127.0.0.1');
  assert.strictEqual(v0.ok, true);
  const claimed = store.claimName(v0.token, 'Dannel', true, { dateOfBirth: '1988-01-08' });
  assert.strictEqual(claimed.ok, true);
  assert.strictEqual(store.setPin(claimed.account.id, '4321', '4321').ok, true);

  clock += 60_000;
  // Request & verify code using @dannel
  const r1 = store.requestCode('@dannel', '127.0.0.1');
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.email, email);
  assert.strictEqual(r1.viaHandle, true);
  assert.ok(r1.maskedEmail.includes('*') && r1.maskedEmail !== email);
  const v1 = store.verifyCode('@dannel', r1.code, '127.0.0.1');
  assert.strictEqual(v1.ok, true);
  assert.strictEqual(v1.account.handle, 'dannel');

  // Unknown @handle rejected
  assert.strictEqual(store.requestCode('@nobody_here', '127.0.0.1').error, 'unknown-handle');

  // Bare handle without @ is rejected for both email code and PIN
  assert.strictEqual(store.requestCode('dannel', '127.0.0.1').error, 'bad-email');
  assert.strictEqual(store.signInWithPin('Dannel', '4321', '127.0.0.1').error, 'bad-email');
  // PIN sign-in works with @dannel (case-insensitive) and email
  assert.strictEqual(store.signInWithPin('@dannel', '4321', '127.0.0.1').account.handle, 'dannel');
  assert.strictEqual(store.signInWithPin('@Dannel', '4321', '127.0.0.1').account.handle, 'dannel');
  assert.strictEqual(store.signInWithPin(email, '4321', '127.0.0.1').account.handle, 'dannel');
  assert.strictEqual(store.signInWithPin('@nobody_here', '4321', '127.0.0.1').error, 'invalid-credentials');
});

test('HTTP: /api/auth/request and /api/auth/pin-signin accept @handle without leaking raw email', async () => {
  const email = `dannel-http-${Date.now()}@example.com`;
  const handle = `dannel${String(Date.now()).slice(-4)}`;
  const req0 = accounts.requestCode(email, '127.0.0.1');
  const ver0 = accounts.verifyCode(email, req0.code, '127.0.0.1');
  const claim = accounts.claimName(ver0.token, handle, true, { dateOfBirth: '1988-01-08' });
  assert.strictEqual(claim.ok, true);
  assert.strictEqual(accounts.setPin(claim.account.id, '4321', '4321').ok, true);

  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const badReq = await api(base, 'POST', '/api/auth/request', { email: '@no_such_user_99999' });
    assert.strictEqual(badReq.status, 400);
    assert.strictEqual(badReq.json.error, 'unknown-handle');

    const pin1 = await api(base, 'POST', '/api/auth/pin-signin', { email: `@${handle}`, pin: '4321' });
    assert.strictEqual(pin1.status, 200, JSON.stringify(pin1.json));
    assert.strictEqual(pin1.json.account.handle, handle);

    const pin2 = await api(base, 'POST', '/api/auth/pin-signin', { email: `@${handle.toUpperCase()}`, pin: '4321' });
    assert.strictEqual(pin2.status, 200, JSON.stringify(pin2.json));
    assert.strictEqual(pin2.json.account.handle, handle);

    const barePin = await api(base, 'POST', '/api/auth/pin-signin', { email: handle, pin: '4321' });
    assert.strictEqual(barePin.status, 400);
    assert.strictEqual(barePin.json.error, 'bad-email');

    const bareCode = await api(base, 'POST', '/api/auth/request', { email: handle });
    assert.strictEqual(bareCode.status, 400);
    assert.strictEqual(bareCode.json.error, 'bad-email');

    const pinBad = await api(base, 'POST', '/api/auth/pin-signin', { email: '@no_such_user_99999', pin: '4321' });
    assert.strictEqual(pinBad.status, 400);
    assert.strictEqual(pinBad.json.error, 'invalid-credentials');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('sign-in input accepts @handle or email without browser email-only blocking', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /id="auth-email-input" type="text"/);
  assert.match(html, /placeholder="@handle or you@example\.com"/);
});

test('HTTP: /api/auth/signin-start routes directly to PIN when set, or sends code when no PIN is set', async () => {
  const ts = Date.now();
  const pinEmail = `pin-start-${ts}@example.com`;
  const pinHandle = `pinu${String(ts).slice(-4)}`;
  const r0 = accounts.requestCode(pinEmail, '127.0.0.1');
  const v0 = accounts.verifyCode(pinEmail, r0.code, '127.0.0.1');
  const c0 = accounts.claimName(v0.token, pinHandle, true, { dateOfBirth: '1988-01-08' });
  assert.strictEqual(c0.ok, true);
  assert.strictEqual(accounts.setPin(c0.account.id, '4321', '4321').ok, true);

  const codeEmail = `code-start-${ts}@example.com`;
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // Account with PIN set -> method: 'pin' directly (no email sent)
    const sPin = await api(base, 'POST', '/api/auth/signin-start', { email: `@${pinHandle}` });
    assert.strictEqual(sPin.status, 200, JSON.stringify(sPin.json));
    assert.strictEqual(sPin.json.method, 'pin');
    assert.ok(sPin.json.maskedEmail && sPin.json.maskedEmail.includes('*'));

    // Account without PIN -> sends 6-digit code and returns method: 'code'
    const sCode = await api(base, 'POST', '/api/auth/signin-start', { email: codeEmail });
    assert.strictEqual(sCode.status, 200, JSON.stringify(sCode.json));
    assert.strictEqual(sCode.json.method, 'code');

    // Unknown handle -> 400 unknown-handle
    const sBad = await api(base, 'POST', '/api/auth/signin-start', { email: '@no_such_handle_9999' });
    assert.strictEqual(sBad.status, 400);
    assert.strictEqual(sBad.json.error, 'unknown-handle');
  } finally {
    await new Promise((r) => server.close(r));
  }
});
