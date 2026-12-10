// Dec 9, 2026: discarding (8 cards to 7) must not replay the deal-in animation,
// which made the hand look reshuffled after every discard.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('hand deal-in animation skips the 8-to-7 discard step', () => {
  const line = src.split('\n').find((l) => l.includes("onceAnimate(handWrap, 'deal-anim')"));
  assert.ok(line, 'deal-anim call for the hand exists');
  const handLen = (prev, now) => {
    const fn = new Function('handLen', '_animState', 'onceAnimate', 'handWrap', line);
    let fired = false;
    fn(now, { handLen: prev }, () => { fired = true; }, {});
    return fired;
  };
  assert.strictEqual(handLen(8, 7), false, 'discard does not re-deal');
  assert.strictEqual(handLen(undefined, 7), true, 'first sight deals in');
  assert.strictEqual(handLen(0, 7), true, 'new round deals in');
  assert.strictEqual(handLen(7, 7), false, 'no change, no animation');
});
