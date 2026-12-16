#!/usr/bin/env node
'use strict';
// Refund one purchase (Dec 11, 2026), only if the whole pack is unused and it
// is within 14 days; there are no partial refunds (R57, Dec 13, 2026). The
// refund is the pack price minus the processing fee (R56).
// The server works out the amount, asks Stripe for the refund, and writes the
// ledger entry. The admin token is read from the environment only.
//
//   CHINCHON_ADMIN_TOKEN=... node scripts/refund-coins.js --url https://host --account <accountId>
//       lists that account's purchases (lots) and what each can refund now (refundableNow is the pack size only for a wholly unused pack)
//   CHINCHON_ADMIN_TOKEN=... node scripts/refund-coins.js --url https://host --lot <lotId>
//       refunds that purchase if wholly unused
//   (no --account/--lot: lists flagged accounts and the ledger check)

const args = process.argv.slice(2);
function arg(name) { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; }
const base = (arg('url') || process.env.CHINCHON_PUBLIC_URL || 'http://localhost:3000').replace(/\/+$/, '');
const token = process.env.CHINCHON_ADMIN_TOKEN;
if (!token) { console.error('Set CHINCHON_ADMIN_TOKEN in the environment first.'); process.exit(2); }
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

async function main() {
  const lot = arg('lot');
  let res;
  if (lot) res = await fetch(`${base}/api/admin/refund`, { method: 'POST', headers, body: JSON.stringify({ lotId: Number(lot) }) });
  else res = await fetch(`${base}/api/admin/coins${arg('account') ? `?account=${encodeURIComponent(arg('account'))}` : ''}`, { headers });
  const body = await res.json().catch(() => null);
  console.log(res.status, JSON.stringify(body, null, 2));
  process.exit(res.ok ? 0 : 1);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
