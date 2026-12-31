'use strict';

// Dec 29, 2026 (Dannel): Oro is a 50-coin Oros Gold felt, same unlock pattern
// as Green felt and Rainbow felt.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const shop = require('../public/deck-levels.js');
const { createServer, _internals } = require('../server');
const H = require('./coins-helpers');

const ROOT = path.join(__dirname, '..');
const APP = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'public/style.css'), 'utf8');

test('Oro felt is a 50-coin table named Oro in English and Spanish', () => {
  const it = shop.item('oro-felt');
  assert.ok(it, 'oro-felt catalog entry');
  assert.deepStrictEqual([it.kind, it.price, it.en, it.es], ['table', 50, 'Oro', 'Oro']);
  assert.ok(!shop.openItems('table', [], false).includes('oro-felt'));
  assert.ok(shop.openItems('table', ['oro-felt'], false).includes('oro-felt'));
  assert.strictEqual(shop.resolveTable('oro-felt', ['blue']), 'blue');
  assert.strictEqual(shop.resolveTable('oro-felt', shop.openItems('table', ['oro-felt'], false)), 'oro-felt');
});

test('Oro felt paints the table and stays selectable after purchase', () => H.withServer(createServer, async (base) => {
  const u = await H.signUp(base, _internals.mailer, 'oro-felt@x.co', 'OroFelt');
  const locked = await H.api(base, 'POST', '/api/shop/equip', { kind: 'table', item: 'oro-felt' }, u.cookie);
  assert.strictEqual(locked.status, 403);
  const bought = await H.api(base, 'POST', '/api/shop/buy', { item: 'oro-felt' }, u.cookie);
  assert.strictEqual(bought.status, 200, JSON.stringify(bought.json));
  const equipped = await H.api(base, 'POST', '/api/shop/equip', { kind: 'table', item: 'oro-felt' }, u.cookie);
  assert.strictEqual(equipped.status, 200, JSON.stringify(equipped.json));
  assert.strictEqual(equipped.json.equipped.table, 'oro-felt');
  const view = (await H.api(base, 'GET', '/api/coins', null, u.cookie)).json;
  assert.strictEqual(view.equipped.table, 'oro-felt');
  assert.ok(view.catalog.find((x) => x.id === 'oro-felt').open);
}));

test('Oro felt CSS uses the Oros Gold palette and dark text on the yellow cloth', () => {
  assert.match(APP, /classList\.toggle\('table-oro-felt', id === 'oro-felt'\)/);
  assert.match(CSS, /body\.table-oro-felt #game > #table::before \{/);
  assert.match(CSS, /body\.table-oro-felt #game > #table::before \{[\s\S]*?#F4BE37/);
  assert.match(CSS, /body\.table-oro-felt #game > #table::before \{[\s\S]*?#F7DC8C/);
  assert.match(CSS, /body\.table-oro-felt #game > #table::before \{[\s\S]*?#C9951E/);
  assert.match(CSS, /body\.table-oro-felt #game > #table::before \{[\s\S]*?#D4A12A/);
  assert.match(CSS, /body\.table-oro-felt #table \.pile-label[\s\S]*?color:\s*#111317/);
  assert.match(CSS, /\.shop-felt-oro-felt \{/);
});
