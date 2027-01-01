# Architecture notes

These notes cover how the pieces fit together: the engine ↔ server ↔ browser, polling
"realtime", reconnect, gating, the lay-off rotation, elimination and presence. All of it
is zero-dependency.

## 1. The big picture

```
 src/*.js  (pure CommonJS engine, node --test)          <- the ONLY source of game truth
     ▲ require()
 server.js (bare http: static public/ + JSON /api/*)    <- holds rooms in memory, runs bots
     ▲ fetch() every ~1.2 s (game) / ~2 s (lobby)
 public/app.js (vanilla, tap-based UI, i18n)            <- renders the per-seat view
```

- **The server is authoritative.** Every action is re-validated by the engine. The
  client only renders `serialize(room, viewerSeat)`, a fair per-seat view: your hand,
  opponents' hand *counts*, piles, scoreboard, phase, `isYourTurn`, `canClose` (a
  yes/no only), `falseClose`, `layoff`, `pending` and `waiting`.
- **There's no WebSocket.** Polling is the only realtime mechanism, and it does triple
  duty:
  - the heartbeat (`lastSeen`);
  - the scheduler (countdowns fire inside `serialize`);
  - the sync.

  For a family game this scales fine. Each player makes about one request per second,
  as Hermes explained when Dannel asked about it on Aug 18.
- **All state lives in memory** (`rooms` Map, `lobby.members` Map). A Railway
  restart or sleep wipes it, and the client recovers by going back to the landing
  screen. See `deploy.md`.
- **Bots run server-side** in `runBotTurns`, called after each human action and at room
  creation, with `skill` coming from the family-bot roster entry. A crash there leaves
  the request hanging, which looks like a hang rather than an error.

## 2. Engine ↔ browser sync

- The browser can't `require()` the engine, so a tiny subset of rules is **mirrored**
  in `app.js` as single-expression globals: `window.__isWild` and `window.__cardVal`.
  - When the pending wild = 0 change (house rule R38) lands, change `cardValue` and
    `__cardVal` together; the drift test below compares them.
- `test/client-cards.test.js` reads `app.js` as text, extracts each expression with a
  regex, builds it with `new Function`, and compares it with `src/cards.js` across all
  80 cards. It also asserts **exactly one** definition of each.
  - Duplicate globals "win by order", silently. The Sep 12 audit found two copies.
  - Prove the guard can fail: mutate the source once, watch the test go red, restore it,
    and compare hashes.
- Other DOM-flow invariants are pinned by tests that read `public/*.html` and `app.js`
  as text, because jsdom isn't allowed (it's a dependency). One example is
  `test/client-lobby-flow.test.js`.
- (`src/hints.js`, the old run hint, was dead code and was removed on Oct 8, 2026.)

## 3. The room lifecycle

```
create ──► pending (countdown; code shown in lobby if public) ──► started (match dealt)
   │            │  host Start / timer expiry / (solo: immediate)        │
   │            └─ every start path: room.pending = null; room.started = true
   ▼                                                                    ▼
 solo: 2 random family bots, starts immediately            game over ──► Rematch (15 s pending, Hold)
```

**Countdown without a scheduler.**
- `room.pending = {until, hold, hostName, startedBy}`.
- On each `serialize`, if `!hold && now >= until`, it calls
  `startFreshMatch`/`startPendingMatch`, then destructures `room.state`. The order
  matters, because the reverse gives a black screen.
- Hold sets `hold=true`. Resume sets `until = now + 15s` (R66, Dec 29, 2026). There is intentionally **no
  start-now endpoint** for a rematch.
- **Pre-start countdown length:** the Sep code runs about 90s. Dannel's Oct 2, 2026
  ruling is **60s** (house rule R40), so the server still needs changing. (The
  rematch window above is a separate timer: 15s as of R66, Dec 29, 2026.)

**Lone human in a multi room.** R48 (Dec 4, 2026): host Start still needs two humans.
**R65 (Dec 28, 2026):** if the R40 countdown ends with only the host seated,
`startFreshMatch` adds one Wanape.Bot and starts the match. A human joining before
expiry still plays humans-only. The host is not returned to the lobby.
- The Sep 11 code gave a lone host 2 bots.
- The Sep 14 audit made `startFreshMatch` delete multi rooms that have fewer than 2
  humans. R65 replaces that delete-on-expiry path for a seated lone host.

## 4. Turn engine and closing

- **Strict two-phase state machine,** `'draw'` → `'discard'`. Out-of-phase calls are
  rejected.
- **Closes are judged on the 7 kept cards.**
  - Since Oct 8, 2026 the human closer declares their own melds;
    `scoring.validateDeclaredClose` judges exactly that declaration (valid = close,
    invalid = false close), and the declared melds become the closer's table.
  - `allCloseSplits` (every legal decomposition) is now only the server-side gate for
    `canClose` and a helper for bots/tests; it is never serialized.
- **False close** returns a distinct non-scoring result: the hand is exposed, the turn
  advances, and the totals are untouched. Capture `closer = state.turn` *before*
  advancing, so `revealedBy` is correct.
- **Stock reshuffle** happens inside `drawFromStock`, which keeps the top discard,
  reshuffles the rest, and returns `reshuffled:true`. The client shows a 3s note.
  This is mode-agnostic (R16) and is what keeps long Minus 10 rounds moving.
- **Game modes (R64):** `room.mode` stays `solo`/`multi`. The ruleset is
  `room.gameMode` (`classic` default, `minus10`, or `chinchon`), copied onto match
  and round state and restored from snapshots (missing = Classic). Chinchon mode
  knocks a player out at 76; a tied last-two bust starts one sudden-death round
  (`match.tiebreak`).

## 5. The lay-off rotation (Sep 12 model, `c314ca9`)

- `beginLayoff` builds `order = [closer, ...layoffOrder(after closer, skipping
  inactive)]`.
  - `placed[closer]` is pre-filled, because the closer's melds are already on the table.
  - Older notes (`chinchon-project`, `chinchon-elimination`) still describe
    `[...others, closer]`. **That's outdated.**
- `advance()` means "next **unconfirmed** seat, wrapping". The phase is `'done'` when
  every seat is ready.
- **Actions:**
  - `layMeld` and `attachCard`: validated, including the wild cap and card ownership;
  - `passTurn` ("Not yet"): advances without confirming;
  - `declareReady`: the only exit, and the moment the score locks;
  - `suggest`: a hint, kept only for the terminal client (`play.js`); the browser game
    and the API no longer expose it (Oct 8, 2026).
- **Declared close (Oct 8, 2026):** `beginLayoff(hands, closer, active, declared)` takes
  the closer's validated declaration (`scoring.validateDeclaredClose`). Its melds go on
  the table as declared, `closerLeftovers` is what they did not declare, and
  `declareReady` scores the closer from that (−10 only when nothing was left over).
  Bots pass no declaration and get the engine's split. `owners[]` (parallel to
  `table`) records which seat laid each meld.
- **Bots confirm in the same visit they act** (`runBotLayoffTurns`), which gives up the
  wrap by design. The human `/api/layoff/auto` route was removed on Oct 8, 2026.
- **Chinchon mode (Dec 19, 2026):** `layoffTurns` is 1. One Ready counts the hand.
  Classic and Minus 10 stay at 2 (`LAYOFF_TURNS`) when 3+ players are still in
  the hand.
- **2-player hands (Dec 28, 2026):** `beginLayoff` sets `layoffTurns` to 1 when
  `order` has 2 seats (a 2-seat game, or a match reduced to 2 active players).
  The first Ready counts; `yourLastTurn` is true, so the table shows
  **Ready — score my hand** / **Listo — contadme**. The closer with a leftover
  still gets the wrap (R29).
- `resolveRound` (greedy, used by bots and the soak) still scores others first and the
  closer last. That's fine, because turn order and scoring order are separate concerns.
- **No timer.** Dannel confirmed on Oct 2, 2026 that there's no lay-off timer, nudge
  or timeout (house rule R39). The YOUR TURN / WAITING FOR *name* marker, placed above
  the piles in normal flow and never as an overlay on the cards, is a requirement
  because of this.
- **The guarding test encodes Dannel's worked example** (the 3/4 de Oros). An
  order-only assertion passes under both the old and new models, so it isn't enough.

## 6. Elimination (`active` seat list)

- An optional `active` array is threaded through `startRound`, `nextActiveTurn`,
  `nextDealer`, `layoffOrder`, `resolveRound` and `beginLayoff`.
  - It defaults to all seats, so the old tests stay valid.
  - Out seats get `[]` hands, no turns, no lay-off, and score 0.
  - Card conservation still holds, because fewer cards are dealt.
- `out` resets only in `createMatch`, so there's no buy-back.
- **Spectators** (players continued past while away) are filtered alongside `out`
  everywhere a seat is iterated: `!out && !spectator`.

## 7. Reconnect, presence and gating

**Heartbeat.** Each `/api/state` poll stamps `lastSeen`.
- `connected` = within 45s, so the seat stays green; past that it turns red.
- `away` = silent for more than 120s (amber).
- **There are two independent clocks:** `AWAY_MS` counts from the last heartbeat,
  whatever turn it is; the hold on the away player's turn starts only when the turn
  reaches them. Explain them separately to Dannel.

**`evaluateWaiting(room)`** runs on every poll and every action.
- If it's an away human's turn, it sets `room.waiting = {seat, since}` and the table
  **holds**; it clears automatically when they're back.
- If a player has been away for more than `AWAY_END_MS` (8 min), the match **ends**.
- **Away players are never skipped.** The Aug 15 host **Continue** (after
  `CONTINUE_WAIT_MS` = 90s, turning the player into a spectator) was reverted on Aug 20
  (`ef4817f`). The reference notes in Hermes' `reconnect.md` predate that change.
- If the host is away for 60s in a game of 3 or more, the next-oldest human is
  promoted.

**Identity.**
- `lobbyToken` identifies a human. Seats are deduplicated per token, so reopening a
  bookmark doesn't create a second seat.
- Kick bans by token, which still works after a rename.
- Long secret tokens are kept separate from the short display IDs: the 3-digit SeatID
  and the 4-letter room word.
- Reclaim rotates `sessionToken`; the old device sees the displaced screen.

**Gates** (tutorial pause, close offer) are **stored flags**.
- They're set at turn-transition choke points and re-armed only at `phase==='draw'`, so
  they don't re-pause mid-turn.
- Action endpoints enforce them with a 409; `serialize` only reads them.

**Sweeps** run every 5 min:
- `sweepRooms`: waiting or finished rooms idle for 15 min; active games where every
  human has been idle for 30 min;
- `sweepLobby`: members idle for 30 min.

Put `return srv` *inside* `createServer()` when you add the interval.

## 8. Client rendering

- **`render()` rebuilds from the view on every poll.** Client-only state (`handOrder`,
  `swapPick`, `chatSeen`, `selected`) is reconciled against the live card ids.
- **Animations are edge-triggered** (`_animState` plus `onceAnimate`) so polls don't
  replay them. They use transform and opacity only, last at most 250ms, and honour
  reduced motion.
  - The reduced-motion override must force `opacity:1`, or fade-in elements stay
    invisible.
- **`show()` is the only screen switcher.** Overlays must be added to its hide list.
- Static assets are served with `Cache-Control: no-cache, no-store, must-revalidate`,
  plus `?v=<mtime>` rewriting in `index.html`.

## 9. Known structural risks / ideas Hermes flagged (Sep 12)

1. Railway sleep or restart wipes live rooms. Mitigations: the client self-heals, and
   the keep-awake ping (`deploy.md`) helps.
2. A false close isn't visible to other players on the web.
3. Public rooms shouldn't fill up with bots. **Done and extended by R48 (Dec 4, 2026):**
   there are no public rooms any more; Create room is one humans-only kind, and bots come
   only from Play solo (and the tutorial room).
4. A stray `app.js.public` file should be deleted.
5. Bots holding vs dumping: done in `1b5b41c`.

## 10. The lobby sign-up table (R49, Dec 4, 2026)

- Pure engine `src/lobby-table.js` (join, leave, prune, canStart, view, takeAll); the server
  keeps one table in `lobby.table` (in memory only, not in the state file) plus
  `lobby.placed` (token -> room/seat, collected once by that player's next lobby poll, 2 min TTL).
- The table stores lobby tokens and reads names from the lobby members at view time, so a
  name cannot go stale. `pruneTable()` runs on every lobby state read and on join/start.
- Start reuses `createRoom` + `startFreshMatch` (the same path as a countdown that ends with
  2+ humans), so XP, stand-in, rejoin and cleanup all behave as for any multi room.
- Client: one `renderTable()` called from `lobbyPoll()` and `applyLang()` (so `tableView` is a
  `var`, safe before its line runs).

## 10b. Four tables and the lobby poll (R50, Dec 13, 2026)

- `src/lobby-table.js` keeps the single-table helpers (each table has a `cap`) and adds a board
  layer: `createBoard`, `boardJoin` (moves you, and returns `filled` when it takes the last seat),
  `boardLeave`, `boardPrune`, `boardCanStart`, `boardView`, `boardSignature`. The server keeps
  `lobby.board` (was `lobby.table`) and `dealTable(entries, exceptToken)`, shared by auto-start and manual Start.
- Auto-start is one synchronous step in the join handler: seat, take the full table, build the room,
  deal, set `placed`. No await in between, so no double start.
- `lobbyRevision()` fingerprints member count and `lobby.rev` (bumped wherever a member is added or
  removed), chat length and last line, and `boardSignature`. `GET /api/lobby/state?token=&v=` answers
  `{same:true, v, build}` when `v` matches (and the token is a member with no `placed` waiting).
- Client: `renderTable()` draws four cards into `#lt-grid`; `startLobbyPolling()` ticks every 2s and
  `lobbyTick()` polls only when `lobbyDelay()` (2s seated, 4s idle, 10s hidden) has passed.
  The POLL_* numbers in `src/lobby-table.js` and `public/app.js` are kept equal by a test.

