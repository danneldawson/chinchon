'use strict';
// Dec 9, 2026 (Dannel): a signed-in player shows the same name in the lobby, never "Dannel3".
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createServer, rooms, _internals } = require('../server');
const { mailer, lobbyRef } = _internals;

function api(base, method, p, body, cookie) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const url = new URL(base + p);
    const headers = {};
    if (data) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const req = http.request({ method, hostname: url.hostname, port: url.port, path: url.pathname + url.search, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString()); } catch { /* not json */ }
        resolve({ status: res.statusCode, json, setCookie: res.headers['set-cookie'] || [] });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
async function withServer(fn) {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  try { return await fn(`http://127.0.0.1:${server.address().port}`); } finally { await new Promise((r) => server.close(r)); }
}
const lastCode = (email) => [...mailer.outbox].reverse().find((m) => m.to === email).code;
// Sign up through the real endpoints; returns the cookie header.
async function signUp(base, email, name) {
  assert.strictEqual((await api(base, 'POST', '/api/auth/request', { email })).status, 200);
  const v = await api(base, 'POST', '/api/auth/verify', { email, code: lastCode(email) });
  assert.strictEqual(v.status, 200, JSON.stringify(v.json));
  const cookie = v.setCookie[0].split(';')[0];
  if (name) assert.strictEqual((await api(base, 'POST', '/api/auth/name', { name, confirm: true, dateOfBirth: '1990-01-15' }, cookie)).status, 200);
  return cookie;
}


test('a signed-in player keeps their own name in the lobby; older entries of theirs are replaced', () => withServer(async (base) => {
  lobbyRef.members.clear();
  const cookie = await signUp(base, 'name-dec9@x.co', 'Marisol');
  // A guest entry with the same name from before they registered, and someone else.
  lobbyRef.members.set('old-guest', { token: 'old-guest', name: 'Marisol', at: Date.now(), lastSeen: Date.now(), lastActive: Date.now(), lobbyCode: '111' });
  const other = await api(base, 'POST', '/api/lobby/enter', { name: 'Pepe', build: 'x' });
  assert.strictEqual(other.status, 200);
  const a = await api(base, 'POST', '/api/lobby/enter', { name: 'whatever', build: 'x' }, cookie);
  assert.strictEqual(a.json.name, 'Marisol');
  // A second tab (or a later session) of the same account.
  const b = await api(base, 'POST', '/api/lobby/enter', { name: 'Marisol', build: 'x' }, cookie);
  assert.strictEqual(b.json.name, 'Marisol', 'not Marisol2');
  const names = [...lobbyRef.members.values()].map((m) => m.name).sort();
  assert.deepStrictEqual(names, ['Marisol', 'Pepe']);
  assert.ok(lobbyRef.members.has(b.json.token), 'the newest entry is the one kept');
  assert.ok(lobbyRef.members.has(other.json.token), 'other players are untouched');
  // A guest who happens to be numbered keeps the old behaviour.
  const g1 = await api(base, 'POST', '/api/lobby/enter', { name: 'Pepe', build: 'x' });
  assert.strictEqual(g1.json.name, 'Pepe2');
}));

test('a guest typing their name again on the same device replaces that device\'s old entry', () => withServer(async (base) => {
  lobbyRef.members.clear();
  const first = await api(base, 'POST', '/api/lobby/enter', { name: 'Lucho', build: 'x' });
  const elsewhere = await api(base, 'POST', '/api/lobby/enter', { name: 'Lucho', build: 'x' });
  assert.strictEqual(elsewhere.json.name, 'Lucho2', 'another device without an account is still numbered');
  const again = await api(base, 'POST', '/api/lobby/enter', { name: 'Lucho', build: 'x', prev: elsewhere.json.token });
  assert.strictEqual(again.json.name, 'Lucho2', 'the old Lucho entry belongs to another device, so this one stays Lucho2');
  assert.ok(!lobbyRef.members.has(elsewhere.json.token), 'the same device\'s old entry is gone');
  assert.ok(lobbyRef.members.has(first.json.token));
  assert.strictEqual(lobbyRef.members.size, 2);
  const back = await api(base, 'POST', '/api/lobby/enter', { name: 'Lucho', build: 'x', prev: first.json.token });
  assert.strictEqual(lobbyRef.members.size, 2);
  assert.ok(!lobbyRef.members.has(first.json.token));
  assert.ok(back.json.token);
}));

test('the lobby page sends its earlier token when a name is typed again', () => {
  const app = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'app.js'), 'utf8');
  assert.match(app, /postJson\('\/api\/lobby\/enter', \{ name, build: PAGE_BUILD, prev \}\)/);
});
