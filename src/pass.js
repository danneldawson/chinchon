'use strict';
// Dec 25, 2026: Premier Pass / Pase Premier is a one-time USD 8.99 lifetime
// payment. Pure entitlement rules, no I/O.
//
// While the pass is active the account can use every published deck, card back
// and table and the Live Host unlock without buying them. Tournament entries
// are excluded. Lifetime rows stay active with no expiry. Legacy yearly
// subscription rows remain readable so an older record still works until its
// paid period ends. The pass never writes to the owned table.

const PASS = Object.freeze({
  id: 'all-access-pass', cents: 899, currency: 'usd', lifetime: true,
  en: 'Premier Pass', es: 'Pase Premier',
  checkoutName: 'Chinchón Premier Pass',
  checkoutDescription: 'One-time payment · Lifetime access',
});

// Features the pass never covers.
const EXCLUDED = Object.freeze(['tournament-entry', 'tournament']);
// Catalog kinds the pass covers while active.
const COVERED_KINDS = Object.freeze(['deck', 'back', 'table', 'unlock']);

function isLifetimeRow(row) {
  if (!row) return false;
  if (row.lifetime === true || row.lifetime === 1 || row.lifetime === '1') return true;
  if (row.expiresAt === null && (row.status === 'active' || row.status === 'lifetime')) return true;
  return false;
}

// row: { status, currentPeriodEnd (ms), cancelAtPeriodEnd, lifetime } or null.
// Player status: 'none', 'active', 'ending' (legacy cancelled period), 'ended'.
function passState(row, now = Date.now()) {
  const none = { active: false, status: 'none', endsAt: null, renewsAt: null, cancelAtPeriodEnd: false, lifetime: false, expiresAt: null };
  if (!row) return none;
  const st = String(row.status || '');
  if (isLifetimeRow(row)) {
    const revoked = st === 'refunded' || st === 'revoked' || st === 'canceled' || st === 'disputed' || st === 'ended';
    if (!revoked && (st === 'active' || st === 'lifetime' || st === '')) {
      return { active: true, status: 'active', endsAt: null, renewsAt: null, cancelAtPeriodEnd: false, lifetime: true, expiresAt: null };
    }
    return { active: false, status: st ? 'ended' : 'none', endsAt: null, renewsAt: null, cancelAtPeriodEnd: false, lifetime: true, expiresAt: null };
  }
  const end = Number(row.currentPeriodEnd) || 0;
  const cancel = !!row.cancelAtPeriodEnd || st === 'canceled';
  let active = false;
  if (end > now) {
    if (st === 'active' || st === 'trialing') active = true;
    // Ended in Stripe, but only because it was set to cancel at the period end.
    else if (st === 'canceled' && row.cancelAtPeriodEnd) active = true;
  }
  if (!active) return { active: false, status: end || st ? 'ended' : 'none', endsAt: end || null, renewsAt: null, cancelAtPeriodEnd: cancel, lifetime: false, expiresAt: end || null };
  return { active: true, status: cancel ? 'ending' : 'active', endsAt: cancel ? end : null, renewsAt: cancel ? null : end, cancelAtPeriodEnd: cancel, lifetime: false, expiresAt: end };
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

module.exports = { PASS, EXCLUDED, COVERED_KINDS, passState, isPassActive, passCovers, tournamentEntryIncluded, isLifetimeRow };
