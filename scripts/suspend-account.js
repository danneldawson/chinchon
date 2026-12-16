#!/usr/bin/env node
'use strict';
// Suspend or reinstate a player's account (Dec 13, 2026). Admin only: the
// token is read from the environment (CHINCHON_ADMIN_TOKEN), sent only as the
// Authorization header, and never printed.
//
//   CHINCHON_ADMIN_TOKEN=... node scripts/suspend-account.js --url https://host --list [--all]
//       lists current suspensions (--all also shows ended ones)
//   CHINCHON_ADMIN_TOKEN=... node scripts/suspend-account.js --url https://host --email a@b.com --reason "harassing players"
//       suspends for good
//   ... --email a@b.com --reason "using a bot" --days 7
//       suspends for 7 days (or --until 2026-12-31, or --until 2026-12-31T18:00:00Z; dates are UTC)
//   ... --email a@b.com --lift
//       lifts a suspension
//
// What it does on the server: the player cannot sign in, any live session ends,
// they are taken out of the lobby and their rooms (a game under way carries on
// as if they had dropped), and they cannot buy anything. Coins, owned items and
// the locked name stay. The reason is for you only; the player is never shown it.

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
function arg(name) { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; }
const base = (arg('url') || process.env.CHINCHON_PUBLIC_URL || 'http://localhost:3000').replace(/\/+$/, '');
const token = process.env.CHINCHON_ADMIN_TOKEN;
if (!token) { console.error('Set CHINCHON_ADMIN_TOKEN in the environment first.'); process.exit(2); }
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

async function main() {
  let res;
  const email = arg('email');
  if (flag('list') || !email) {
    res = await fetch(`${base}/api/admin/suspensions${flag('all') ? '?all=1' : ''}`, { headers });
  } else if (flag('lift')) {
    res = await fetch(`${base}/api/admin/unsuspend`, { method: 'POST', headers, body: JSON.stringify({ email }) });
  } else {
    const reason = arg('reason');
    if (!reason) { console.error('A reason is needed: --reason "why" (it is kept for you, never shown to the player).'); process.exit(2); }
    const body = { email, reason };
    if (arg('days')) {
      const d = Number(arg('days'));
      if (!(d > 0)) { console.error('--days must be a positive number.'); process.exit(2); }
      body.until = Date.now() + Math.round(d * 24 * 60 * 60 * 1000);
    } else if (arg('until')) body.until = arg('until');
    res = await fetch(`${base}/api/admin/suspend`, { method: 'POST', headers, body: JSON.stringify(body) });
  }
  const out = await res.json().catch(() => null);
  console.log(res.status, JSON.stringify(out, null, 2));
  process.exit(res.ok ? 0 : 1);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
