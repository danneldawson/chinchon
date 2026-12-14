'use strict';
// R56 (Dec 13, 2026, Dannel): the buyer covers the payment processing fee on
// refunds. Stripe's standard US card pricing: 2.9% + 30 cents per purchase.
// Both can be changed with env vars if Stripe's pricing changes:
//   CHINCHON_STRIPE_FEE_PERCENT (default 2.9), CHINCHON_STRIPE_FEE_FIXED_CENTS (default 30).

function num(v, d) {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : d;
}
function feeSettings(env = process.env) {
  return {
    percent: num(env.CHINCHON_STRIPE_FEE_PERCENT, 2.9),
    fixedCents: num(env.CHINCHON_STRIPE_FEE_FIXED_CENTS, 30),
  };
}
// Stripe's fee on one purchase, in cents.
function stripeFeeCents(amountCents, s = feeSettings()) {
  return Math.round((amountCents * s.percent) / 100) + s.fixedCents;
}
// What the purchase is worth to refund after the fee (never below zero).
function netCents(amountCents, s = feeSettings()) {
  return Math.max(0, amountCents - stripeFeeCents(amountCents, s));
}
// Refund for `remaining` unused coins of `coins`: the unused share of the net amount.
function refundCents(amountCents, remaining, coins, s = feeSettings()) {
  if (!(coins > 0)) return 0;
  return Math.floor((netCents(amountCents, s) * remaining) / coins);
}
// The other way round, for a refund made directly in Stripe: how many coins a
// cumulative refund of `cents` corresponds to at the fee-adjusted rate. A refund
// of the whole price (or more) means the whole pack.
function coinsForRefundedCents(amountCents, cents, coins, s = feeSettings()) {
  if (cents >= amountCents) return coins;
  const net = netCents(amountCents, s);
  if (net <= 0) return coins;
  // The fewest coins whose own quote reaches the money returned, so a quote
  // made by refundCents maps back to exactly those coins despite floors. Where
  // several coin counts share one quote (small packs), the smallest is taken.
  let lo = 0;
  let hi = coins;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (refundCents(amountCents, mid, coins, s) >= cents) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
module.exports = { feeSettings, stripeFeeCents, netCents, refundCents, coinsForRefundedCents };
