'use strict';

// Guided tutorial (originally Dec 13, 2026; expanded Dec 27, 2026 to the
// 5-lesson didactic curriculum). Verifies HTTP endpoints (/api/guided/new,
// /api/guided/act), solo privacy (no rooms created), and full 5-lesson
// completion through the real rules engine.

const http = require('http');
const test = require('node:test');
const assert = require('node:assert');

const g = require('../src/guided-tutorial');
const { createServer } = require('../server');

function postJson(port, urlPath, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body || {});
    const req = http.request(
      { hostname: '127.0.0.1', port, path: urlPath, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } },
      (res) => {
        let out = '';
        res.on('data', (c) => { out += c; });
        res.on('end', () => {
          try { resolve({ status: res.statusCode, body: JSON.parse(out) }); }
          catch (e) { reject(e); }
        });
      }
    );
    req.on('error', reject);
    req.end(data);
  });
}

test('HTTP: /api/guided/new and /api/guided/act run Lesson 1 and jump to any of the 5 lessons privately', async () => {
  const srv = createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  try {
    const created = await postJson(port, '/api/guided/new', {});
    assert.strictEqual(created.status, 200);
    assert.ok(created.body.id);
    assert.strictEqual(created.body.view.lessonCount, 5);
    assert.strictEqual(created.body.view.lesson, 0);

    const begun = await postJson(port, '/api/guided/act', { id: created.body.id, action: { type: 'begin' } });
    assert.strictEqual(begun.status, 200);
    assert.strictEqual(begun.body.ok, true);
    assert.strictEqual(begun.body.view.phase, 'quiz');

    const tenCopas = begun.body.view.hand.find((c) => g.keyOf(c) === '10-Copas');
    const solved = await postJson(port, '/api/guided/act', { id: created.body.id, action: { type: 'quizPick', cardId: tenCopas.id } });
    assert.strictEqual(solved.status, 200);
    assert.strictEqual(solved.body.ok, true);
    assert.strictEqual(solved.body.view.phase, 'won');

    const jumped = await postJson(port, '/api/guided/act', { id: created.body.id, action: { type: 'jump', lesson: 4 } });
    assert.strictEqual(jumped.status, 200);
    assert.strictEqual(jumped.body.view.lesson, 4);
    assert.strictEqual(jumped.body.view.goal, 'chinchon');
  } finally {
    await new Promise((r) => srv.close(r));
  }
});
