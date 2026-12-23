'use strict';
// Dec 13, 2026, 9:52 PM PT (Dannel), R59: the yearly "All-access pass" /
// "Pase de acceso total", USD 6.99 a year, auto-renews yearly until cancelled.
// Pure entitlement rules, no I/O.
//
// While the pass is active the account can use every published deck, card back
// and table and the Live Host unlock without buying them. Tournament entries
// are excluded. Cancelling (in Stripe's billing portal) keeps access until the
// paid period ends. When the pass lapses, only items actually bought with
// coins (plus the free ones) remain: the pass never writes to the owned table.

const PASS = Object.freeze({
  id: 'all-access-pass', cents: 699, currency: 'usd', interval: 'year',
  en: 'All-access pass', es: 'Pase de acceso total',
});

// Features the pass never covers.
const EXCLUDED = Object.freeze(['tournament-entry', 'tournament']);
// Catalog kinds the pass covers while active.
const COVERED_KINDS = Object.freeze(['deck', 'back', 'table', 'unlock']);

// row: { status, currentPeriodEnd (ms), cancelAtPeriodEnd } or null.
// Player status: 'none', 'active' (renews), 'ending' (cancelled, runs to the
// end of the paid period), 'ended'.
function passState(row, now = Date.now()) {
  const none = { active: false, status: 'none', endsAt: null, renewsAt: null, cancelAtPeriodEnd: false };
  if (!row) return none;
  const end = Number(row.currentPeriodEnd) || 0;
  const st = String(row.status || '');
  const cancel = !!row.cancelAtPeriodEnd || st === 'canceled';
  let active = false;
  if (end > now) {
    if (st === 'active' || st === 'trialing') active = true;
    // Ended in Stripe, but only because it was set to cancel at the period end.
    else if (st === 'canceled' && row.cancelAtPeriodEnd) active = true;
  }
  if (!active) return { active: false, status: end || st ? 'ended' : 'none', endsAt: end || null, renewsAt: null, cancelAtPeriodEnd: cancel };
  return { active: true, status: cancel ? 'ending' : 'active', endsAt: cancel ? end : null, renewsAt: cancel ? null : end, cancelAtPeriodEnd: cancel };
}

function isPassActive(row, now = Date.now()) { return passState(row, now).active; }

// Does an active pass unlock this feature? feature: a catalog kind
// ('deck', 'back', 'table', 'unlock') or a feature name ('tournament-entry').
function passCovers(feature, active) {
  if (!active) return false;
  if (EXCLUDED.includes(feature)) return false;
  return COVERED_KINDS.includes(feature);
}

// Entitlement hook for tournament entries: the pass never includes them.
// There are no tournaments in the game yet, so nothing is granted here.
function tournamentEntryIncluded() { return false; }

module.exports = { PASS, EXCLUDED, COVERED_KINDS, passState, isPassActive, passCovers, tournamentEntryIncluded };
