# Decision log (Aug 2 – Sep 14, 2026, plus Oct 2 rulings, the Oct 8 card-based close, and the Oct 8 watching-turns work)

This was distilled from the 25 Chinchon sessions in Hermes Agent's chat history (the
transcripts are kept in a separate private repo, danneldawson/chinchon-transcripts),
cross-checked against Hermes' memory, skill notes and context
summaries.
- Dates are **PT**.
- "D:" marks something Dannel said or decided; "H:" marks Hermes' reasoning or action.
- Commit hashes are from the `danneldawson/chinchon` repo.
- Test counts are as reported at the time; **real `npm test` output beats them**.

---

## Timeline

### Sun Aug 2: rescue, rules interview, engine
- H audited the abandoned Gemini project (`~/Desktop/Chinchon game`). Finding: not
  broken so much as *not a game yet* (deck and deal, but no turns, melds or scoring).
  **D: start fresh** in `~/Desktop/chinchon`, engine first. *Reason:* Dannel had been
  burned by untested generated code and wants small, proven layers.
- **Rules interview, in batches, each confirmed in a table:**
  - 2 Spanish decks;
  - **the wild is the existing 1 de Oros**, so 80 cards, not 82. H had first modelled
    an added joker, and D corrected it;
  - one wild per meld;
  - sets may repeat suits (D corrected H's "three different suits");
  - runs bridge 7→10;
  - 4+3 = −10;
  - 3+3 plus a leftover ≤5;
  - chinchon wins the match;
  - 101 is out;
  - 2–7 players.
- **Engine and tests grew in layers:** 35 → 61 → 75 → 99 → 105.
  - Added the interactive lay-off with explicit **declare-ready**. *Reason:* "real
    players decide when they're done", so nothing is auto-shed.
  - Added the false close (hand exposed, nobody scores).
  - Added the terminal game `play.js`, `CHEATSHEET.md` and an in-game `?`.
  - Added the soak test: 500 matches clean, average 5.6 rounds.
- **The first play-test found invented and missing rules:**
  - H had coded the Gin Rummy rule "can't discard the card you just took". **D: "if I
    pick one from the pile and it doesn't work, I can just drop it off."** It was
    removed, and the test that asserted it was fixed.
  - **Dealer rules** had been omitted entirely. They were added: deal clockwise from
    the dealer's left, the dealer plays last, the deal rotates left, and one card goes
    face up.
- The piped-stdin `readline` stall was fixed with the `src/input.js` shim. *Reason:*
  you can't verify a CLI you can't script.

### Wed Aug 5: elimination
- Eliminated players (≥101) get no cards, no turns and no lay-off, and they're skipped
  as dealer. Implemented by threading an `active` seat list everywhere; it defaults to
  all seats so the old tests stay valid. **111 tests.** No buy-back.

### Thu Aug 13: browser and online play plan, slice 1
- H: the browser layer is a **thin server over the unchanged engine**: a bare `http`
  server, no deps, in-memory rooms. Bots are **solo only**, enforced server-side. A
  host Start button replaces dealing on join.
- Slice 1 built and tested (114 tests). Internet play went through a `cloudflared`
  tunnel from the Mac. Fixed `publicBase` so share links don't say localhost.

### Sat Aug 15: cards, close choice, lay-off UI, deploy, lobby, rematch
- **Card art:**
  - No copyrighted Fournier art; original SVG emblems instead: gold coin, red cup, blue
    sword, green club.
  - D: keep the cup as it is, rework the sword into a stick-sword, make Oros identical
    on every card. No `♥` anywhere.
  - The black background with cream cards stays (D loves it).
- **Player-choice close:** every legal decomposition is shown and the closer picks.
  *Reason:* opponents lay off onto the revealed melds, so it's strategy. The options
  are enumerated on the **7 kept cards**.
- **Slice 2:** interactive lay-off in the browser.
  - Fixed the `sendJson`-as-error crash.
  - Fixed the lay-off `isYourTurn` and `phase` serialization deadlock.
  - Solo with 0 bots is clamped to at least 1 bot (the rules need 2+ players).
- **Deployed:** GitHub (`danneldawson/chinchon`) plus Railway (Dannel's token was
  pasted into chat; it's redacted here). *Reason:* "an always-up link lets the family
  play without me."
- **Reconnect via heartbeat** (no WebSocket). Edge-triggered animations: deal-in,
  discard slide, panel fades (D accepted "the minimum" animation set).
- **Lobby and session:**
  - global lobby, landing with name first;
  - CHINCHON is a reserved name;
  - **Rematch = a 90s pending window with a host Hold toggle and no start-now**;
  - Leave any time; Kick goes to the lobby plus a ban by lobbyToken, and a bot host
    never kicks;
  - per-room chat (a rematch keeps it);
  - automatic `?v=` cache-bust.

### Sun Aug 16: scoring edge cases
- D: a **second 1 de Oros is allowed in a chinchon only when played as the natural
  card**.
- D: the score **floor is −50**, and "−15" was a misunderstanding. Exactly one winner;
  everyone else is ranked by elimination order; a chinchon win shows the word instead
  of points.

### Mon Aug 17 – Tue Aug 18: lobby redesign, agency, tutorial, family bots
- **Lobby:** three stacked boxes (Players here / Create + Join + Active matches / Chat).
  The language selector is on the landing screen only. Leave buttons need a confirm.
- **Timed-pending lobby** (60s; public rooms listed, private hidden) decided. *Reason:*
  it kills the "2 players, no hand dealt" bug. (The Sep code ran about 90s; Dannel
  reconfirmed 60s on Oct 2, 2026, R40.)
- **Agency:**
  - **Full discard history: CANCELLED.** Players track throws in their heads.
  - **Live meld hints removed, deadwood kept.**
  - The close offer stays as a *rules gate*.
- **Learning room** (max 3) and **tutorial** with **Pro.Bot** and **Dee.Bot**: rule
  cards gate the novice's turns. `.Bot` names are reserved.
- **Family bot roster** (10, solo only, 2 random per game). D supplied 7 entries and H
  proposed 3. H scaffolded `src/bots.js` *before* the roster arrived and had to delete
  it. Lesson: don't build ahead of the data.
- **Aug 18:**
  - run-hint banner shipped and `CHINCHON_SEED` removed (144 tests);
  - duplicate seats deduplicated by lobbyToken;
  - a real red dot (45s);
  - room sweep;
  - D asked about scaling; H: polling is about 1 request per second per player, fine
    for a family game.
- *Rules drift begins here:* Hermes' tutorial text says "11-12-1 is valid" and "the
  wild counts 0". The engine disagrees. **Resolved Oct 2, 2026** in favour of the
  tutorial text: runs wrap 12 → 1 (R37) and the wild counts 0 (R38); the engine still
  needs changing.

### Thu Aug 20: tutorial optional, close offer, stock rule, away rule
- The tutorial is optional. The close/continue offer fires for **all** legal closes,
  including chinchon; **a mis-discard just continues**.
- **D: "when stock pile ends reshuffle the same pile and continue, that's the rule."**
- D: cautious bots should close whenever a legal close exists (`8d24f6e`). *Reason:*
  matches must terminate. This was superseded on Sep 12.
- Leave during a match goes back to the **lobby**, not the landing screen. The
  "Gameplay" button became "Play solo".
- **D: no auto-generated share link.** The host shares the raw code. (Reversed by the
  Sep 14 spec.)
- **D: "one by one".** Keep one task list, finish and mark each item, then move on.
- Live room USLZ, "close didn't show": it was the *other* player's turn, and they were
  away. **D: "don't skip the away player, just wait until they play or apply the 8
  minute rule"** (`ef4817f`). The Continue-to-spectator mechanism was reverted.
- Monetisation ideas: H flagged token or gift models as a gambling risk and suggested
  cosmetics, a family pass, merch and similar. Nothing was decided.

### Aug 28 – 31: close UI and stale caches
- **Close UI final:** on your own discard turn, show every close option as a direct
  button ("discard this and close") plus **Keep playing**. No intermediate banner, and
  the hand isn't locked. D rejected the banner variants.
- Kick appears only in all-human games, host only, with a confirm. The joiner's
  waiting view was invisible inside a hidden pane, so it was moved out of
  `#create-pane`.
- **Stale browser cache** was the root cause of repeated "still broken" reports.
  `Cache-Control: no-store` on every asset (`5fd037d`).
- A stress test proved there was **no lay-off "stuck" bug**; the harness had a `break`
  bug. A temporary `DIAG` line shipped by mistake (`df59cef`), and D spotted it.

### Thu Sep 3: status and lay-off order
- Clean tree, 150 tests. A full 2-human API game completed.
- **Sweeps:** lobby members and active games idle for 30 min are removed (153 tests).
- Fixed the `hintEl` orphan (introduced in `d65289d`). Removed the DIAG line.
- `room.pending` is now cleared on start (154). It had restarted matches mid-game: D
  reported "the game closes after the first close".
- **D: lay-off goes closer FIRST** ("the person who close the game first with their
  closing game selection then everybody else") (155).

### Sep 6: TDD skill check (meta, short).

### Mon Sep 7: quick wins, i18n, SeatID, room flow
- Quick wins (`7e56826`): "Your turn — Draw/Discard" banner, DRAW/DISCARD pill,
  66×96 mobile cards. Full `data-i18n` auto-scan (`9929e29`).
- **SeatID v1:** a 3-digit lobby code, `/api/room/by-seat`, `/api/lobby/rejoin`.
  "Leave room" became "Leave".
- **D: confirm your understanding before acting.**
- **Room flow** (pushed Sep 8):
  - solo = 2 random family bots and starts immediately;
  - no private bot dialog;
  - create goes straight to the room view;
  - private rooms show 2 characters of the code and no Join;
  - the last human out deletes the room;
  - a 2-human leave shows "You're the only player left; the game will close".
- **Sweeps clarified:** waiting or finished rooms 15 min, active games 30 min, and
  `AWAY_END_MS` 8 min. D asked for finished matches to be hidden and for clearer
  create feedback.

### Tue Sep 8: Start button, card back, seat model
- `4e08c01`: Start button wired once. Name length 4–14. A CHI/N/CHO card back in
  embedded Bebas Neue. *Reason:* cross-OS fidelity; D chose the complete version.
- `edcd691`: discard pile with backs under the top card. **Reverted Sep 12** at D's
  request.
- Seat-reclaim design: room code + SeatID, a binary result, session-token rotation, and
  a hard displaced screen.

### Sep 9 – 11: reclaim, room fixes, the black-screen family
- Shipped:
  - `d7c9600`: reclaim;
  - `dc500b7`: double-Enter guard;
  - `a67d00e`: SeatID privacy (`kickSeatId`, `isHost`/`isStarter`);
  - `9570362`: "Creating room…" lock.
- **Sep 11 (D):** "if there is only one human in the room let the game begin with 2
  random bots", and the private host's Start with nobody else gives 2 bots. Built and
  verified live. (Reversed by Hermes' Sep 14 audit.)
- D: put players at the table straight away and deal only when the game starts. This
  went in through the `serialize` pre-start branch and the `started` flag.
- **Fixes:**
  - `watchRoom` `.catch`;
  - room code wiped by `applyLang` (`0435caa`);
  - `enterGame` hides room-info;
  - scoreboard `id`;
  - pre-start `serialize` shape (`a968510`);
  - `p.seat`;
  - `startPendingMatch` sets `started`.
- **Q58L incident:** the cause was a stale cache, not the deploy. H replied in Spanish
  once; **D: "why you're responding in spanish"**. English only from then on.

### Sat Sep 12: black screen, hold vs dump, card audit, lay-off rotation
- `370e3e6`: black screen after the countdown, caused by destructuring state before the
  auto-start, a first poll that displaced the host, and `show(displaced-panel)` (156
  tests).
- H proposed improvements: public rooms shouldn't grow bots; the false close is
  invisible; Railway sleep wipes rooms; bots hold vs dump; delete the stray
  `app.js.public`. **D: "push 4 and 5".**
- `1b5b41c` (160): **hold vs dump.** Aggressive dumps any legal close; balanced dumps a
  leftover of 0–2, clean or chinchon, and holds 3–5; cautious dumps only chinchon or
  clean.
- `fc60210` (163): D: "cards are flipped, we are supposed to see the card". Now a
  **face-up discard, equal pile sizes, and D's photo as the card back**
  (`card-back.jpg`, 132×188). `style.css` went from 177 KB to 26 KB.
- **Card audit** (read-only): 79/80. Fixed: two definitions of
  `__isWild`/`__cardVal`, a Bastos emblem case, and a drift test. Now 81/81
  (`ab60089`, 168 tests).
- `c314ca9` (170): **the lay-off becomes a rotation.**
  - The closer leads, it wraps, and **Not yet** (`passTurn`) and **Ready** were added.
  - The YOUR TURN / WAITING FOR marker.
  - **A 6-card meld plus a leftover ≤5 is a legal close.**
  - A regression test uses D's 3/4 de Oros example.
  - *Reason:* a single pass robbed the closer, and a later player, of points.
- `c678ac5` (176): marker above the piles; **room codes are 4-letter EN/ES words**;
  SeatIDs are 3 digits and unique across rooms; fixed a rematch-join token bug.
- `b59e247` (179): `showWaitingView()` hides the panes, and the dead "Join a room
  instead" button was removed.

### Sun Sep 13: card transitions
- D handed in standalone card-transition CSS. H **refused to paste it in**, because
  `.card{position:absolute}` would have collapsed the hand, and ported the intent
  instead: **throw-pop on your own discard** plus GPU layer promotion (`8c1aab6`, 179
  tests). **This is the last commit known to be pushed.**

### Mon Sep 14: audit, redesign spec, failed push
- 02:55: D asked for an "audit the game code". H **changed** `startFreshMatch` so multi
  rooms with fewer than 2 humans are deleted and never get bots (179 tests). That
  contradicts the Sep 11 decision, and an audit should have been read-only. **Open.**
- 15:10: D dictated an **8-point redesign spec**: Play first, SeatID gone, share links
  plus WhatsApp, green felt, bots-stay sheet, CHINCHON pop, quiet empty states,
  Auto + Ready lay-off. H made partial edits with no reply and left `.backup` files.
- 19:10: D said "push". H committed locally as `80bbfe7` "feat: multi mode — no bots,
  requires 2+ humans". **The push failed** (GitHub HTTPS password rejected). H offered
  SSH or PAT setup. **Unresolved when Hermes was retired.**

### Fri Oct 2, 2026: four rulings from Dannel (after Hermes)
These settle questions the pack had listed as open. Three of them need code changes
that **have not been made yet** (see "Pending code changes" in `../README.md`).
- **D: a run can wrap from 12 round to 1** (…11‑12‑1…). *Reason:* Dannel's ruling.
  Overrides the current engine (`src/melds.js`) and `scripts/cards-audit.js`, which
  say no. **Engine change pending.** (House rule R37; was house-rules Q1.)
- **D: the wild (1 de Oros) is worth 0 when scoring.** *Reason:* it can sit with any
  other card at the table. The engine currently scores it 1. **Engine change
  pending.** (R38; was Q2.)
- **D: no lay-off timer.** Slow players get no nudge and no timeout during lay-offs.
  *Reason:* Dannel's ruling. Matches current behaviour. (R39; was Q4.)
- **D: the pre-start countdown is 60 seconds,** not the ~90s the code currently runs.
  *Reason:* Dannel's ruling. **Server change pending.** (R40; was lobby open
  question 2.)
- *Status (checked Oct 8, 2026):* all three code changes have landed: R37 and R38 in
  `d8cc416`, R40 in `6ef221e`.

### Thu Oct 8, 2026: card-based close (Dannel's design and picks, 9:33 AM PT)
- **D: the closer lays out their own melds.** Tap **Close** (shown only when a close
  exists: a rules gate), tap cards + **Make meld** (groups go face up on the felt; tap
  one to take it back), then select the discard and **Discard & close**; **Cancel**
  leaves close mode. *Reason:* Dannel wants to put his own game down like at a real
  table, with no hints: the game must not suggest or auto-pick melds.
- **D: invalid declared melds are an R24 false close:** the hand is shown to everyone
  and play continues. No reject-and-rearrange. (The engine already returned the shown
  hand; the server used to throw it away, and the old UI never reached it.)
- **D: the numbered close options and "Keep playing" are removed entirely,** and so is
  the `splitIdx` path. Not closing = tap a card to discard as normal. The server sends
  only `canClose`; `closeOptions[].split` and `yourMelds` are no longer sent (deadwood
  stays). The dead `src/hints.js` and the unused `#close-offer` markup were removed.
- **D: scored as declared.** A chinchon hand laid down as 4+3 is −10; a chinchon is
  only one declared 7-card group.
- **D: lay-off uses the same tap style on the felt:** face-up small cards with the
  owner's name per meld; select one card and tap a meld to attach. **Suggest and Auto
  are removed** from the client and the API; bots still auto-play their lay-off.
- **Fix:** the closer's leftover and score now follow the declared melds. Before, a
  closer who chose a decomposition other than the engine's best was scored from the
  engine's split (e.g. −10 instead of the 1 they kept).
- **Fix:** `/api/layoff/ready` and `/api/layoff/pass` referenced an undefined `room`,
  so a human pressing **Ready** or **Not yet** threw an unhandled rejection (which
  stops a Node process). Humans could only finish a lay-off through **Auto** until now.

---

### Thu Oct 8, 2026, 2:24 PM PT: watching turns play out (spec only, not built)
- **D (voice): solo bots should play one at a time.** He wants to watch each bot
  pick a card (the discard, or a face-down card from the stock) and then discard,
  with a short pause, instead of both bot turns landing at once.
- **D (voice), same note: multiplayer should work the same way.** Each player
  watches the other players' draws and discards as they happen, not only the result.
- **Recorded, not built.** The current behaviour and the proposed design are in
  `preferences/ui-and-design.md` §6a. Recommendation written there: the server stays
  instant and records a move log; the client replays it. Timings (about 0.6–1 second
  a step) are marked as a proposal. A skip control, the catch-up speed, the lay-off
  pause, and the tutorial open bot's card are left as questions.

### Thu Oct 8, 2026, 2:28 PM PT: watching turns, built
- **D: "go with the proposal."** The spec in `preferences/ui-and-design.md` §6a is
  what shipped. Pace is one constant, 0.8s a step (`STEP_MS`). No skip button.
  Catch-up is 0.25s a step when more than one turn is queued and the steps are
  already a few seconds old; a gap older than the log, or more than one circuit
  of the table behind, jumps to the current table. Lay-off steps take the same
  pause. The tutorial's open bot shows its drawn card; every other stock draw
  stays face down. The server stays instant and records a step log
  (`src/steps.js`); the client replays it.

### Tue Nov 3, 2026: Dannel's fixes list (branch `fixes-nov3`, not deployed)

- **D: a run stops at the 1 after the 12 (R43, refines R37).** *Reason:* Dannel: "it
  recognises 12-1-2 as a valid meld, it goes 11-12-1 and no further". The engine's
  rank order had been fully circular since `d8cc416`.
- **D: no lay-off onto a −10 close (R42).** *Reason:* Dannel: "those two melds when
  layed on the table no one should be able to lay cards on those".
- **D: the deal moves one seat after every round (R12, already the rule).** The
  server re-dealt with the same dealer; fixed in `maybeRedeal`.
- **D: cleanup by input, not by polling.** An open tab polls forever, so tables,
  held rematches and lobby names lingered. Rooms now also go after 30 min with no
  tap, key or seat action (`INPUT_IDLE_MS`); a held rematch after `ROOM_IDLE_MS`
  with no input. Lobby system lines about rooms that are gone, system lines older
  than 2 h and any lobby line older than 24 h are pruned.
- **D: lobby users with no input for 30 min are removed**, and told so (back to the
  start screen). A player seated in a running match is never removed.
- **D: blue felt; scores as bold black numbers on a white badge** (scoreboard, game
  over, lobby match cards).
- **D: each device keeps its own language across a reload** (localStorage).
- **D: "room code" stays in the lobby, join box and waiting room.** In game the tag
  reads "Room: X" / "Sala: X". Joining is unchanged.
- **D: optional voice-call link.** The host pastes it in the waiting room ("Voice
  chat link (optional)" / "Enlace de llamada (opcional)"); in game every player gets
  "Join voice call" / "Unirse a la llamada" (new tab). Server accepts only https
  links to call.whatsapp.com, chat.whatsapp.com or facetime.apple.com, max 300
  characters (`src/voice-link.js`); the button shows the domain.
- **D: the closer's turn ends with their melds (R44).** *Reason:* Dannel: "once this
  step of laying down melds is done, the turn should pass to the next player without
  the closer having to do anything else". The closer used to land on a lay-off turn
  with "Ready — score my hand" / "Not yet" (his iPad screenshot, room WAKE). Their
  last word on the wrap (R29) is now played for them.
- **D: default closing discard = highest leftover that still closes.** *Reason:*
  Dannel's hand 6‑6‑6, 4‑4‑4, 7, 1 must throw the 7. Nothing chose the discard
  before: the player had to tap exactly one card and nothing showed which.
- **D: "Closing…" / "Cerrando…" pulsing gold badge** on the seat of a player in close
  mode, for everyone (bots in the replay too). **D: −10-locked melds get a red edge
  and glow** as well as the 🔒.
- **D: "Script error." is not ours.** Safari reports any error from another origin's
  script (extensions, injected code) that way; the page loads only `/app.js`, so the
  on-screen error line now shows only our own errors, with file:line.

## Bugs fixed (selected, with root causes)

| When | Bug | Root cause → fix |
|---|---|---|
| Aug 2 | Couldn't discard a card just picked up | Invented Gin Rummy rule → removed |
| Aug 2 | No dealer, seat 0 always first | Rule never asked → dealer/rotation modelled |
| Aug 2 | CLI stopped silently when scripted | `readline` on piped stdin → buffered reader shim |
| Aug 2 | Two "failing" lay-off tests | Tests hard-coded meld index 0 → `findMeld` by content |
| Aug 5 | False-close `revealedBy` wrong seat | Computed after turn advance → capture closer first |
| Aug 15 | Close UI never appeared | Options enumerated on 8 held cards → 7 kept cards |
| Aug 15 | 7-human match deadlock in lay-off | `isYourTurn` ignored the lay-off phase → OR in the phase turn |
| Aug 15 | Lay-off board blank | layoff view lacked `phase` |
| Aug 15 | Server crash on double-click | Guard returned `sendJson()`'s `undefined` → truthy error marker |
| Aug 15 | Share links said localhost | Railway port fallback → `publicBase(req)` |
| Aug 15 | Solo with 0 bots crashed | <2 players → clamp to ≥1 bot |
| Aug 17 | Lobby stayed English in Spanish | `applyLang()` only did in-game labels |
| Aug 18 | "Two of me" in a room | Seat dedupe by name → by lobbyToken |
| Aug 18 | Red dot never shown | `connected` always true → derived from `lastSeen` |
| Aug 16 | Every poll threw | Called `goToLobby()` before defining it |
| Aug 20 | Kick shown in bot games | Scoreboard lacked `isBot` |
| Aug 20 | Bot turn "hang" (180s timeout) | Called non-existent `cardRank` → `card.rank` |
| Aug 28 | Joiners saw blank waiting screen | `#room-info` inside hidden `#create-pane` → sibling |
| Aug 31 | "Close still broken" after deploys | Assets cached without `Cache-Control` → no-store headers (`5fd037d`) |
| Aug 31 | Lay-off "stuck" in stress test | Harness `break` bug, not the game |
| Sep 3 | `hintEl is not defined` on every render | Orphaned reference after a refactor (`d65289d`) |
| Sep 3 | Match restarted after first close | `room.pending` not cleared on start |
| Sep 3 | DIAG text visible in production | Temp diagnostic committed (`df59cef`) → removed |
| Sep 8 | Start button double-fired | Handler bound repeatedly → wired once |
| Sep 12 | `.jpg` served as text/plain | MIME map lacked `.jpg` |
| Sep 11 | Room code vanished | `applyLang()` overwrote it (`0435caa`) |
| Sep 11 | Black page / bounced to empty lobby | Scoreboard missing `id`; `seat: i` vs `p.seat`; pre-start `serialize` shape (`a968510`) |
| Sep 11 | Room never "started" | `startPendingMatch` didn't set `started` |
| Sep 12 | Black screen after countdown | State destructured before auto-start; first poll displaced host; `show()` hid `#game` (`370e3e6`) |
| Sep 12 | Client wild/value rules could drift | Two inline definitions → one + drift test |
| Sep 12 | Closer/others lost points in lay-off | Single pass → rotation with wrap + Not yet (`c314ca9`) |
| Sep 12 | Rematch join failed | Token bug (`c678ac5`) |
| Sep 12 | Dead "Join a room instead" button | Removed (`b59e247`) |

## Lessons learned

1. **Every rule must trace to Dannel's words.** Invented rules pass their own tests.
   Familiarity with neighbouring games is the hazard.
2. **Ask with a concrete example and numbers.** Abstract questions ("2 jokers or
   none?") wasted round trips.
3. **The newest instruction wins,** and so does the latest voice correction mid-build.
   Track reversals explicitly; this project had several (lay-off order, share links,
   lone-host bots, discard pile, card back, away handling).
4. **Separate server from client first.** Curl `/api/state` with the real seat. If the
   data is right, check the shipped bytes, then the cache, and only then client code.
5. **A stale browser cache was the default culprit** for "still broken after deploy".
6. **Suspect the test harness** before declaring an engine bug.
7. **Silent hangs are usually uncaught throws** in server-side bot or route code.
8. **Two `serialize` branches:** update both. Destructure after the auto-start.
9. **Remove all diagnostics and throwaway scripts** before committing.
10. **Audits are read-only.** Don't change behaviour under an "audit" label.
11. **Don't build ahead of promised data,** and keep cancelled features cancelled.
12. **Verify deploys by hash, not by a 200.** Say what you verified and what Dannel
    should eyeball.
13. **Never paste standalone CSS or JS blindly.** Port the intent and check its side
    effects (the `position:absolute` hand collapse).
14. **Credentials: keep tokens out of remotes, chats and logs.** Have a working push
    method (SSH) set up *before* it's needed. The Sep 14 push failed at the finish
    line.

### Sun Nov 8, 2026: no close over 100 (R46); all-bust fallback withdrawn
- **D: R46.** A leftover close is legal only if total + leftover ≤ 100; clean −10 and
  Chinchon stay legal on 100. *Reason:* Dannel, after seeing everyone could bust in
  one round when a closer on 96–100 kept a small leftover.
- **Withdrawn: "if everyone busts in the same round, the lowest total wins".** Dannel
  asked to "clean it" once R46 made it impossible; removed from `src/match.js`.
  The soak test now deals only to seats still in and passes totals, like the server.

### Thu Nov 12, 2026: R23 two 1 de Oros in a Chinchon, engine aligned
- **D: reconfirmed R23.** A Chinchon may contain both 1 de Oros cards as long as one
  plays as itself (the natural 1 in the run) and only the other is wild; a Chinchon
  may never use two wilds. *Reason:* Dannel, Nov 12: "as long as one is as itself,
  chinchón can't do 2 wilds." The Aug 16 ruling already said this; the engine had
  still rejected the hand (open question Q3).
- **Code:** `isValidRun` now treats one 1 de Oros as the natural 1 when the run
  occupies the 1 slot, so two 1 de Oros are legal in an Oros run with a single gap;
  a run that needs two substitute wilds is still rejected. Lay-off uses the same
  validator. *Status:* In code in `ddb38bb` on branch `r23-nov12` (not deployed). Tests:
  `test/r23-chinchon-wilds-nov12.test.js`.

### Sun Nov 29, 2026: crash rejoin and the stand-in bot
- **D: a crashed player gets their same seat and hand back.** Same device: automatic, no
  prompts. Another device: room code + the same name, only if that seat has dropped (no poll
  for 20s); a live seat is refused. *Reason:* Dannel approved this design on Nov 29 ("Yes,
  build crash rejoin that way").
- **D: an away player's turn waits about 60s, then a stand-in bot plays it** (safe moves, same
  engine and rulings) until they return. This **supersedes Aug 20** ("don't skip the away
  player… dropped seats are never filled with bots") and the 8-minute auto-end whenever
  someone else is still at the table. "Continue" no longer makes a spectator; it starts the
  stand-in. *Confirmed* by Dannel on Nov 29 (he approved replacing the August rule).
- **D: a returning player is announced.** "NAME is back" / "NAME ha vuelto", a brief toast for
  everyone at the table, once per return (Dannel, Nov 29).
- **Code:** branch `crash-rejoin` (not deployed). Tests: `test/crash-rejoin-nov29.test.js`,
  `test/reconnect.test.js` (updated).

### Sun Nov 29, 2026: email sign-in, permanent names, XP and deck unlock levels
- **D: locked decks say when they unlock.** Not "Locked": "Unlocks at level 1" on stained glass and
  "Unlocks at level 3" on birra ("Se desbloquea en nivel N"). Dannel first said birra at level 2,
  then corrected it to **3** the same day. Classic is open to everyone (level 0). *Code:* one config
  `public/deck-levels.js`, used by `unlockedDecksFor` and the labels; `24b77ba` on `accounts-xp`.
- **D: optional accounts.** Sign-in by an emailed one-time code only, no passwords. Each person picks
  a unique display name that can never be changed (warning + confirm). One email = one name = one XP
  total, no transfers. Guests can still play, without XP.
- **D: XP.** Losing/finishing a game 100, a normal win 250, a Chinchon close 500 (the game ends and
  everyone else gets 100). A new level every 1,000 XP. Level unlocks feed the host's deck choice,
  which the whole table uses. *Later:* Classic amounts raised on Dec 20, 2026 (see that entry).
- **D: signed-in seat reclaim is by account**, not room code + name; guests keep the old path.
- **Confirmed by Dannel (Nov 29):** solo games vs bots earn XP; a guest cannot use a registered
  name. Kept as built: no XP in tutorials or for a game that ends with no winner (away auto-end).
- **D: bot names are reserved.** "No one can choose those names. Only the bots can be named like
  that" (Dannel). No guest or account may use any bot's name, with or without "Bot"/".Bot", any case
  or accents: Sunilde, Grisel, Flor, Clavillazo, Yoya, Ernesto, Barrabah, Tibursio, Chon, Matea.
- **D: names are plain letters and digits only** (A-Z, a-z, 0-9): no accents, dots, symbols, and
  **no spaces** (Grok Bot chose "no spaces" from the options allowed). Bots are exempt. One check
  (`src/player-names.js`) for guest names and account names; the name fields filter as you type.
- **Status:** In code on branch `accounts-xp` (`24b77ba`, `4bce4d4`, `1e7fab1`, `fc7e400`), **not
  deployed**. Tests: `test/deck-unlock-levels-nov29.test.js`, `test/player-names-nov29.test.js`, `test/accounts-engine-nov29.test.js`,
  `test/accounts-server-nov29.test.js`, `test/accounts-ui-nov29.test.js`. Before go-live: an email
  provider (see `rules/lobby-and-session.md` §7b).

### Fri Dec 4, 2026: R46 withdrawn; closes are not limited by score (R47)
- **Withdrawn: R46.** Dannel, on the in-game Closing rules saying you may "take your
  total over one hundred" and that "near one hundred, only a close with nothing left
  over is allowed": it is not "near" 100 that blocks a leftover close, and then, as
  the final ruling, **there is no restriction on closing based on score**. A player at
  100, or anywhere near it, may close with any legal leftover. If the leftover takes
  them over 100, they lose by ordinary scoring (out at 101 or more).
- **D: rules text.** Remove the "near/at one hundred, only a close with nothing left
  over" line from the Closing process entirely, and do not replace it with a closing
  note. The rules should simply state that a player who reaches 101 or more is out
  (already in Out and match / Salida y partida).
- **Code:** leftover-over-100 close checks removed from the engine and server. The
  Nov 8 all-bust fallback (lowest total wins if everyone is eliminated in the same
  round) is restored, because it is reachable again and R35 still requires one winner.
  Dannel approved the fallback and the deploy with "Test and push" on 4 Dec 2026
  at 12:37 AM PT. Deployed to `main` (`3d00838`) at 12:38:05 AM PT; Railway
  deployment `8280828545` succeeded at 12:38:38 AM PT. Tests: 545/545.

### Fri Dec 4, 2026: one Create room (R48), then the Up for a game table (R49)
- **D (R48): one Create room button.** Replaces Create public room and Create private room.
  Play solo is the only bot path; Create room is humans only, no lone-host bot fill, private
  visibility. *Code:* deployed 4 Dec 2026, 12:47 AM PT. Live on `main` as `cd019b8`
  (R48 change `99dd2b7`). Railway deployment `8281007748` succeeded at 12:48:16 AM PT.
  Tests: `test/create-room-single-dec4.test.js`. Details: `rules/lobby-and-session.md` section 3b.
- **D (R49): "Up for a game" / "Me apunto" table in the lobby.** Chosen over a hold-together
  button. One tap to join, one tap to leave, existing name only; first name hosts; cap 7; host
  Start needs 2+; deals straight away; table clears at once; one table at a time. *Code:*
  deployed 4 Dec 2026, 12:47 AM PT. Live on `main` as `cd019b8` (R49 change `5e7f373`).
  Railway deployment `8281007748` succeeded at 12:48:16 AM PT. Tests:
  `test/lobby-table-*-dec4.test.js`. Details: `rules/lobby-and-session.md` section 3b.
- **D (R49 look, later 4 Dec): the table must look like a table, not a second list of
  names beside Players here.** Lobby UI only: a small round felt with the in-game blue
  cloth and wooden rim, seats around the rim, host crown and Anfitrion/Host tag.
  Behaviour and server logic unchanged. *Code:* branch `lobby-table-look-dec4`.

### Fri Dec 11, 2026: coins are bought only (R51); levels status only, coin shop (R52)
- **D (R51): finished games give only XP, never coins,** for legal safety. No game-earning
  function or setting is built at all. The ledger keeps only bought, spent, refunded and adjust.
  Coins come from Stripe packs (200/$1.99, 500/$4.99, 1,000/$9.99), credited once from the
  verified webhook. No cash-out, selling or sending. Bought coins never expire. Unused bought
  coins are refundable within 14 days.
- **D (R52): levels become status only;** decks (500), backs (200), tables (200) and an
  optional theme pack (800) are bought with coins, shown with the real-money value. Free:
  Classic deck and Dos esquinas back. For coins: Stained Glass, Birra, Horizonte, a green felt
  table. Ownership is checked on the server, and choices are saved per account. No loot boxes,
  betting, prize pools or tournaments.
- **Defaults chosen by the build, for Dannel to confirm:** Negro and Rosa stay free; the blue
  table is free; no grandfathering; locked items say "Buy for 500 coins" / "Comprar por 500
  monedas"; the theme pack is Birra + Horizonte + green felt, priced at most the missing items.
- **Also on the branch:** Node 24 pinned; daily backups of coins.db and accounts.json (keep
  30); a corrupt accounts.json is kept and never overwritten.
- *Code:* branch `coins-phase1` (`1cc2a96`), **not merged, not deployed**. Tests: `npm test`
  704/704 on Dec 11, 2026. See `docs/COINS.md` and `rules/lobby-and-session.md` section 7c.

### Sun Dec 13, 2026: four lobby tables, auto-start and a lighter lobby poll (R50)
- **D (R50):** the lobby has four tables (7, 6, 5, 4 seats), one seat per player, each showing its total
  and dealing by itself when full; manual host Start (2+) kept. The lobby poll is cheaper (2s seated, 4s
  not seated, 10s hidden, "same" replies, names capped at 60). *Code:* **Deployed** 13 Dec 2026, 1:28 PM PT (America/Los_Angeles), on Dannel's "Push". Live on `main` as `53213e3` (fast-forward from `8771fdc`). Railway deployment `a217a6a8-3d9e-46c5-a4dc-587e486ee6b9` (divine-fascination / production) succeeded at 1:28:54 PM PT. Tests: 743/743 on the merged result; 0 active games at push time. Details: `rules/lobby-and-session.md` section 3c.

### Sun Dec 13, 2026: only Classic, Dos esquinas and the blue table are free (R53)
- **D (R53): "Everything will be to shop except the classic deck and dos esquinas card back"**, corrected the same evening: the blue table is also free. Negro and Rosa now cost 200 coins (backs price). The blue table stays the free default table. Status: in code on coins-with-lobby, not deployed. Test: test/free-items-dec13.test.js.

### Sun Dec 13, 2026: free live play is 2 players; Live Host unlock for 3 to 7 (R54)
- **D (R54):** without the one-time 500-coin unlock "Host live tables up to 7 players" (shop tab Live Host), a host's private rooms hold at most 2 and only the 2-seat lobby table is open. The lobby tables become 7, 6, 5 and 2 (amends R50's 4-seat table), then Dannel put the free table first: 2, 7, 6 and 5; the 7, 6 and 5 tables need the unlock. The 2-seat table deals itself on its 2nd seat like the others. First set at 3 free (unlock 4 to 7) and changed to 2 the same evening. Coins off: nothing gated. Status: in code on coins-with-lobby, not deployed. Test: test/live-host-dec13.test.js.

### Sun Dec 13, 2026: locked decks only in the shop; 4-card deck preview (R55)
- **D (R55):** "Locked decks can show in the shop just shop-able, a hover over should bring 4 cards sample with joker, another 1, a 7 and a king." The shop is the one place to use and buy decks, backs and tables; no deck list exists elsewhere. Every shop deck (owned or locked) shows a preview of 1 de Oros (the joker/wild), 1 de Bastos, 7 de Copas and 12 de Espadas in its own art, on hover, keyboard focus or tap. Status: in code on coins-with-lobby, not deployed. Test: test/deck-preview-dec13.test.js.

### Sun Dec 13, 2026: the buyer covers the payment processing fee on refunds (R56)
- **D (R56):** "Make the percentage of the refund to be cover by the guest and put it in the policy." Refunds of unused coins within 14 days are reduced by the unused share of Stripe's fee (2.9% + 30 cents per purchase). Status: in code on coins-with-lobby, not deployed. Test: test/coins-refund-fee-dec13.test.js. The policy drafts in /workspace/chinchon-legal are updated to match (drafts only). Its partial-refund part was superseded by R57 the same evening.

### Sun Dec 13, 2026: a coin pack is refundable only if wholly unused; no partial refunds (R57)
- **D (R57):** "Put that the coins are refundable if the pack the shop is wholly unused, no partial refunds." Within 14 days, a pack can be refunded only if none of its coins have been used; the refund is the price minus the processing fee (R56). Partial refunds of unused coins are removed. Spending uses the oldest pack first, so a newer pack can still be wholly unused. Status: in code on coins-with-lobby, not deployed. Test: test/coins-whole-pack-refund-dec13.test.js. The policy drafts in /workspace/chinchon-legal are updated to match (drafts only).

### Sun Dec 13, 2026: new shop prices; no bundles for now (R58)
- **D (R58, 9:52 PM PT):** "All decks 200 all card back 100 / Table cloth 50 coins _ no bundles for now". Every deck 200 coins, every card back 100, every table cloth 50; the Birra theme pack is off sale and the Bundles tab hidden. Free items (R53) and the Live Host unlock (500, R54) unchanged. Earlier bundle buyers keep their items. Supersedes the R52 shop prices and the 200 backs price in R53. The $7.99 yearly pass ("access to all features published except tournament entries") was pending at this point; built later as R59. Status: in code on coins-with-lobby, not on main, not deployed. Test: test/repricing-r58-dec13.test.js.

### Sun Dec 13, 2026: yearly All-access pass, auto-renews until cancelled (R59)
- **D (R59):** "access to all features published except tournaments entries USD 7.99 a year"; renewal: "Auto-renew yearly until cancelled". "All-access pass" / "Pase de acceso total", USD 7.99 a year, Stripe subscription, sandbox only. While active: every published deck, card back, table and the Live Host unlock; tournament entries excluded. Cancel in Stripe's billing portal; access until the paid period ends; after it lapses only items bought with coins remain. Shop tab Pass / Pase after Live Host. Status: in code on coins-with-lobby, not on main, not deployed. Tests: test/pass-entitlement-r59-dec13.test.js, test/pass-r59-dec13.test.js.

### Sun Dec 13, 2026: 200 welcome coins for new sign-up accounts (R60)
- **D (R60, 10:07 PM PT):** "start every sign up account with a 200 coin in their account, the free 200 cannot be used towards tournaments"; confirmed "one name one email one bonus". 200 welcome coins once per normalised email, forever (no re-grant after casing changes or account deletion and re-creation); no backfill; nothing granted while coins are off. Distinct ledger kind bonus, non-refundable. Shop spending: welcome, then adjust, then oldest paid pack. Tournament spend hook never uses welcome coins. Note by the coin button and in the Coins tab. Status: in code on coins-with-lobby, not on main, not deployed. Possible renumbering if guest names take R60.

### Sun Dec 13, 2026: coins not transferable; after 14 days non-refundable (R61)
- **D (R61):** "coins are not transferable and after 14 days non refundable". No transfer path existed; regression tests added. The 14-day limit was already in place and tested. Shop rules text adds the no-transfer line in EN and ES. Status: in code on coins-with-lobby, not on main, not deployed.

### Sun Dec 13, 2026: All-access pass price USD 8.99 a year (price change to R59)
- **D:** the all-access pass ("Pase de acceso total") goes from $7.99 to $8.99 a year (899 cents). Inline Checkout price, Pass tab text and tests updated. A Stripe Price set in `CHINCHON_STRIPE_PASS_PRICE_ID` overrides the inline price. Status: in code on coins-with-lobby, not on main, not deployed.

- **D (R58, 9:52 PM PT):** "All decks 200 all card back 100 / Table cloth 50 coins _ no bundles for now". Every deck 200 coins, every card back 100, every table cloth 50; the Birra theme pack is off sale and the Bundles tab hidden. Free items (R53) and the Live Host unlock (500, R54) unchanged. Earlier bundle buyers keep their items. Supersedes the R52 shop prices and the 200 backs price in R53. The $7.99 yearly pass ("access to all features published except tournament entries") is pending; not built in this change. Status: in code on coins-with-lobby, not on main, not deployed. Test: test/repricing-r58-dec13.test.js.

### Sun Dec 13, 2026: guests shown as "Guest <name>" / "Invitado <name>"; new name characters; final-name preview; one name, one email (R62)
- **D (R62):** "make people who dont sign up to accrue xp for their user to start with the word Guest to whatever name they choose in the landing page". A player who is not signed in is shown to others as "Guest <name>" in English and "Invitado <name>" in Spanish, in each viewer's UI language: lobby list, lobby tables, waiting-room seats and join notices, table seats, scoreboard, score sheet, round reveal, chat (lobby and table), results, turn and waiting banners, false-close and back notices. The server stores the raw name and sends a guest flag; the prefix is never stored. Signed-in players have no prefix; a guest who signs in (same lobby entry or seat, same name as the locked account name) loses it. Bots keep their names.
- **Fake prefix:** a leading "Guest" / "Invitado" word (any case, accents ignored) is removed from a newly typed name, repeatedly; "Guesty" stays.
- **"no special characters allowed":** a newly typed name (guest names and new account names at sign-up) may use letters A-Z / a-z, n-tilde, digits 0-9 and single spaces (trimmed, repeats collapsed). Accented vowels and u-umlaut become plain letters. Anything else is refused: "Use only letters, numbers and spaces." / "Usa solo letras, numeros y espacios." 3-14 characters after cleaning. Replaces the Nov 29 "no spaces, no accents" rule for new names.
- **"show them the final name before they continue with their selected user":** the landing page shows a live preview "You will appear as: Guest <name>" / "Apareceras como: Invitado <name>" and requires Continue / Edit (Continuar / Editar) before entering; a refused name shows the error and Continue stays disabled. Sign-up shows the cleaned new name with Continue / Edit. **Especially when signing in:** an existing account sees "You will appear as: <locked name>" with Continue only, and cannot reach the lobby until Continue is pressed (also on the landing page for a signed-in player). The preview uses the same module as the server (public/player-names.js).
- **"one name one email one bonus":** a registered name is locked to its email, never altered, re-validated or migrated; there is no rename path (POST /api/auth/name refuses an account that already has a name; no other rename route exists), and one name cannot be claimed by another email.
- Status: in code on branch guest-prefix, not merged, not deployed. Numbered R62 because R59-R61 were taken on origin/coins-phase1; may need renumbering at merge. Test: test/guest-prefix-r62-dec13.test.js.

### Sun Dec 13, 2026: no harassment; accounts can be suspended (R63)
- **D (R63):** "no harrasment policy and we reserve the right to suspend any account that delinquents, or bots or abuse other user", then "yes" to building an admin ban. Admin-only suspension by email (reason, start, optional end, set by admin); sign-in refused, sessions ended, lobby and rooms left (a game under way treats the seat as a dropped player), no buying; coins, owned items and the locked name kept; message EN/ES; guests out of scope. Full text in `rules/house-rules.md` (R63).
- Status: in code on branch admin-ban (rebased on guest-prefix), not merged, not deployed. Numbered R63 after R62; may need renumbering at merge. Tests: test/suspensions-engine-dec13.test.js, test/suspensions-server-dec13.test.js, test/suspensions-ui-dec13.test.js.
- Same commit: sign-up help text now says "3 to 14 letters, numbers and single spaces" / "3 a 14 letras, numeros y espacios sencillos" (a leftover from R62).

### Mon Dec 14, 2026: Stripe is seller of record; packs are 200 and 600
- **D:** asked Stripe to be the seller of the coins and activated Stripe Managed Payments on the live account (Naipe noble). Code: `CHINCHON_STRIPE_MANAGED=on` sends `managed_payments[enabled]`, tax codes `txcd_10201003` (packs) and `txcd_10201004` (pass), API version 2025-03-31.basil for Checkout only. On staging only.
- **D:** "Do 600 coin 4.99 not the 1000". Packs are now 200 coins $1.99 and 600 coins $4.99; the 500 and 1,000 packs are gone (older entries above that name them are history). Live Stripe products: 200, 600 (renamed from 500, same $4.99 price) and the pass; the 1,000 product is archived. Refund for a whole unused $4.99 pack stays $4.55.

### Sat Dec 19, 2026: Classic, Minus 10, and Chinchon game modes (R64)
- **D:** add game modes Classic (current rules, default) and Minus 10. Minus 10: only a −10 close; a 7-card meld scores −10 and does not win the match; win at −50 or lower; out at +51 with no re-entry; Close is always available and a miss is a false close that exposes the hand for the rest of the round. Public lobby tables stay Classic. Empty stock still reshuffles (R16) so long Minus 10 rounds keep going.
- **D:** "If you don't close you're still allowed to lay your formed melds." After a Minus 10 −10 close, non-closers lay their formed melds and score only unmatched deadwood, not the whole 7-card hand.
- **D:** "People allowed to unload their melds formed not allowed to load other your loose cards." Then clarified: in Minus 10, non-closers lay their melds and **may** lay off loose cards onto other non-closers' melds, but **not** onto the −10 closer's melds (R42). In Chinchon mode, non-closers lay their melds and **no** lay-offs are allowed onto anyone. Classic lay-off is unchanged.
- **D:** add Chinchon mode. Only a 7-card Chinchon can close. Making a Chinchon scores **0** and does **not** win the match; others lay off as usual; +101 elimination; last player standing wins. Always-on Close, false-close exposure for the rest of the round, and R16 reshuffle match Minus 10.
- **D (later same day):** Chinchon mode elimination is **76**, not 101. At 75 or under you stay in; at 76 or higher you are out, no re-entry. If the last two active players both go out on the same round and are tied, they play one sudden-death tiebreaker round and whoever wins that round wins the match. Grey felt lettering: `Out +76` / `Sale +76`.
- **D:** Minus 10 grey felt lettering also names the lay-off rule: leftover cards may be laid off on melds, not on the closing −10. EN `Lay off on melds (not -10)`; ES `Pega en juegos (no en -10)`.
- **D:** "The second round button on chinchon mode is not necessary as people will lay and count." Chinchon mode lay-off is one round: lay melds and count. Classic and Minus 10 keep two rounds.
- **D:** "Have them in the shop as a pack for 300 coins." Minus 10 and Chinchon are one 300-coin Extras unlock (`game-modes`, EN `Extra Game Modes`, ES `Modos de Juego`). Classic stays free. The host needs the pack to create those rooms; joiners do not. Coins off: every mode is open.
- Status: in code on branch `cursor/game-modes-minus10-301a`, not merged, not deployed. Tests: `test/game-modes-minus10.test.js`, `test/game-modes-server-dec19.test.js`, `test/game-modes-ui-dec19.test.js`.

### Sun Dec 20, 2026: Classic XP raised to 250 / 500 / 1,000
- **D:** Classic finish / play the full match **250 XP** (was 100); Classic normal win **500 XP** (was 250); Classic Chinchon close that ends the match **1,000 XP** (was 500). Minus 10 and Chinchon stay 250 finish / 750 win. The table header XP-to-win label follows the same win amounts (`500 XP to win` / `500 XP por ganar` on Classic; `750 XP to win` / `750 XP por ganar` on Minus 10 and Chinchon). Source of truth: `src/xp.js`.

### Wed Dec 23, 2026: All-access pass price USD 6.99 a year (price change to R59)
- **D:** "Put the yearly pass at 6.99". The all-access pass ("Pase de acceso total") goes from $8.99 to $6.99 a year (699 cents). Inline Checkout price, Pass tab text, EN/ES billing and legal copy, and tests updated. A Stripe Price set in `CHINCHON_STRIPE_PASS_PRICE_ID` overrides the inline price. Status: in code on branch, not merged, not deployed. Tests: test/pass-price-dec23.test.js, test/pass-r59-dec13.test.js, test/pass-entitlement-r59-dec13.test.js, test/legal-seo-dec20.test.js.

### Fri Dec 25, 2026: Premier Pass is a one-time $8.99 lifetime payment
- **D:** "The coins can always be minted if revenue is needed." Premier Pass / Pase Premier switches from a $6.99 yearly subscription to a **$8.99 one-time lifetime payment**. Stripe Checkout uses `mode: 'payment'` and inline `unit_amount: 899`. A paid session grants permanent access. Player-facing yearly / annual / subscription copy is removed in EN and ES. Status: in code on branch, not merged, not deployed. Tests: test/pass-lifetime-dec25.test.js, test/pass-price-dec23.test.js, test/pass-r59-dec13.test.js.

### Sun Dec 27, 2026: Smoking Break 30-second turns, clock starts on your turn
- **D:** "Make the game mode smoking break to be 30 seconds turns and make the timer begin when it's actually my turn, I noticed it started running and the bots were playing, also make a chime sounds when my time is over, no need to chime for me when other people's time is over." Smoking Break / Pausa de Cigarro turn clock is **30 seconds** (was 15). The clock starts when it is that player's turn to act, after bot replay, deal/shuffle, and the pre-start countdown. Time-up chime plays only for the local player's own timeout. Tests: `test/smoking-break-clock-dec27.test.js`.

### Mon Dec 28, 2026: lone host at countdown expiry gets one bot (R65)
- **D (R65):** "Right now this mode if nobody joins after 60 seconds it sends me back to the lobby make it by default to assign me one bot and start the game if no player is available." When the R40 60s countdown ends with only the host seated, the server adds one Wanape.Bot (the free Play solo default bot) and starts the match in the room's chosen mode and deck. A human joining before expiry still plays humans-only. Host Start still needs two humans (R48). No lobby bounce. XP/coins stay the existing solo-vs-bot rules (mode XP for signed-in humans; no coins from games, R51). Waiting copy EN/ES tells the host a bot will join when the timer ends. Same waiting screen: reaction chips removed; duplicated top Copy / Share room buttons removed; Copy link + Share kept. *Code status:* in code on branch `cursor/waiting-bot-fill-69c5`, not merged, not deployed. Tests: `test/waiting-bot-fill-dec28.test.js`.

### Tue Dec 29, 2026: Smoking Break 17-second turns
- **D:** "Change the Smoking Break to be seventeen seconds." Smoking Break / Pausa de Cigarro turn clock is **17 seconds** (was 30). The clock still starts when it is that player's turn to act. Time-up chime, timeout auto-play, and bot turns are unchanged. Source of truth: `TURN_CLOCK_MS` / `TURN_SECONDS` in `src/game-modes.js`. Status: in code on branch, not merged, not deployed. Tests: `test/smoking-break-17s-dec29.test.js` and the Smoking Break clock/engine/server/UI tests.

### Tue Dec 29, 2026: drop three-minute match promises
- **D:** "Elly departs as fast three minute matches because they don't last three minutes, they can last longer." Player-facing copy no longer promises fast three-minute matches (EN/ES lobby explanations, Rules, `/rules`, homepage). Mode text now says 17-second turns and, where a pace note remains, fast-paced turns. Status: in code on branch, not merged, not deployed.

### Mon Dec 28, 2026: 2-player lay-off is one pass
- **D:** "Fix the game when 2 players the button for done wait for a second round is redundant. When 2 players only one round after closing is enough." When only 2 active players remain in the hand, the first Done counts and the lay-off ends (after the closer's last word if they hold a leftover). 3+ active players keep two rounds. Tests: `test/layoff-two-player-dec28.test.js`.
- **D:** "Why not make this board to say everything without having to scroll." Match over on a phone grows into the spare height under the table so standings, leftover rows, XP, and eliminated fit without an inner scrollbar. Tests: `test/match-over-fit-dec28.test.js`.

### Mon Dec 28, 2026: Stained Glass free and default; Classic deck named Doce; Birra removed
- **D (11:54–11:55 PM PT):** "Make stained glass free and the default". "Make the Classic deck now called Doce". "Both free". "Delete Birra deck".
- Stained Glass (`stained-glass`) is free for guests and accounts at any level, in solo and multiplayer, with no coin price, level lock, or Pass requirement. It is the default for new visitors, guests, new accounts, room creation, solo, and the server fallback when no or invalid deck is sent. A saved explicit deck choice is kept. Players who already bought Stained Glass keep it; the coin ledger is not refunded or rewritten. Buying Stained Glass is refused as a free item.
- The original emblem deck keeps internal id `classic` so saved preferences, rooms, backups and tests stay compatible. Players see **Doce** in English and Spanish. Doce stays free. Classic Mode / Modo Clásico is unchanged.
- Birra is removed from the shop, pickers, catalog and card art. New choices of `birra` are refused. Saved preferences, rooms, backups and requests that still say `birra` fall back to Stained Glass. Past Birra coin-ledger rows are kept; a buyer who wants coins back needs a manual admin refund.
- Hispania and Americana stay 200 coins. Tests: `test/decks-free-doce-birra-dec28.test.js`.

### Tue Dec 29, 2026: rematch wait is 15 seconds (R66)
- **D (R66):** "when the game ends to play another round, it waits for 90 seconds. That's a long wait. Make it like 15 seconds." After a match ends, Play again / rematch opens a **15-second** pending window (`REMATCH_COUNTDOWN_MS` in `server.js`; was 90s). Solo and multi share this timer. The client countdown follows `pending.secondsLeft` from the server. Hold still pauses; resume starts a fresh 15s. No start-now. Leave, lobby join, crash-rejoin, and bots unchanged. Scores, coins, and XP still settle at game over, before the countdown. R40 pre-start stays 60s. Between-hands Next round (R45) is a separate pause, not this timer. Status: in code on branch, not merged, not deployed. Test: `test/countdown.test.js`.

### Tue Dec 29, 2026: Smoking Break timeout must not throw a wild; legal close auto-closes (R67)
- Production room PUMP, Smoking Break: seat 0 drew the wild `1-Oros-0` and was arranging a close when the discard clock expired. `timeoutDiscardChoice` threw `lastDrawn` (the wild); the next bot took it.
- **R67:** timeout discard never throws a wild unless every card in hand is wild. Prefer the discard that leaves the lowest leftover; tie-break to the last-drawn non-wild, then highest value. If the 8-card hand can legally close for the room mode (including R47 and Minus 10 / Chinchon / One Killer Round gates), timeout auto-closes with the engine's best legal close and never false-closes. Close-intent (`Closing…`) gets one extra turn-length at first expiry; Discard & close arrange stays off the clock. Draw-phase timeout is unchanged. Modes without a turn clock are unaffected.
- Status: in code on branch `cursor/smoking-break-timeout-close-2858`, not merged, not deployed. Tests: `test/smoking-break-timeout-close-dec29.test.js`.

### Tue Dec 29, 2026: rematch keeps rotating who starts (R12)
- **D:** "While playing Smoking Break I was always the first. It never switched to alternate the person who was the hand." Room PUMP, seat 0 + 3 bots.
- Within a match, `maybeRedeal` already called `startNextRound`, so the dealer and mano moved one active seat each round in Classic, Minus 10, Chinchon, One Killer Round, and Smoking Break. Eliminated seats were skipped. The Smoking Break turn clock did not reset the dealer.
- The 15s rematch path (`startPendingMatch`) always called `startRound()` with no dealer. Default dealer is the last seat, so seat 0 led every new game. One Killer Round is a single round, so that rematch reset was the only deal those tables ever saw.
- Fix: rematch deals with `startMatchRound`, which continues R12 from the previous match's last dealer. A brand-new table still starts with seat 0. No new numbered ruling. Tests: `test/dealer-rotation-modes-dec29.test.js`.

### Fri Jan 1, 2027: level badge colour bands are 25 levels each
- **D:** **0** transparent outline-only (#149); **1-24** green (Bastos); **25-49** red (Copas); **50-74** blue (Espadas); **75-99** gold (Oros); **100+** black Chinchon badge with gold rim. Each colour keeps its existing Version 2 fill and rim/double-line/dots. Golden Crown, silver, and bronze badges are unchanged.
- Previous bands were 0-9 green, 10-24 red, 25-49 blue, 50-99 gold, 100+ black.
- *Code status:* in code on branch `cursor/level-badge-bands-25-ab2a`, not merged, not deployed. Source of truth: `levelBadgeBand` in `public/app.js`. Tests: `test/level-badges-dec27.test.js`. Full `npm test` on Node 24: 1614 pass, 0 fail.

### Fri Jan 1, 2027: Golden Crown board empty state, prize line, and launch line
- **D:** "On the crown board delete no monthly xp yet." When nobody has monthly XP, the lobby card and board show no empty-state line. Title, Player of the Month, launch, and prize lines stay.
- **D:** "make the award line more visible, perhaps outline the font black." The prize line (`1st place wins {n} XP` / `El 1.º gana {n} XP`) stays gold (`#F4BE37`) with a black outline on both the lobby card and the board.
- **D:** "delete from January's games." Launch line is now `First crown awarded the first week of February.` / `La primera corona se entrega la primera semana de febrero.` Counting still starts in `2027-01`.
- *Code status:* in code on branch `cursor/level-badge-bands-25-ab2a`, not merged, not deployed. Tests: `test/player-of-month-server-jan1.test.js`. Full `npm test` on Node 24: 1614 pass, 0 fail.

### Sat Jan 2, 2027: Chin-Poquer uses 5-card hands
- **D:** Chin-Poquer uses 5-card hands (test build only, not live).
- After playtesting both sizes on 1 Jan 2027, 5 cards is the only Chin-Poquer hand size. Classic and the other modes stay on 7 cards. Draft PR #125 only; not merged, not live.
