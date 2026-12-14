'use strict';

// Dec 14, 2026: back up the live game's data before the coins release.
// Railway volume backups need the Pro plan, so GET /api/admin/backup returns
// the data files as one JSON bundle, only with the admin token. No token
// configured, no header or a wrong token: 404, never the data.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinchon-backup-'));
process.env.CHINCHON_ACCOUNTS_FILE = path.join(dir, 'accounts.json');
fs.writeFileSync(process.env.CHINCHON_ACCOUNTS_FILE, JSON.stringify({ accounts: { a1: { name: 'Lorena' } }, sessions: {} }));
delete process.env.CHINCHON_ADMIN_TOKEN;
const { createServer } = require('../server');

let server;
let base;

function get(p, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(base + p);
    http.get({ hostname: url.hostname, port: url.port, path: url.pathname, headers }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: buf }));
    }).on('error', reject);
  });
}

test.before(async () => {
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); delete process.env.CHINCHON_ADMIN_TOKEN; });

test('no admin token configured: the backup route does not exist', async () => {
  const r = await get('/api/admin/backup', { Authorization: 'Bearer anything' });
  assert.strictEqual(r.status, 404);
  assert.ok(!r.body.includes('Lorena'));
});

test('missing or wrong token: 404 and no data', async () => {
  process.env.CHINCHON_ADMIN_TOKEN = 'right-token-0123456789';
  for (const h of [{}, { Authorization: 'Bearer wrong' }, { Authorization: 'right-token-0123456789' }]) {
    const r = await get('/api/admin/backup', h);
    assert.strictEqual(r.status, 404);
    assert.ok(!r.body.includes('Lorena'));
  }
});

test('right token: the accounts file comes back whole, not cached', async () => {
  process.env.CHINCHON_ADMIN_TOKEN = 'right-token-0123456789';
  const r = await get('/api/admin/backup', { Authorization: 'Bearer right-token-0123456789' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers['cache-control'], 'no-store');
  const j = JSON.parse(r.body);
  assert.ok(!Number.isNaN(Date.parse(j.createdAt)));
  const acc = JSON.parse(j.files['accounts.json']);
  assert.strictEqual(acc.accounts.a1.name, 'Lorena');
});
