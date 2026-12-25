'use strict';
// Premier Pass entitlement rules, including the Dec 25, 2026 lifetime payment.
const test = require('node:test');
const assert = require('node:assert');
const pass = require('../src/pass');
const shop = require('../public/deck-levels.js');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 14);
const YEAR = 365 * DAY;

test('Premier Pass product: Premier Pass / Pase Premier, USD 8.99 one-time lifetime', () => {
  assert.deepStrictEqual([pass.PASS.en, pass.PASS.es, pass.PASS.cents, pass.PASS.currency, pass.PASS.lifetime], ['Premier Pass', 'Pase Premier', 899, 'usd', true]);
  assert.doesNotMatch(pass.PASS.es, /[áéíóúü]/);
});

test('lifetime pass is permanently active with no expiry', () => {
  const s = pass.passState({ status: 'active', lifetime: true, currentPeriodEnd: 0 }, NOW);
  assert.deepStrictEqual([s.active, s.status, s.lifetime, s.expiresAt, s.renewsAt, s.endsAt], [true, 'active', true, null, null, null]);
});

test('legacy yearly record stays active within its paid period', () => {
  const s = pass.passState({ status: 'active', currentPeriodEnd: NOW + YEAR, cancelAtPeriodEnd: false }, NOW);
  assert.deepStrictEqual([s.active, s.status, s.renewsAt, s.endsAt], [true, 'active', NOW + YEAR, null]);
});

test('R59 cancelled but still in the paid period: access continues until the period ends', () => {
  const a = pass.passState({ status: 'active', currentPeriodEnd: NOW + 10 * DAY, cancelAtPeriodEnd: true }, NOW);
  assert.deepStrictEqual([a.active, a.status, a.endsAt, a.renewsAt], [true, 'ending', NOW + 10 * DAY, null]);
  const b = pass.passState({ status: 'canceled', currentPeriodEnd: NOW + 10 * DAY, cancelAtPeriodEnd: true }, NOW);
  assert.strictEqual(b.active, true);
});

test('R59 lapsed: period over, ended, unpaid or never bought: no access', () => {
  assert.strictEqual(pass.isPassActive({ status: 'active', currentPeriodEnd: NOW - 1 }, NOW), false);
  assert.strictEqual(pass.isPassActive({ status: 'canceled', currentPeriodEnd: NOW + DAY, cancelAtPeriodEnd: false }, NOW), false, 'ended straight away');
  for (const status of ['past_due', 'unpaid', 'incomplete', 'incomplete_expired', 'paused']) {
    assert.strictEqual(pass.isPassActive({ status, currentPeriodEnd: NOW + DAY }, NOW), false, status);
  }
  assert.deepStrictEqual(pass.passState(null, NOW).status, 'none');
  assert.strictEqual(pass.passState({ status: 'active', currentPeriodEnd: NOW - 1 }, NOW).status, 'ended');
});

test('R59 covers every published deck, card back, table and the Live Host unlock; never tournament entries', () => {
  for (const kind of ['deck', 'back', 'table', 'unlock']) assert.strictEqual(pass.passCovers(kind, true), true, kind);
  assert.strictEqual(pass.passCovers('tournament-entry', true), false);
  assert.strictEqual(pass.passCovers('tournament', true), false);
  assert.strictEqual(pass.passCovers('deck', false), false);
  assert.strictEqual(pass.tournamentEntryIncluded(), false);
  assert.ok(shop.CATALOG.some((x) => x.kind === 'unlock'), 'Live Host is the unlock kind');
});
