'use strict';
// Dec 11, 2026: a corrupt accounts.json is never overwritten. Before this,
// load() quietly started empty and the next save wiped every account.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStore } = require('../src/accounts');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'acct-')); }
function quiet(fn) {
  const err = console.error;
  console.error = () => {};
  try { return fn(); } finally { console.error = err; }
}

test('a corrupt file is copied aside, kept in place, and saving is refused', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'accounts.json');
    fs.writeFileSync(file, '{"accounts": {"a1": {"id": "a1"'); // cut off mid-write
    const s = createStore({ file });
    assert.strictEqual(quiet(() => s.load()), false);
    assert.strictEqual(s.saveRefused(), true);
    const copy = s.corruptCopyPath();
    assert.ok(copy && fs.existsSync(copy), 'a copy is kept aside');
    assert.match(path.basename(copy), /^accounts\.json\.corrupt-/);
    assert.strictEqual(quiet(() => s.save()), false, 'no overwrite');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{"accounts": {"a1": {"id": "a1"', 'the original is untouched');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the wrong shape is treated as corrupt too', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'accounts.json');
    for (const bad of ['null', '[]', '{"accounts": null, "sessions": {}}', '{"sessions": {}}']) {
      fs.writeFileSync(file, bad);
      const s = createStore({ file });
      assert.strictEqual(quiet(() => s.load()), false, bad);
      assert.strictEqual(s.saveRefused(), true, bad);
      assert.strictEqual(fs.readFileSync(file, 'utf8'), bad);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a missing file is a normal fresh start, and a good file round-trips with fsync', () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'sub', 'accounts.json');
    const s = createStore({ file });
    assert.strictEqual(s.load(), false);
    assert.strictEqual(s.saveRefused(), false);
    assert.strictEqual(s.save(), true);
    const again = createStore({ file });
    assert.strictEqual(again.load(), true);
    assert.strictEqual(again.saveRefused(), false);
    assert.deepStrictEqual(fs.readdirSync(path.dirname(file)), ['accounts.json'], 'no temp files left');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
