# Lobby, rooms and session behaviour

This file covers how players get into a game and what happens around it: the landing
screen, lobby, room types, room codes and seats, starting, leaving, kicking, chat,
reconnecting, rematch/Hold, and clean-up sweeps. Card rules are in `house-rules.md`.

Status markers:
- **[live]**: shipped and verified on Railway, as far as the Hermes history shows.
- **[decided]**: agreed with Dannel but not built yet, or only partly built.
- **[open]**: unclear or contradictory; check with Dannel.

Where Dannel changed his mind, the newest decision is the one listed, with the history
noted alongside.

---

## 1. Hard rules (Dannel enforces these)

1. **Bots are SOLO-only.** A multi-human room (2–7 humans) **never** gets bots, and a
   dropped human's seat is **never** filled by a bot. The seat is held and the player
   rejoins it.
   - Exceptions Dannel asked for on Sep 11 ("only one human → 2 random bots" and
     "private host taps Start alone → 2 random bots") were later reversed by Hermes'
     Sep 14 audit. **Settled by R48 (Dec 4, 2026): Create room is humans only, with
     no lone-host bot fill; Play solo is the only bot path.** See
     [section 3b](#3b-rulings-r48-r49-dec-4-2026).
2. **"CHINCHON" / "CHINCHON" is a reserved name**, because the system posts its
   automatic chat messages under that name. `/api/lobby/enter` rejects it with a 400.
3. In code and UI strings, **spell CHINCHON without the accent** (encoding safety). The
   word appears on the landing screen only, not repeated in the lobby.
4. **The app always boots to the landing screen** (name + language). It never resumes
   straight into a game on boot. If the in-memory state has been wiped (Railway
   restart), the client heals itself and goes back to the landing screen.

## 2. Landing and lobby [live]

- **Landing:** you enter a name first. The "Your name" label lives *inside* the input,
  not repeated outside it.
  - Name length is **min 4, max 14** characters (Sep 8).
  - The Sep 14 spec wanted to allow 2-letter names ("Ana"); that was not built.
- **Language:** the English/Spanish selector is **on the landing screen only**.
  `applyLang()` must translate **every** string, including the lobby. An early bug left
  the lobby in English.
  - Translation uses `data-i18n` attributes that are auto-scanned.
  - Put `data-i18n` on the inner span so a button's icon isn't wiped.
  - The Spanish deadwood label is "sobrante".
- **Lobby layout:** four stacked boxes under a **LOBBY** title (the table is new, R49).
  1. Players here: a count and the names currently in the lobby, with the Multiplayer
     room / Join room / Play solo buttons.
  2. **Quick Play** / **Partida rápida** (Dec 20, 2026): one tap fills an open seat at a
     hosted waiting table. Guests and yearly All-access members see the same button.
     **Multiplayer** / **Multijugador** stays beside it so a host can still open a table.
     Waiting Room Code, Play solo, Rules, Shop, the paused-solo banner and General chat stay.
     **Shuffled Play** / **Partida aleatoria** is an All-access Pass perk beside those buttons.
     It rolls mode, deck, back, 2–7 seats, bot difficulty, outing point 45–126, and win XP
     from `[500, 750, 1000, 1250, 1500]`. The felt is never rolled: every Shuffled Play
     table is Red Hot red. Abandoning an in-progress match costs 250 XP.
     The lobby card stays compact; the Red Hot table explanation is a hover/info popover
     in English and Spanish, opened without joining. Free accounts can read that teaser,
     but creating or joining a Shuffled Play table is Yearly Pass only.
  3. General chat.
  - **Nov 29, 2026 (Dannel): the Active matches box was removed entirely.** The
    lobby state no longer carries a `matches` feed; `/api/activity` (deploy safety)
    stays. Public rooms are now joined by code or room link only.
- *(Removed Nov 29, 2026.)* **Active matches** showed every started match, whatever its mix of humans, bots,
  private or public.
  - Each entry shows the code, mode, live scoreboard, a Playtime timer, and any pending
    rematch countdown.
  - **Private rooms show only the first 2 characters of the code and no Join button**
    (Sep 7).
- **Lobby chat:** capped at 25 messages, 160 characters each. It is separate from the
  per-room chat.
- **Leaving the lobby** needs a red confirm.
- **Presence:** members are deduplicated by `lobbyToken`. The lobby is polled every 2s.
  The table rides on that same poll (no extra polling).

## 3. Room types

| Type | Behaviour |
|---|---|
| **Solo** (vs bots, **Play solo**) | Picks random family bots from the roster and **starts immediately** (Sep 7). **Dec 19, 2026:** the solo player can **Pause** a live game for **24 hours**. While paused, bot turns, stand-in/away clocks and idle cleanup freeze. Resume from the table overlay, crash-rejoin, or the lobby banner. After 24 hours from the pause timestamp the room is cleaned up. Multiplayer rooms cannot pause this way. Tests: `test/solo-pause-dec19.test.js`. | **Dec 19, 2026 (R64):** Solo and Create room offer a Game mode picker, Classic (default), Minus 10, or Chinchon. Public lobby tables stay Classic. Classic is free. Minus 10 and Chinchon need the 300-coin Extras pack `game-modes` (EN `Extra Game Modes`, ES `Modos de Juego`); the host's pack unlocks the room for joiners. Coins off: every mode is open. **Dec 14, 2026 (Dannel; sandbox only, not on main):** free solo is **1 bot**; the one-time unlock **Play solo with up to 6 bots** (`more-bots`, 300 coins, shop tab Extras) adds a picker of 1 to 6 bots (R9: 7 players at most). With coins off, the picker is open. The server clamps the request (`src/host-limits.js` `soloBotsFor`). Tests: `test/solo-bots-dec14.test.js`. The **only** way to play against bots (R48). |
| **Create room** (multi, humans only until the countdown ends) | **One** button, **Create room** / **Crear sala** (R48, Dec 4, 2026). Opens the waiting room: code, seat cards, Ready, the R40 60s countdown, and a host **Start** that appears once two humans are seated. Joined by code or room link only. Visibility is always `private` (the code is never published by `/api/activity`). If a second human joins before the countdown ends, the table stays humans-only. **R65 (Dec 28, 2026):** if the countdown ends with only the host seated, the server adds one Wanape.Bot and starts the match in the room's mode and deck; the host is not returned to the lobby. Before Dec 4 this was two buttons, Create public room and Create private room. |
| **Guided tutorial** (Dec 13, 2026, Dannel; branch guided-tutorial, not deployed) | The **Start tutorial** / **Empezar tutorial** button, on the landing page (under Join lobby) and at the top of the Rules overlay, opens three short scripted lessons instead of a whole game: (1) win with a Chinchon, (2) close for −10, (3) two melds of 3 plus one leftover worth 5 or less (R19). Fixed decks, one scripted opponent (Grisel.Bot draws the stock top and throws it), every meld and close judged by the real engine. It is **not a room**: solo, private, never in the lobby, not saved, no XP or coins. Skip tutorial at any time; the end screen returns to the lobby. Code: `src/guided-tutorial.js`, `/api/guided/new` and `/api/guided/act` in `server.js`, `public/guided-tutorial*.{js,css}`. Tests: `test/guided-tutorial-dec13.test.js`. No new house rule. |
| **Tutorial / Learning session** (old practice match) | **Dropped Dec 13, 2026 (Dannel)** and replaced by the guided tutorial. The tutorial room, its rule-by-rule pauses, the /api/tutorial/ack route (now 404) and the R48 lone-host bot-start exception are removed; learning/tutorial flags on /api/room/new are ignored. |

- **Every create goes straight to the room view.** The buttons disable immediately and
  show "Creating room…", with a lock against double-taps (Sep 9–11).
- The table appears with the code plus either the countdown or the Start button.
  Players who join are put at the table straight away, and **cards are dealt only when
  the game actually starts** (Sep 11 request, built through the
  `serialize` pre-start branch and the `started` flag).
- **Pre-start countdown [decided, Oct 2, 2026; server change pending]:** **60s**
  (house rule R40).
  - Decided Aug 18: **60s** for both public and private rooms; Dannel confirmed 60s on
    Oct 2, 2026.
  - The server runs 60s for both (`6ef221e`; checked Oct 8, 2026). The rematch window
    is a separate 15s (R66, Dec 29, 2026).

## 3b. Rulings R48-R49 (Dec 4, 2026)

**R48. One Create room button; humans only (Dannel, Dec 4, 2026).** The Create public room
and Create private room buttons are replaced by a single **Create room** / **Crear sala**.
Dannel: Play solo is the only bot path; someone who picks Create room does not want to
play solo. A Create room game is humans only, there is **no lone-host bot fill**, and the room
uses private visibility. **Amended Dec 28, 2026 by R65:** countdown expiry with only the
host seated now adds one Wanape.Bot and starts; host Start still needs two humans.
- Join by code or room link (as before; public rooms had been code-only since Nov 29).
- R40 stays: 60s countdown. Ready and host Start work as before; Start needs **2+ humans**
  (server answers 400 for a lone host).
- **Lost:** the public/private choice, and a private host pressing Start alone to get two
  bots (that was the Sep 11 exception; closes open question 1 in section 9).
- **Kept:** the tutorial (learning) room still lets its lone host start with bots.
- A room saved before R48 may still say `public`; `/api/activity` keeps showing its code.
- *Status:* **Deployed** 4 Dec 2026, 12:47 AM PT (America/Los_Angeles). Live on `main`
  as `cd019b8` (R48 change `99dd2b7`). Railway deployment `8281007748` succeeded at
  12:48:16 AM PT. Tests: `test/create-room-single-dec4.test.js`, updated
  `test/host-start.test.js`, `test/activity.test.js`, `test/server.test.js`,
  `test/card-deck.test.js`.

**R49. "Up for a game" / "Me apunto" sign-up table in the lobby (Dannel, Dec 4, 2026).**
A live sign-up table of names on the main LOBBY (not on the name entry, not on Create room, not in a
waiting room). The lobby shows it as a small round felt board (same blue cloth and wooden rim
as the in-game table), not as a second plain list next to Players here. Chosen over a press-and-hold "everyone holds at once" button because a tap needs
no simultaneity (clients poll every 1.2-2s, there is no WebSocket) and is easy on a phone.
- **One tap to join, one tap to leave.** Players never type a name: the name that appears is
  the one they already have (account name if signed in, otherwise the guest name they entered
  to join the lobby). The toggle button and the board itself (an empty seat to sit, your own
  seat to stand) both work as the tap. A guest who
  has not entered a name yet is still on the name screen and cannot reach the table (the
  server also answers 403 for a token with no lobby name).
- **The first name is the host.** If the host leaves, goes stale or is removed, the next name
  becomes host. Up to **7** names (R9); an eighth tap is told "The table is full (7)".
- **Start: the host only, with at least 2 names.** A lone host cannot start (400). Start seats
  everyone, in table order, in **one** `multi`, private, humans-only room (no bots) and
  **deals straight away**: no waiting room, no Ready, no countdown. The host's deck is the one
  they last picked on this device, if unlocked, else classic.
- **The table clears the instant Start is pressed**, so a new group can sign up for another
  game. **One table at a time** for the whole lobby.
- **How the others get in:** the Start response takes the host in; every other player's next
  lobby poll (within 2s) carries `placed: { code, seatId }` once, and their client walks
  into the dealt game.
- **Stale and busy names:** a name drops off when its lobby poll is silent for **30s**
  (closed tab, phone asleep, left the lobby screen), when the player leaves the lobby or is
  swept as idle, or when they sit in a live room (joined by code, Create room). A player
  already in a live room cannot sit down (409 `in-room`).
- **XP:** a signed-in player's account rides along to their seat, so XP counts as in any game.
- *Status:* **Deployed** 4 Dec 2026, 12:47 AM PT (America/Los_Angeles). Live on `main`
  as `cd019b8` (R49 change `5e7f373`). Railway deployment `8281007748` succeeded at
  12:48:16 AM PT. Tests: `test/lobby-table-engine-dec4.test.js`,
  `test/lobby-table-server-dec4.test.js`, `test/lobby-table-ui-dec4.test.js`. Code:
  `src/lobby-table.js`, `server.js` (`/api/lobby/table/join|leave|start`, `table` and
  `placed` on `/api/lobby/state`), `public/app.js`.
- *Not built (offered, not asked):* hold-together button; a waiting room for table groups;
  more than one table; bots filling a table.

## 3c. Ruling R50: four tables, auto-start, lighter lobby poll (Dannel, Dec 13, 2026)

*Status:* **Deployed** 13 Dec 2026, 1:28 PM PT (America/Los_Angeles), on Dannel's "Push". Live on `main` as `53213e3` (fast-forward from `8771fdc`). Railway deployment `a217a6a8-3d9e-46c5-a4dc-587e486ee6b9` (divine-fascination / production) succeeded at 1:28:54 PM PT. Tests: 743/743 on the merged result; 0 active games at push time. Amends R49 (section 3b).

- **Four tables:** capacities **7, 6, 5 and 4** (R9's 7 is still the most). **R54 (Dec 13, 2026, coins
  branch, not deployed):** the 4-seat table became a free **2-seat** table, shown first (2, 7, 6 and 5); the 7, 6 and
  5 seat tables need the "Host live tables up to 7 players" unlock and show greyed with "Unlock in the
  shop" without it. The 2-seat table deals itself on its 2nd seat, same as the others. Private rooms
  without the unlock hold at most 2. See house-rules R54. One table is shown as a
  card with its title ("Table of 7" / "Mesa de 7"), a total badge ("3/7"), a small felt, the names
  seated, "Starts by itself at N" / "Empieza sola con N" and one button.
- **One seat per player.** The button says "Up for a game" (not seated), "Move here" (seated elsewhere)
  or "Leave the table" (your own). Tapping another table moves you; the seat you left is freed.
- **Auto-start:** when the last seat of a table is taken it is dealt at once: one private multi room,
  humans only, first name hosts, no waiting room, no countdown. The tap that filled the table gets the
  room in its reply; everyone else gets `placed` on their next lobby poll (within 2s). The table is
  emptied in the same synchronous step, so it cannot double-start or over-fill (a test fires six
  taps at once at the 4-table and gets exactly one game).
- **Manual Start kept (choice):** the host of a table can still press Start with 2+ names, so a group of
  three at the 7-table need not wait. It clears only that table.
- **Layout:** 2 x 2 cards on phones (and phones on their side), four in a row on iPad and desktop. The
  lobby panel now scrolls inside the pinned page frame, because four tables are taller than a phone.
- **Load (Railway):** poll rates: seated 2s; not seated, tab visible 4s; not seated, tab hidden 10s.
  The page sends `v` (a fingerprint of members, chat and who sits where); if unchanged the server
  answers `{same:true, v, build}` (about 47 bytes instead of about 3.9 KB). A hand-off, an idle
  removal or an unknown token always get the full reply. Names listed are capped at 60 (`total` still
  counts everyone; your own name is always listed). The stale-name timeout stays 30s: only seated
  names are pruned and they poll every 2s.
- **Measured** (100 simulated members, 20s, local): before 50 req/s, 3,867 bytes per poll, 189 KB/s;
  after 27.5 req/s (10 seated at 2s, 90 not seated at 4s), 47 bytes per unchanged poll, 18 KB/s including
  every client's first full poll (about 1.3 KB/s steady state).
- **Not built:** a countdown or "Starting..." hold before the deal (the filler walks straight in);
  bots filling a table; persisting tables across a restart.

## 4. Room codes, seats and identity [live, Sep 12]

- **Room codes are 4-letter English/Spanish words**, family-safe and A–Z only (from
  `src/room-words.js`). They replaced random codes.
- **Seat ID = 3 digits, unique across all live rooms.** You reclaim a seat with room
  code + seat ID.
  - The reclaim and lobby tokens behind it stay long and private.
  - Seat IDs are kept private: the client gets `isHost`/`isStarter` booleans and a
    `kickSeatId`, never other players' tokens.
- **Reclaiming a seat on another device (Sep 8–9 design):**
  - The result is binary: success or a clear error.
  - The session token rotates on reclaim.
  - The old device sees a hard *displaced* screen: "This seat was reconnected from
    another device".
  - The first poll after create/join **adopts** the session token; it must not treat
    the new token as a theft.
- **Resume:** `localStorage['chinchon:'+code] = seatId`.
  - The share link embeds `?code=…&seat=…`.
  - Lobby token and name are kept in localStorage (`chinchonLobby`). These are not
    cookies, so clearing cookies alone doesn't reset the game.
- **[decided, Sep 14, unbuilt]** Drop SeatID from the UI completely ("nobody types
  SeatID"):
  - save it in the browser and resume the table automatically;
  - `?code=` in the URL sits you down;
  - the waiting room gets **Copy table link** and **WhatsApp** share buttons.
  - **[Oct 4, 2026]** WhatsApp button removed (Dannel). The waiting room keeps the
    room code and **Copy**.

## 5. Starting, leaving, kicking

- **Start (private):** the host taps Start. The button is wired once, which fixed a
  double-binding bug on Sep 8.
- Any transition that starts a game **must clear `room.pending`**. Otherwise the
  leftover countdown restarts the match mid-game; this happened on Sep 3.
- **Leave:** the button label is just **"Leave"** (Sep 7). Leaving the lobby or a match
  needs a `confirm()`.
  - You can leave at any time without disrupting the others.
  - **Leave from a match returns you to the LOBBY** (with Create/Join visible), never
    to the name/landing screen. Dannel: "bring me back to the lobby."
  - `poll()` must ignore a response that arrives after Leave.
  - **Leaving a 2-player game is allowed** (Dannel: "anybody to leave the game, any
    game, whenever"). It ends the match.
  - If the **host** leaves (or is kicked), the next player is promoted to host.
  - **When the last human leaves, the room is deleted** (Sep 7).
  - **2-human game:** when one leaves, the other sees "You're the only player left; the
    game will close" with an OK button (Sep 7). This replaced the older rule, where the
    server refused with "cannot leave a 2-player game".
  - **[decided, Sep 14, unbuilt]** If a bot is still seated, the "only player" sheet
    should **not** show.
- **Kick:** host only, behind a confirm, and **only in all-human games** (it's hidden
  whenever bots are seated). A **bot host can never kick** (403).
  - The kicked player returns to the lobby and is **banned from that room by
    `lobbyToken`**, so they can't rejoin by code.
  - A client whose seat disappears from the scoreboard bounces to the lobby through a
    single `goToLobby()` helper.

## 6. Room chat [live]

- Each room has its own chat: the last 10 messages, 160 characters each.
  - Desktop: it floats top-right, above the game-over overlay.
  - Phone: it docks to the bottom and starts collapsed.
- **A new room starts with empty chat.** A **rematch keeps** the chat history. A player
  who leaves goes back to the lobby; the room and its chat stay for the others.
- **[decided, Sep 14, unbuilt]** The chat should wait until there are two people, with
  no "no matches yet" filler.

## 7. Reconnect and presence [live]

| Constant | Value | Meaning |
|---|---|---|
| `CONNECTED_MS` | 45 s | no poll for 45s → **red** dot (disconnected) |
| `AWAY_MS` | 120 s | no poll for 2 min → **amber** (away) |
| `AWAY_END_MS` | 8 min | a player away this long → **the match ends**, only if nobody else is at the table to play on (otherwise the stand-in covers them) |
| `HOST_GRACE_MS` | 60 s | host away this long (3+ players) → next-oldest human is promoted |
| `DROPPED_MS` | 20 s | no poll for 20s → seat is **dropped**: "Away" tag, the room waits on them, name reclaim allowed |
| `STANDIN_WAIT_MS` | 60 s | dropped this long and it's their turn → a **stand-in bot** plays for them |

- There's no WebSocket: every `/api/state` poll (about every 1.2–2s) stamps `lastSeen`.
- **Crash rejoin (Dannel, Nov 29, 2026; supersedes the Aug 20 "never skip, never a bot" rule):**
  - **Same device:** the seat is saved in localStorage (`chinchon:CODE` = `{ seatId, token, at }`).
    A fresh page load, the room link or typing the code takes the player straight back into the
    same seat and hand (`POST /api/room/reclaim`, or `/api/room/join` with the saved seat).
  - **Another device:** room code + the same name (trimmed, any case) gets a **dropped** seat back
    with its hand; the old device is displaced. A **live** seat is refused (409 `seat-live`, EN/ES).
  - **Away player:** on their turn the room waits about 60s ("Waiting for X… a bot plays for them
    in Ns"), then a stand-in bot (`cautious`: closes only on a Chinchon or a clean −10) plays their
    turns through the same engine calls as every bot, so every ruling applies (R23, R41, R47...).
    It also finishes a committed close (arrange) and their lay-off turns. Control returns on their
    next poll. The seat shows "Away · bot playing". Only plays while another human is present.
  - **Stand-in limit (Dec 14, 2026, Dannel; sandbox only):** once a stand-in has covered a seat
    for **3 rounds** of a match (any round it played at least one turn), the bot keeps playing but
    that player gets **no win XP, no XP and nothing else** for the match, even if they come back
    (`STANDIN_XP_ROUNDS`, `countStandInRounds`, `lostXpToStandIn` in server.js). Stops people
    leaving a bot to farm XP. A new match starts the count again. Test: `test/standin-xp-limit-dec14.test.js`.
  - The host's **Wait longer** holds the stand-in another 60s; **Let a bot play now** starts it at
    once. Nobody is ever made a spectator by being away.
  - **Bot-takeover notice (Dec 14, 2026, Dannel; sandbox only):** when the stand-in starts, everyone
    else at the table sees a toast, "NAME dropped. A bot is playing for them." / "NAME se desconecto.
    Un bot juega en su lugar." (`backNotices` entry with `kind: 'standin'`).
  - **Return notice:** when an away player comes back mid-game, everyone else at the table sees a
    short toast on the felt, "NAME is back" / "NAME ha vuelto", once per return (`backNotices`).
  - The waiting banner floats over the reserved action slot and the toast over the felt, so
    neither moves the felt or the hand.
  - All seat-reclaim identity checks go through one function, `verifySeatClaim` (server.js).
    Since Nov 29, 2026 (branch `accounts-xp`) it also takes an **account** proof: a signed-in
    player gets their seat back from any device by their account, and a seat that belongs to an
    account is never handed out by name alone. Guests keep the room code + name path.
- **Scoreboard markers:**
  - dropped: amber dot and an "Away" tag ("Away · bot playing" while the stand-in plays)
  - spectator, if that state still exists: red dot and "–"
  - eliminated player still watching: green dot and their score
- **Server memory is wiped when Railway restarts or sleeps,** so rooms disappear. The
  client recovers by going back to the landing screen.

## 7b. Accounts, XP and deck unlocks [branch accounts-xp, not deployed]

Dannel, Nov 29, 2026. Status: **In code on branch `accounts-xp`** (commits `24b77ba`,
`4bce4d4`, `1e7fab1`, `fc7e400`); **not deployed**. Tests: `test/deck-unlock-levels-nov29.test.js`, `test/player-names-nov29.test.js`,
`test/accounts-engine-nov29.test.js`, `test/accounts-server-nov29.test.js`,
`test/accounts-ui-nov29.test.js`.

- **Sign-in is optional, by emailed code only.** Type your email, get a 6-digit code, type it.
  No passwords. Codes expire after 10 minutes, allow 5 wrong tries, and work once. Limits: one
  code per email every 30s, 5 an hour per email, 20 an hour per IP. Only hashes of codes and
  session tokens are stored. Session: HttpOnly cookie, about 6 months, renewed on use.
- **One permanent name.** First sign-in asks for a display name. It is unique ignoring case, and a
  warning and a confirm step come first; it can **never** be changed.
- **Name rules (every name a person picks: guest names and account names; Dannel, Nov 29):**
  - plain letters **A-Z / a-z and digits 0-9 only**: no accents, no dots, **no spaces** (Grok
    Bot's choice of the options Dannel allowed), no symbols; 3-14 characters;
  - **never a bot's name**, with or without "Bot"/".Bot", any case or accents ("grisel",
    "Grisel Bot", "Grisél", "GriselBot"). Reserved: Sunilde, Grisel, Flor, Clavillazo, Yoya,
    Ernesto, Barrabah, Tibursio, Chon, Matea (`src/family-bots.js`, the roster the server seats);
  - not "Chinchon". Bots are exempt: their ".Bot" names are set by the server only.
  - One check, `src/player-names.js` `checkPlayerName`, used by the lobby, room create/join,
    rematch join and account name claims. Room create/join check characters and bot names; the
    3-14 length gate is the lobby's (and the account's), as before. The name fields drop
    anything else as you type (José -> Jose). Messages: "Use only letters and numbers (no
    spaces, accents or symbols)." / "Usa solo letras y numeros (sin espacios, acentos ni
    simbolos)."; "That name belongs to a bot. Pick another." / "Ese nombre es de un bot. Elige
    otro." A name saved on a device before this rule sends the player back to the name entry
    with the reason. Seats already taken keep their names (rejoin is not blocked).
- **One email = one name = one XP total.** No transfers, merges or renames.
- **Guests still play** exactly as before, without XP. A guest may not use a name that belongs to
  an account (confirmed by Dannel, Nov 29). A signed-in player always plays under their account name.
- **XP** (signed-in humans only, once per game). Classic (Dec 20, 2026): finishing a game (losing,
  or knocked out on the way) **250**; winning **500**; a **Chinchon close** ends the game: closer
  **1,000**, everyone else **250**. Minus 10 and Chinchon: finishing **250**, winning **750**
  (a 7-card close does not pay the Classic Chinchon amount). A **level every 1,000 XP**
  (0-999 = level 0).
  - Solo games against bots **do** award XP (confirmed by Dannel, Nov 29). Not awarded: tutorials;
    a game that ends with no winner (the away auto-end), kept as is.
- **Deck unlocks by level: replaced.** Nov 29: classic 0, stained glass 1, birra 3. Dec 10:
  levels unlock nothing (all locked except Classic and Dos esquinas until the shop). Dec 11:
  decks, backs and tables are bought with coins in the shop; see section 7c (R52).
- **Storage:** `accounts.json` beside `rooms.json` on the Railway volume (`CHINCHON_STATE_FILE`
  folder, or `CHINCHON_ACCOUNTS_FILE`).
- **Email:** `src/mailer.js` adapter. `CHINCHON_MAIL_PROVIDER=resend|postmark` plus its key and
  `CHINCHON_MAIL_FROM`; anything missing falls back to `console` (the code is printed in the
  server log, and the log names the missing variable), so it works with no email service in
  development. A provider error, network error or 10s timeout answers "mail-failed" (502); the
  key is never logged. Go-live path (Dannel, Nov 29: buying a domain for Resend; the Gmail SMTP
  idea is paused, not built): verify the domain in Resend, then set on Railway
  `CHINCHON_MAIL_PROVIDER=resend`, `RESEND_API_KEY=re_...`,
  `CHINCHON_MAIL_FROM=Chinchon <login@THE-DOMAIN>`. Tests: `test/mailer-resend-nov29.test.js`.

## 7c. Coins and the coin shop [branch coins-phase1, not deployed]

Dannel, Dec 11, 2026 (house rules **R51** and **R52**). Status: **In code on branch
`coins-phase1`** (`1cc2a96`); **not merged, not deployed**. Full detail, environment
variables and the self-test: `docs/COINS.md`.

- **Bought only (R51).** Games give XP only, never coins. Packs: 200 coins $1.99, 500 $4.99,
  1,000 $9.99 (Stripe Checkout, test mode first). Credited only by the verified webhook, once per
  payment. No cash-out, selling or sending. Coins never expire. Unused coins are refundable within
  14 days (admin refund through Stripe); since R57 (Dec 13, 2026) only a pack that is wholly
  unused can be refunded, with no partial refunds. A refund or chargeback takes back unused coins, never
  below zero, and flags the account if they were already spent.
- **Shop (R52).** Catalog in `public/deck-levels.js` (one entry per design). Decks 500, backs 200,
  tables 200, theme pack 800. Free: Classic, Dos esquinas, Negro, Rosa, blue table. For coins:
  Stained Glass, Birra, Horizonte Glow, green felt, Birra theme pack. (Prices and the theme pack
  superseded by R58, Dec 13, 2026: decks 200, backs 100, tables 50, no bundles.
  Dec 28, 2026: Stained Glass and Doce (`classic`) are free; Stained Glass is the
  default; Birra is removed.) The real-money value is shown
  beside each price. Levels are status only.
- **The shop is the single place to choose (Dannel, Dec 11).** Deck, back and table pickers
  elsewhere were removed. The solo screen and the waiting room show the current deck with an
  "Open shop" / "Abrir tienda" button; the card-back button in the game opens the shop too.
  The host still picks the table's deck (Use in the shop, server-checked).
- **Server checks.** Balance, price and ownership are checked on the server. Spending is one atomic
  transaction. The room deck pick, solo deck, back and table choices accept free or owned items
  only (full-access accounts: everything).
- **Choices** are saved per account (`/api/shop/equip`). Guests keep a per-device choice of free
  items. The table skin is personal (each player sees their own); the deck is still the host's
  for the whole table.
- **Kill switch:** `CHINCHON_COINS=off` hides the shop and every buy route.
- **Storage:** `coins.db` (SQLite, WAL) beside `accounts.json` on the volume. The ledger is
  append-only. Daily backups of coins.db and accounts.json, newest 30 kept, also at boot when
  stale.
- **Node 24** is required (node:sqlite). It is pinned in `package.json`, `.nvmrc`,
  `.node-version` and `railway.json`. Without it, coins stay off and the game runs.



- **When a match ends,** the game-over screen offers **Rematch** and **Leave**.
- **Rematch** opens a **15-second pending window** (R66, Dec 29, 2026; was 90s).
  - It does not restart instantly, and there is deliberately **no "start now"**
    button.
  - The lobby announces "A new game in room XXXX starts in 15s — join the rematch!".
  - People watching the lobby can join the rematch, up to 7 humans.
- **Hold toggle:** only the human who started the rematch can use it, and **never a
  bot**.
  - The first tap pauses the countdown, and the lobby shows that the room is held by
    the host.
  - A second tap resumes it with a fresh 15s.
  - The countdown fires inside `serialize()`, since there's no scheduler.
- **Sweeps** run every 5 minutes (`sweepRooms`/`sweepLobby`, Sep 3 and Sep 7). A room
  is evicted only when **all** of its humans are idle:
  - waiting or finished rooms: after more than **15 min**;
  - active games: after more than **30 min**;
  - lobby members: after more than **30 min** idle.

  On Sep 7 Dannel also asked for finished matches to be hidden from the lobby
  straight away, and for clearer feedback when you create a room.
- **Learning room cap:** 3 players.

## 9. Open questions

1. **A lone human in a multi room.** *(Resolved Dec 4, 2026 by R48: no bots in Create room,
   a lone host cannot start; Play solo is the bot path. History kept below.)*
   - Dannel, Sep 11: "if there is only one human in the room let the game begin with 2
     random bots", and "on the private room … if he hits start and there is no human
     apart from him start the room with 2 random bots". Hermes shipped this and
     verified it live.
   - **Sep 14, 03:09 PT:** Hermes' unprompted "audit" changed `startFreshMatch` so a
     multi room with fewer than 2 humans is **deleted** and never gets bots (179 tests
     passing).
   - **Sep 14, 19:10 PT:** a local commit `80bbfe7` "feat: multi mode — no bots,
     requires 2+ humans" was made, but **the push failed** (GitHub auth).
   - Both directions came from Dannel at different times (the bots-solo-only hard rule,
     then the Sep 11 exception). **Ask which one he wants now.**
2. **The Sep 14 eight-point redesign spec** was only partly applied, in the uncommitted
   edits on his Mac, which also left `.backup` files. Check the repo state before
   assuming any of it exists. The full spec is in `../preferences/ui-and-design.md` §10.
3. **Leaving a 2-player game:** the engineering notes say the server's "cannot leave a
   2-player game" 400 was removed, so leaving now ends the match. The Sep 7 client
   sheet tells the remaining player. Verify both behave this way in the current repo.
4. **Share links have changed direction more than once.**
   - Aug: the share link embedded `&seat=`.
   - Aug 20: Dannel said "don't make a link with the code; just create the
     room code and the host can share it on his own way". The copy-link button and the
     `?code=` auto-join were removed, so joiners type the code after entering their
     name.
   - The Sep 14 spec reverses that again: **Copy table link + WhatsApp**, and `?code=`
     sits you down.
   - The newest decision is the Sep 14 one, but it's unbuilt; confirm before
     implementing.
5. **Seat reclaim** stays as it is (code + 3-digit SeatID) until the Sep 14 "SeatID
   gone" item is built.

### Resolved on Oct 2, 2026

- **Pre-start countdown length** (was open question 2): **60s**, Dannel's ruling
  (house rule R40). The server still runs about 90s; that change is pending.

## Ruling R62: guest label, new name characters, final-name preview, locked account names (Dannel, Dec 13, 2026)
- **D (R62):** "make people who dont sign up to accrue xp for their user to start with the word Guest to whatever name they choose in the landing page". A player who is not signed in is shown to others as "Guest <name>" in English and "Invitado <name>" in Spanish, in each viewer's UI language: lobby list, lobby tables, waiting-room seats and join notices, table seats, scoreboard, score sheet, round reveal, chat (lobby and table), results, turn and waiting banners, false-close and back notices. The server stores the raw name and sends a guest flag; the prefix is never stored. Signed-in players have no prefix; a guest who signs in (same lobby entry or seat, same name as the locked account name) loses it. Bots keep their names.
- **Fake prefix:** a leading "Guest" / "Invitado" word (any case, accents ignored) is removed from a newly typed name, repeatedly; "Guesty" stays.
- **"no special characters allowed":** a newly typed name (guest names and new account names at sign-up) may use letters A-Z / a-z, n-tilde, digits 0-9 and single spaces (trimmed, repeats collapsed). Accented vowels and u-umlaut become plain letters. Anything else is refused: "Use only letters, numbers and spaces." / "Usa solo letras, numeros y espacios." 3-14 characters after cleaning. Replaces the Nov 29 "no spaces, no accents" rule for new names.
- **"show them the final name before they continue with their selected user":** the landing page shows a live preview "You will appear as: Guest <name>" / "Apareceras como: Invitado <name>" and requires Continue / Edit (Continuar / Editar) before entering; a refused name shows the error and Continue stays disabled. Sign-up shows the cleaned new name with Continue / Edit. **Especially when signing in:** an existing account sees "You will appear as: <locked name>" with Continue only, and cannot reach the lobby until Continue is pressed (also on the landing page for a signed-in player). The preview uses the same module as the server (public/player-names.js).
- **"one name one email one bonus":** a registered name is locked to its email, never altered, re-validated or migrated; there is no rename path (POST /api/auth/name refuses an account that already has a name; no other rename route exists), and one name cannot be claimed by another email.
- Status: in code on branch guest-prefix, not merged, not deployed. Numbered R62 because R59-R61 were taken on origin/coins-phase1; may need renumbering at merge. Test: test/guest-prefix-r62-dec13.test.js.

The Nov 29 name rules above (no spaces, no accents) are superseded for newly typed names by R62.
