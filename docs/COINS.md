# Coins and the coin shop (phase 1)

Branch `coins-phase1`, Dec 11, 2026. **Not merged, not deployed.** Railway
auto-deploys `main`, so nothing here is live until Dannel says so.

## The rules (Dannel, Dec 11, 2026)

- **Coins are bought only.** Finished games give **XP only, never coins** (legal
  safety). There is no earning code or setting anywhere.
- **Packs** (Stripe Checkout, test mode first): **200 coins $1.99** and **600 coins
  $4.99** (Dec 14, 2026: was 500 for $4.99 plus 1,000 for $9.99). 1 coin is about $0.01, and every shop price shows
  that next to it.
- **No cash-out, selling or sending coins** to other players. Bought coins **never
  expire**. **Unused** bought coins are refundable **within 14 days** of the
  purchase. Since **R56** (Dec 13, 2026) the buyer covers the payment
  processing fee, and since **R57** (Dec 13, 2026) a pack is refundable only
  if it is wholly unused, with no partial refunds: the refund is the pack price
  minus Stripe's fee (2.9% + 30 cents per purchase).
- **Shop prices (R58, Dec 13, 2026):** paid decks 200, every card back 100, every
  table cloth 50. No bundles for now (the Birra theme pack is off sale). The Live
  Host unlock stays 500. (Before R58: backs 200, tables 200, decks 500, theme pack 800.)
- **Free for everyone (Dec 28, 2026):** Stained Glass deck (the default), Doce deck
  (internal id `classic`), Dos esquinas back, and the blue table.
- **For coins:** Hispania deck, Americana deck, Horizonte Glow back, green felt
  table. Earlier buyers of Stained Glass keep it; the coin ledger is not rewritten.
  The Birra deck is no longer sold. Past Birra ledger rows stay; a buyer who wants
  coins back needs a manual admin refund (`/api/admin/refund`).
- **Levels are status only.** They unlock nothing.
- **Free items (R53, Dec 13; decks updated Dec 28, 2026):** Stained Glass, Doce
  (`classic`), the Dos esquinas back and the blue table. Negro and Rosa cost 100.
- **Live Host (R54, Dec 13):** "Host live tables up to 7 players" / "Organiza mesas
  en vivo de hasta 7 jugadores", a one-time 500-coin unlock (catalog id
  `bigger-rooms`, kind `unlock`, shop tab Live Host). Free live play is 2 players:
  without it a host's private rooms hold at most 2 and only the 2-seat lobby table
  is open (tables are shown 2, 7, 6 and 5, free table first). With it: rooms of 3 to 7 and every table. Only
  the host needs it. Nothing is gated with coins off.
- No loot boxes, betting, prize pools or tournaments.
- **Premier Pass (Dec 25, 2026):** "Premier Pass" / "Pase Premier",
  **USD 8.99 one-time · Lifetime access**. Stripe Checkout is `mode: 'payment'`.
  While it is active the account can use every published deck, card back and table and the
  Live Host unlock without buying them. Tournament entries are not included. A refund or
  dispute of the pass payment revokes access. Sold with real money since Dec 15, 2026.
  Optional env `CHINCHON_STRIPE_PASS_PRICE_ID` (a one-time Price id);
  without it the $8.99 price is sent inline. Checkout: `POST /api/pass/checkout`. Stored in
  the `passes` and `pass_checkouts` tables of coins.db. Legacy subscription webhooks
  (`invoice.paid`, `customer.subscription.updated`, `customer.subscription.deleted`) stay
  safe for older records and do not overwrite a lifetime pass.
- **Premier Pass 7-day free trial:** signed-in players who do not own the pass and have
  not trialled can start one trial per account (`POST /api/pass/trial`). Guests sign in
  first. The admin account `acc_qwGdennNIah0` is excluded and keeps access as now.
  Stripe Checkout runs in `mode: 'setup'` and charges $0 today. Confirmed setup
  (`checkout.session.completed` / `setup_intent.succeeded`) starts full Premier access
  for 7 days. Day 5 sends a reminder email when `RESEND_API_KEY` and
  `CHINCHON_MAIL_FROM` are set (otherwise the existing mailer / no-op). Day 7 charges
  $8.99 once with idempotency key `trial-charge:<accountId>` unless the trial was
  cancelled. Cancel keeps access until day 7 ends. A failed charge ends trial access
  and asks the player to confirm payment through normal checkout. Uses the existing
  Stripe test keys. No new required env vars.

- **Welcome coins (R60, Dec 13, 2026):** every account created at sign-up gets **200 welcome
  coins**, **once per email, forever**. The grant is keyed to the normalised email (trimmed,
  lowercase) in the `bonus` table, so different casing, retries, or deleting and re-creating
  the account never grant it again. Existing accounts get nothing (no backfill). While coins
  are off nothing is granted or recorded, and turning coins on later does not backfill.
  Welcome coins are ledger type `bonus`: free, not refundable, never counted in refunds.
  Shop spending uses welcome coins first, then admin adjust credits, then the oldest paid
  pack. Tournament entries can never be paid with welcome coins: `spendFor(account, cost,
  'tournament')` uses only adjust credits and paid packs (there are no tournaments yet).
  While an account holds welcome coins, a small note shows by the lobby coin button, on the
  lobby coin line and in the shop Coins tab, with the amount left: "Includes 200 welcome
  coins (not for tournaments)" / "Incluye 200 monedas de bienvenida (no validas para torneos)".
- **Not transferable (R61, Dec 13, 2026):** coins, packs and owned items never move between
  accounts. After 14 days a pack is non-refundable (already the rule).

## How it works

| Piece | File |
|---|---|
| Catalog (every deck, back, table and pack, with prices; shared by server and browser) | `public/deck-levels.js` |
| Coin store (SQLite) | `src/coins.js` |
| Stripe calls and webhook signature check (no npm package) | `src/stripe.js` |
| HTTP routes | `src/coin-routes.js` (wired in `server.js`) |
| Shop panel, balance, labels, back/table/deck choice | `public/app.js`, `public/index.html`, `public/style.css` |
| After-payment pages | `public/coins-success.html`, `public/coins-cancel.html` |
| Daily backups | `src/backups.js` |
| Admin refund helper | `scripts/refund-coins.js` |

**The database** is `coins.db`, beside `rooms.json` on the Railway volume (`/data`),
in WAL mode. Its tables:

- `ledger`: every change to a balance, one row each. The types are **bought, spent,
  refunded, adjust and bonus** (R60 welcome coins), and no others. It is append-only: triggers refuse UPDATE and
  DELETE. `balance_after` can never be negative.
- `balances`: the running total per account (CHECK `coins >= 0`). It is written in the
  same transaction as its ledger row.
- `lots`: one row per paid purchase, recording the coins still unspent from it. A refund
  can only return coins that are still unspent. The Checkout session id and the
  payment id are both UNIQUE.
- `stripe_events`: every Stripe event id already handled, so a retry does nothing.
- `owned`: the items each account has bought. Rows are never deleted.
- `equipped`: the deck, back and table each account uses.
- `bonus`: R60 welcome coins, one row per email granted (normalised email UNIQUE), with the
  welcome coins still left.
- `flags`: accounts whose refunded or disputed coins had already been spent.

**Spending** happens in one transaction: check the balance, take the coins, grant the
item. Since R60, welcome coins go first, then coins from an `adjust`, then coins from the oldest
purchase, so newer purchases stay refundable.

**Coins are credited only by the webhook,** from a verified
`checkout.session.completed` (or `checkout.session.async_payment_succeeded`) event.
Before crediting, the webhook checks four things:
- the payment status is `paid`;
- the pack and the amount match (USD);
- the account exists;
- live/test mode matches the key.

It credits once per event, session and payment. The success page only waits for the
balance to change.

**Refunds and chargebacks:**
- `charge.refunded` takes back the coins for the money returned. It counts in cents,
  using Stripe's running total of the amount refunded, so a repeated event does
  nothing.
- **R57 whole packs only (Dec 13, 2026).** A pack can be refunded only if it is wholly
  unused (none of its coins spent) and within 14 days; otherwise `refundQuote` refuses with
  `pack-not-wholly-unused` (or `outside-14-days`, `already-refunded`, `already-disputed`,
  `already-partly-refunded`) and a plain `message`. There are no partial refunds. Spending
  uses adjust credits first, then the oldest pack first, so a newer pack can be wholly
  unused while an older one is partly spent; each pack is judged on its own coins.
- **R56 refund amount.** For a wholly unused pack the refund is the price minus the fee:
  `cents = amountCents - feeCents`, where `feeCents = round(amountCents * 2.9%) + 30`. The
  percent and the fixed cents are `CHINCHON_STRIPE_FEE_PERCENT` (default 2.9) and
  `CHINCHON_STRIPE_FEE_FIXED_CENTS` (default 30). The quote and the admin refund reply also
  show `paidCents`, `grossCents`, `feeCents` and `feeDeductedCents`.
  `scripts/refund-coins.js` prints that reply as JSON.

  | Purchase | Pack | Stripe fee | Refund |
  |---|---|---|---|
  | $4.99 | 600 coins, all unused | 14 + 30 = 44 | $4.55 |
  | $1.99 | 200 coins, all unused | 6 + 30 = 36 | $1.63 |

  Any coin of the pack used: refused.
- The admin refund takes back the whole pack (`quote.coins`), held as the pending refund,
  so the lower cents do not lower the coin count.
- A refund made directly in the Stripe dashboard has no pending refund. It removes that
  pack's unspent coins (spent coins of the pack are flagged, never taken below zero). A
  dashboard amount equal to the fee-adjusted whole-pack refund or to the full price is the
  expected case. Any other amount is a partial refund: it is handled without failing, the
  pack's unspent coins are removed, the account gets a `partial refund in Stripe` flag and
  the server logs it.
- After a fee-reduced refund of a whole pack, the purchase shows `partly-refunded` (less
  than the full price went back, because the fee is kept), with 0 coins left.
- `charge.dispute.created` takes back every unused coin from that purchase.
- A balance never goes below zero. If the coins were already spent, the account is
  flagged and the bought item is kept.

**The shop is the one place to choose** a deck, card back or table (Dannel, Dec 11).
It is a dialog that opens from the lobby ("Shop" and "Get more coins" by the balance,
"Open shop" for guests), from the solo screen, from the waiting room (host only) and
from the card-back button in the game. Owned and free items show **Use** (or **In use**
for the current one); the rest show the price with a **Buy** button and the real-money
value. **Locked decks show only here (R55, Dec 13)**, where they can be bought; nowhere
else lists decks. Every deck in the Decks tab, owned or locked, has a preview on its
picture (hover, keyboard focus, or tap on touch): 4 sample cards in that deck's own art,
1 de Oros (the joker, which is the wild), 1 de Bastos, 7 de Copas and 12 de Espadas.
A preview tap never buys. There are no deck, back or table pickers anywhere else. The host still chooses
the deck for the table: while hosting a waiting room, **Use** on a deck also picks it
for the room (the server still checks ownership), and the deck locks when the game
starts. It never opens by itself. If coins are switched off, the game's back button
steps through the free backs as before.

**Ownership is checked on the server** for decks (room deck pick, solo deck), backs
and tables (equip). Signed-in choices are saved on the account. Guests keep a
per-device choice, limited to free items.

**Full-access accounts** (Dannel, Lorena) still open every item without buying, as
before.

## Environment variables

Dannel enters any keys himself. Nothing is ever printed or committed.

| Variable | What | Default |
|---|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_...` for test mode. Without it the shop shows but coin packs can't be bought. | unset |
| `STRIPE_WEBHOOK_SECRET` | `whsec_...` for `/api/stripe/webhook`. Without it every webhook is refused. | unset |
| `STRIPE_PRICE_200`, `STRIPE_PRICE_600` | Optional Stripe Price ids. Without them the price in code is sent inline. | unset |
| `CHINCHON_STRIPE_MANAGED` | `on` turns on Stripe Managed Payments (Dec 14, 2026): Stripe is the seller of record and handles sales tax, receipts and disputes. Checkout then sends `managed_payments[enabled]`, API version `2025-03-31.basil`, and tax codes `txcd_10201003` (coin packs) and `txcd_10201004` (pass) on inline prices. Managed Payments must be activated in the Stripe Dashboard first. | unset (off) |
| `CHINCHON_COINS` | `off` is the kill switch: no shop, no buy routes, no webhook. Free items and the game keep working. | on |
| `CHINCHON_COINS_DB` | Path to coins.db. | beside `CHINCHON_STATE_FILE`, else in memory |
| `CHINCHON_ADMIN_TOKEN` | Long random string for `/api/admin/*`. Without it the admin routes are off. | unset |
| `CHINCHON_PUBLIC_URL` | Base for the success and cancel links, e.g. `https://playchinchon.com`. | the request's host |
| `CHINCHON_BACKUP_DIR` | Where daily backups go. | `<state folder>/backups` |

## Suspensions (R63)

`suspensions.json` sits beside `accounts.json` (or `CHINCHON_SUSPENSIONS_FILE`) and is copied in the daily backup. The owner suspends or lifts with `scripts/suspend-account.js` (same `CHINCHON_ADMIN_TOKEN`, read from the environment and never printed) or the `/api/admin/suspend`, `/unsuspend` and `/suspensions` routes. Coins and owned items of a suspended account are kept. See `docs/knowledge/rules/house-rules.md`, R63.

## Backups

Once a day the server writes a backup to `backups/YYYY-MM-DD/`:
- `coins.db`, as a consistent copy made with `VACUUM INTO`;
- `accounts.json`;
- a `DONE` marker.

It keeps the newest 30. The app sleeps when idle, so a backup also runs at boot
whenever the latest is more than a day old. The backups sit on the same 500 MB
volume. That protects against bad writes, but not against losing the volume.

**Restore:** stop the service, then copy `backups/<day>/coins.db` and
`accounts.json` over the files in `/data`. If `coins.db-wal` and `coins.db-shm` files
are there, remove them first. Then start the service again.

**Corrupt accounts file:** if `accounts.json` can't be read, the server copies it to
`accounts.json.corrupt-<time>`, leaves the original in place and refuses to save
accounts until it is fixed or restored. Before this change, a bad read started empty
and the next save wiped every account.

## Test it yourself on your computer (test mode, no real money)

You need Node 24, a Stripe account in **test mode**, and the Stripe CLI.

1. `git checkout coins-phase1 && npm test`. Every test should pass.
2. In the Stripe dashboard, turn on **Test mode** and copy the test secret key
   (`sk_test_...`).
3. In one terminal, run `stripe login`, then
   `stripe listen --forward-to localhost:3000/api/stripe/webhook`. It prints a
   `whsec_...` signing secret. Leave it running.
4. In a second terminal, run
   `STRIPE_SECRET_KEY=sk_test_... STRIPE_WEBHOOK_SECRET=whsec_... CHINCHON_STATE_FILE=/tmp/chinchon/rooms.json PORT=3000 node server.js`.
   The log should say `Coins /tmp/chinchon/coins.db: on; buying packs test mode`.
5. Open http://localhost:3000 and choose **Sign in with email**. With no mail
   provider set, the 6-digit code is printed in the server log. Pick a name.
6. Under your level you'll see **0 coins** and **Shop**. Open the shop and tap
   **600 coins · $4.99**.
7. On Stripe's page, pay with card **4242 4242 4242 4242**, any future date, any CVC
   and any postcode.
8. You land on "Thank you!". Within a few seconds it shows your new balance. The
   `stripe listen` terminal shows `checkout.session.completed` answered with 200.
9. Back in the shop, buy **Horizonte Glow** for 100 coins (R58). The balance drops to 400,
   and Horizonte shows **Use**. Tap **Use** and the card backs change.
10. Buy the **Hispania** deck if you still have the coins (buy another pack first if
    not). It then shows **Use** in the shop's Decks tab (the shop is the only place to pick a deck). Stained Glass and Doce are free.
11. Checks you can try:
    - Tap the same item again: it says Owned.
    - Sign out: guests see the shop with no balance and can't buy.
    - Pay and then press back on Stripe's page: you see the "No payment made" page.
12. Refund test. Choose `CHINCHON_ADMIN_TOKEN=some-long-random-string` and add it to
    the server's environment in step 4 (restart the server). Then run:
    - `CHINCHON_ADMIN_TOKEN=... node scripts/refund-coins.js --url http://localhost:3000 --account <your account id>`.
      It lists your purchases and what each can refund now. Your account id is in
      `/api/auth/me`.
    - `CHINCHON_ADMIN_TOKEN=... node scripts/refund-coins.js --url http://localhost:3000 --lot <lot id>`.
      This refunds the unused coins of that purchase in Stripe test mode and writes a
      `refunded` row. The `charge.refunded` webhook that follows is a duplicate and
      takes nothing.
13. Chargeback test: `stripe trigger charge.dispute.created` makes a new test payment
    with a dispute. It is not one of the game's purchases, so the webhook answers
    "ignored". To dispute a real test purchase, pay with the dispute test card
    **4000 0000 0000 0259** instead of 4242. The coins are credited, then taken back
    when the dispute opens, and the account is flagged.
14. Kill switch: restart with `CHINCHON_COINS=off`. The shop line disappears, the
    buy routes answer 404 and the game plays as normal.

## A Railway staging environment (needs Dannel's OK first)

This is not set up. Production auto-deploys `main`, so testing with Stripe on Railway
needs a separate environment. A staging environment:
- **uses the hobby credit** while it runs (it can sleep like production);
- needs **Dannel's OK** before anyone creates it.

What it needs:
1. A new Railway environment (e.g. `staging`) in project divine-fascination,
   deploying branch `coins-phase1`, with its **own volume** mounted at `/data`, so it
   never touches production data.
2. Variables, **entered by Dannel**:
   - `CHINCHON_STATE_FILE=/data/rooms.json`;
   - `STRIPE_SECRET_KEY=sk_test_...`;
   - `STRIPE_WEBHOOK_SECRET=whsec_...`, from a Stripe **test-mode** webhook endpoint
     pointed at `https://<staging-domain>/api/stripe/webhook` and sending
     `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
     `charge.refunded` and `charge.dispute.created`;
   - `CHINCHON_ADMIN_TOKEN`;
   - `CHINCHON_PUBLIC_URL=https://<staging-domain>`;
   - the mail variables, if sign-in email is wanted there.
3. Then repeat steps 5 to 14 above against the staging URL.

## Before going live (not part of phase 1)

- Dannel approves the merge and the deploy. Node 24 goes live with that deploy.
- Live keys (`sk_live_...` plus a live webhook secret) replace the test ones.
  Live/test mode is checked on every event.
- The refund policy text (14 days, unused coins) is shown on the site. Stripe account
  details (business name, support email) are filled in.
- Off-volume backups if wanted (the daily ones share the volume).


## Solo bots unlock (Dec 14, 2026)

Free solo is 1 bot. The unlock `more-bots` ("Play solo with up to 6 bots" / "Juega solo con hasta 6 bots", 300 coins, about USD 2.99, shop tab Extras, formerly Live Host) lets the player pick 1 to 6 bots. Sold for coins, not a separate Stripe product. Checked on the server; an old client gets 1 bot.
