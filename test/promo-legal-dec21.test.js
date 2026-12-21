'use strict';

// Dec 21, 2026: Terms and Refund Policy state that free and promotional coins
// (signup and promo-code coins) have no cash value, cannot be exchanged for
// money, and cannot be refunded. English and Spanish, with Spanish accents.

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createServer } = require('../server');

const EN = 'Free and promotional coins (including signup and promo-code coins) have no cash value, can never be redeemed or exchanged for money, and cannot be refunded.';
const ES = 'Las monedas gratuitas y promocionales (incluidas las monedas de registro y las de código promocional) no tienen valor en efectivo, nunca pueden canjearse ni cambiarse por dinero y no pueden reembolsarse.';

function get(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.request({ method: 'GET', hostname: '127.0.0.1', port, path: pathname }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('Terms and Refund Policy state free/promo coins have no cash value and cannot be refunded, EN and ES', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    for (const p of ['/terms', '/refunds']) {
      const en = await get(port, p);
      assert.strictEqual(en.status, 200, p);
      assert.ok(en.body.includes(EN), `${p} English wording`);
      const es = await get(port, p + '?lang=es');
      assert.strictEqual(es.status, 200, p + ' es');
      assert.ok(es.body.includes(ES), `${p} Spanish wording`);
      assert.match(es.body, /código promocional/);
      assert.match(es.body, /valor en efectivo/);
      assert.match(es.body, /no pueden reembolsarse/);
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
});
