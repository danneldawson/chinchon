'use strict';
// Dec 11, 2026: coins use node:sqlite, built into Node 24. Railway's Railpack
// picked Node 18 from "engines >=18", so the version is pinned.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

test('Node 24 is pinned for Railway (engines, .nvmrc, .node-version) and the build stays Railpack + node server.js', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.engines.node, '24.x');
  assert.strictEqual(fs.readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim(), '24');
  assert.strictEqual(fs.readFileSync(path.join(ROOT, '.node-version'), 'utf8').trim(), '24');
  const rw = JSON.parse(fs.readFileSync(path.join(ROOT, 'railway.json'), 'utf8'));
  assert.strictEqual(rw.build.builder, 'RAILPACK');
  assert.strictEqual(rw.deploy.startCommand, 'node server.js');
  assert.strictEqual(Object.keys(rw.deploy).length, 1, 'nothing else about the service changes');
});

test('this test run itself is on Node 24 with node:sqlite', () => {
  assert.strictEqual(Number(process.versions.node.split('.')[0]), 24);
  assert.ok(require('node:sqlite').DatabaseSync);
});

test('secrets and local databases are never committed', () => {
  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  for (const line of ['*.db', '*.db-wal', 'backups/', '.env']) assert.ok(gi.split('\n').includes(line), line);
});
