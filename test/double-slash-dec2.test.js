'use strict';
// Dec 2, 2026: a request for '//' (the playchinchon.com redirect adds one) used
// to throw inside new URL() and crash the server. It must serve the page and
// the server must stay up.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createServer } = require('../server');

function get(port, path) {
  return new Promise((resolve, reject) => {
    const req = http.request({ method: 'GET', hostname: '127.0.0.1', port, path }, (res) => {
      res.resume(); res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject); req.end();
  });
}

test('double-slash paths do not crash the server', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  try {
    assert.strictEqual(await get(port, '//'), 200);
    assert.strictEqual(await get(port, '///'), 200);
    assert.notStrictEqual(await get(port, '//abc'), 500);
    assert.strictEqual(await get(port, '/'), 200, 'server still up afterwards');
  } finally { await new Promise((r) => server.close(r)); }
});
