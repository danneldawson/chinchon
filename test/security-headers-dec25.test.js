'use strict';

// Dec 25, 2026: every HTTP response carries standard browser security headers.
// HSTS is HTTPS-only so local http://127.0.0.1 tests never pin the browser.
// Microphone stays allowed so game sounds and optional voice/call links work.

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer } = require('../server');

const BASE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), geolocation=(), payment=(self)',
};

function request(port, { method = 'GET', path, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ method, hostname: '127.0.0.1', port, path, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

function assertBaseHeaders(headers, label) {
  for (const [name, value] of Object.entries(BASE_HEADERS)) {
    assert.equal(headers[name], value, `${label} ${name}`);
  }
  assert.equal(headers['permissions-policy'].includes('microphone'), false, `${label} must not block microphone`);
}

let server;
let port;

test.before(async () => {
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
});
test.after(() => { if (server) server.close(); });

test('HTML pages, JSON APIs, and static assets send the standard security headers', async () => {
  const paths = [
    ['/', 200],
    ['/terms', 200],
    ['/api/activity', 200],
    ['/api/coins', 200],
    ['/ambience.m4a', 200],
    ['/sounds/guided/guided_hint.mp3', 200],
    ['/card-back.webp', 200],
    ['/favicon-32.png', 200],
  ];
  for (const [pathname, status] of paths) {
    const res = await request(port, { path: pathname });
    assert.equal(res.status, status, pathname);
    assertBaseHeaders(res.headers, pathname);
    assert.equal(res.headers['strict-transport-security'], undefined, `${pathname} omits HSTS on plain HTTP`);
  }
});

test('Range 206 Partial Content still serves audio and keeps the security headers', async () => {
  const full = await request(port, { path: '/ambience.m4a' });
  assert.equal(full.status, 200);
  assert.ok(full.body.length > 1000);

  const probe = await request(port, { path: '/ambience.m4a', headers: { Range: 'bytes=0-1' } });
  assert.equal(probe.status, 206);
  assert.equal(probe.headers['content-type'], 'audio/mp4');
  assert.equal(probe.headers['accept-ranges'], 'bytes');
  assert.equal(probe.headers['content-range'], `bytes 0-1/${full.body.length}`);
  assert.equal(probe.body.length, 2);
  assert.deepEqual(probe.body, full.body.subarray(0, 2));
  assertBaseHeaders(probe.headers, '206 /ambience.m4a');
  assert.equal(probe.headers['strict-transport-security'], undefined);
});

test('Strict-Transport-Security is sent when X-Forwarded-Proto is https, and omitted on plain HTTP', async () => {
  const httpRes = await request(port, { path: '/' });
  assert.equal(httpRes.status, 200);
  assert.equal(httpRes.headers['strict-transport-security'], undefined);

  const httpsRes = await request(port, { path: '/', headers: { 'X-Forwarded-Proto': 'https' } });
  assert.equal(httpsRes.status, 200);
  assertBaseHeaders(httpsRes.headers, 'HTTPS /');
  assert.equal(httpsRes.headers['strict-transport-security'], 'max-age=31536000; includeSubDomains');

  const apiHttps = await request(port, { path: '/api/activity', headers: { 'X-Forwarded-Proto': 'https' } });
  assert.equal(apiHttps.status, 200);
  assert.equal(apiHttps.headers['strict-transport-security'], 'max-age=31536000; includeSubDomains');
});
