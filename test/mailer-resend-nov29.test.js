'use strict';
// The Resend path for sign-in codes: configured only when complete, never
// throws, never hangs, and a failure reaches the player as "mail-failed".
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createMailer } = require('../src/mailer');

const ENV = { CHINCHON_MAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_test_key', CHINCHON_MAIL_FROM: 'Chinchon <login@example.com>' };
const quiet = { warn: () => {} };
const mute = (fn) => async () => { const e = console.error; console.error = () => {}; try { await fn(); } finally { console.error = e; } };

test('resend: exact request (URL, bearer key, from, to, subject, text with the code)', async () => {
  let seen = null;
  const m = createMailer(ENV, async (url, o) => { seen = { url, o, body: JSON.parse(o.body) }; return { ok: true, status: 200 }; }, quiet);
  assert.strictEqual(m.name, 'resend');
  assert.deepStrictEqual(await m.send({ to: 'ana@example.com', code: '482913', locale: 'en' }), { ok: true });
  assert.strictEqual(seen.url, 'https://api.resend.com/emails');
  assert.strictEqual(seen.o.method, 'POST');
  assert.strictEqual(seen.o.headers.Authorization, 'Bearer re_test_key');
  assert.strictEqual(seen.o.headers['Content-Type'], 'application/json');
  assert.ok(seen.o.signal, 'a timeout signal is attached');
  assert.deepStrictEqual(seen.body.to, ['ana@example.com']);
  assert.strictEqual(seen.body.from, 'Chinchon <login@example.com>');
  assert.strictEqual(seen.body.subject, 'Your Chinchon code');
  assert.match(seen.body.text, /482913/);
  assert.match(seen.body.text, /10 minutes/);
});

test('resend: pasted values with spaces still work', () => {
  const m = createMailer({ CHINCHON_MAIL_PROVIDER: ' Resend ', RESEND_API_KEY: ' re_x \n', CHINCHON_MAIL_FROM: ' Chinchon <a@b.co> ' }, async () => ({ ok: true }), quiet);
  assert.strictEqual(m.name, 'resend');
});

test('resend: anything missing falls back to the console mailer and says which variable', () => {
  const warns = [];
  const w = { warn: (x) => warns.push(x) };
  assert.strictEqual(createMailer({ ...ENV, RESEND_API_KEY: '' }, async () => ({ ok: true }), w).name, 'console');
  assert.strictEqual(createMailer({ ...ENV, CHINCHON_MAIL_FROM: '' }, async () => ({ ok: true }), w).name, 'console');
  assert.strictEqual(createMailer({ ...ENV, CHINCHON_MAIL_FROM: 'Chinchon' }, async () => ({ ok: true }), w).name, 'console', 'a from with no address');
  assert.match(warns[0], /RESEND_API_KEY/);
  assert.match(warns[1], /CHINCHON_MAIL_FROM/);
  assert.ok(!warns.join(' ').includes('re_test_key'), 'the key is never logged');
  assert.strictEqual(createMailer({}, undefined, w).name, 'console', 'no provider: console');
});

test('resend: an error answer, a network error and a timeout all come back ok:false, never throw', mute(async () => {
  const bad = createMailer(ENV, async () => ({ ok: false, status: 422, text: async () => '{"message":"domain not verified"}' }), quiet);
  assert.deepStrictEqual(await bad.send({ to: 'a@b.co', code: '1', locale: 'en' }), { ok: false, status: 422 });
  const down = createMailer(ENV, async () => { throw new Error('ECONNRESET'); }, quiet);
  assert.deepStrictEqual(await down.send({ to: 'a@b.co', code: '1', locale: 'en' }), { ok: false, error: 'network' });
  const hang = createMailer(ENV, (url, o) => new Promise((_, reject) => o.signal.addEventListener('abort', () => reject(o.signal.reason))), { ...quiet, timeoutMs: 50 });
  const t0 = Date.now();
  assert.deepStrictEqual(await hang.send({ to: 'a@b.co', code: '1', locale: 'en' }), { ok: false, error: 'network' });
  assert.ok(Date.now() - t0 < 2000, 'gave up quickly');
}));

test('server: a failed send answers 502 mail-failed and still never returns the code', mute(async () => {
  const { createServer, _internals } = require('../server');
  const { mailer } = _internals;
  const orig = mailer.send;
  let code = null;
  mailer.send = async (m) => { code = m.code; return { ok: false, status: 500 }; };
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  try {
    const res = await new Promise((resolve, reject) => {
      const body = JSON.stringify({ email: 'fail@example.com' });
      const req = http.request({ method: 'POST', host: '127.0.0.1', port: server.address().port, path: '/api/auth/request', headers: { 'Content-Type': 'application/json' } }, (r) => {
        let d = ''; r.on('data', (c) => { d += c; }); r.on('end', () => resolve({ status: r.statusCode, text: d }));
      });
      req.on('error', reject); req.end(body);
    });
    assert.strictEqual(res.status, 502);
    assert.strictEqual(JSON.parse(res.text).error, 'mail-failed');
    assert.ok(code && !res.text.includes(code));
  } finally {
    mailer.send = orig;
    await new Promise((r) => server.close(r));
  }
}));
