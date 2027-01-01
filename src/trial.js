'use strict';

// 7-day Premier Pass trial. Pure rules, no I/O.
// Access starts when Stripe setup is confirmed and lasts 7 days.
// Day 5: reminder. Day 7: one $8.99 charge for Lifetime access unless cancelled.
// Admin account acc_qwGdennNIah0 is excluded and keeps access as now.

const ADMIN_ACCOUNT_ID = 'acc_qwGdennNIah0';
const TRIAL_DAYS = 7;
const REMINDER_DAY = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const TRIAL_MS = TRIAL_DAYS * DAY_MS;
const REMINDER_MS = REMINDER_DAY * DAY_MS;

const CONFIRMED = Object.freeze(['trialing', 'cancelled', 'charged', 'failed', 'ended']);
const ACCESS_STATUSES = Object.freeze(['trialing', 'cancelled']);

function isAdminExcluded(accountId) {
  return String(accountId || '') === ADMIN_ACCOUNT_ID;
}

function trialEndsAt(startedAt) {
  return Number(startedAt) + TRIAL_MS;
}

function reminderDueAt(startedAt) {
  return Number(startedAt) + REMINDER_MS;
}

function daysLeft(endsAt, now = Date.now()) {
  const rem = Number(endsAt) - Number(now);
  if (!(rem > 0)) return 0;
  return Math.ceil(rem / DAY_MS);
}

function hasTrialled(row) {
  return !!(row && CONFIRMED.includes(String(row.status || '')));
}

function trialAccessActive(row, now = Date.now()) {
  if (!row) return false;
  if (!ACCESS_STATUSES.includes(String(row.status || ''))) return false;
  return Number(row.endsAt) > Number(now);
}

function reminderDue(row, now = Date.now()) {
  if (!row || row.status !== 'trialing') return false;
  if (row.reminderSentAt) return false;
  if (row.cancelledAt) return false;
  return Number(now) >= reminderDueAt(row.startedAt) && Number(now) < Number(row.endsAt);
}

function chargeDue(row, now = Date.now()) {
  if (!row) return false;
  if (row.status !== 'trialing') return false;
  return Number(now) >= Number(row.endsAt);
}

function cancelExpiryDue(row, now = Date.now()) {
  if (!row || row.status !== 'cancelled') return false;
  return Number(now) >= Number(row.endsAt);
}

function eligible({ accountId, signedIn, ownsPass, trialRow, isAdmin } = {}) {
  if (!signedIn || !accountId) return { ok: false, error: 'not-signed-in' };
  if (isAdmin || isAdminExcluded(accountId)) return { ok: false, error: 'admin-excluded' };
  if (ownsPass) return { ok: false, error: 'pass-already-active' };
  if (hasTrialled(trialRow)) return { ok: false, error: 'trial-already-used' };
  if (trialAccessActive(trialRow)) return { ok: false, error: 'trial-already-used' };
  return { ok: true };
}

function chargeKey(accountId) {
  return 'trial-charge:' + String(accountId);
}

module.exports = {
  ADMIN_ACCOUNT_ID, TRIAL_DAYS, REMINDER_DAY, DAY_MS, TRIAL_MS, REMINDER_MS,
  isAdminExcluded, trialEndsAt, reminderDueAt, daysLeft, hasTrialled,
  trialAccessActive, reminderDue, chargeDue, cancelExpiryDue, eligible, chargeKey,
};
