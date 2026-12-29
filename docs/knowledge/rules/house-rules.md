# Chinchon: Dannel's family house rules (authoritative)

This is the **family's own variant**. It differs from the rules you'll find online, so
**do not fill gaps from "standard" Chinchon, Gin Rummy or Rummy**. One earlier build
did that (it imported a Gin Rummy discard restriction) and it shipped with a passing
test that asserted the wrong behaviour.

**Sources, merged here:**
- The confirmed ruleset Hermes kept (`chinchon-ruleset.md`, Aug–Sep 2026).
- The rule shorthand in Hermes' `MEMORY.md` and `USER.md`.
- Older memory snapshots and pending memory notes.
- Dannel's own words in the chat history (the transcripts, kept in a separate private
  repo, danneldawson/chinchon-transcripts).
- Dannel's rulings of Oct 2, 2026 (R37–R40).
- Dannel's ruling of Oct 29, 2026 (R41).
- Dannel's rulings of Nov 3, 2026 (R42, R43).
- Dannel's ruling of Dec 4, 2026 (R47; R46 withdrawn).
- Dannel's rulings of Dec 4, 2026 (R48, R49).
- Dannel's ruling of Dec 13, 2026 (R50, amends R49).
- Dannel's coin rulings of Dec 11 and 13, 2026 (R51, R52, R53; first numbered R50 to R52 on the coins branch).
- Dannel's ruling of Dec 13, 2026 (R54, live host limit; amends R50's 4-seat table to 2).
- Dannel's ruling of Dec 13, 2026 (R55, locked decks only in the shop; 4-card deck preview).
- Dannel's refund rulings of Dec 13, 2026 (R56, buyer covers the processing fee; R57, whole unused packs only, no partial refunds).
- Dannel's shop pricing ruling of Dec 13, 2026 (R58, decks 200, backs 100, tables 50, no bundles).
- Dannel's yearly pass ruling of Dec 13, 2026 (R59, All-access pass, USD 7.99 a year, auto-renews until cancelled).
- Dannel's yearly pass price of Dec 23, 2026 (All-access pass, USD 6.99 a year; price change to R59).
- Dannel's Premier Pass ruling of Dec 25, 2026 (one-time USD 8.99 lifetime payment; replaces the yearly subscription).
- Dannel's sign-up ruling of Dec 13, 2026 (R60, 200 welcome coins for every new account, not for tournaments).
- Dannel's ruling of Dec 13, 2026 (R61, coins are not transferable; after 14 days non-refundable).
- Dannel's game-mode ruling of Dec 19, 2026 (R64, Classic and Minus 10).
- Dannel's rematch-wait ruling of Dec 29, 2026 (R66, 15 seconds).
- Dannel's Smoking Break clock ruling of Dec 29, 2026 (17-second turns).

**When sources disagree,** the newest statement from Dannel wins, and the disagreement
is listed under [Open questions & resolved conflicts](#open-questions--resolved-conflicts).

**Oct 2, 2026 rulings.** Dannel settled four questions that were open here (run wrap,
wild value, lay-off timer, pre-start countdown). They are rules **R37–R40**. All four
are in the code now (checked Oct 8, 2026): R37 and R38 landed in `d8cc416`, R40 in
`6ef221e`, and R39 always matched.

**Oct 8, 2026: card-based close.** The closer now lays out their own melds instead
of picking from a list of decompositions; see R21, R22 and R24 below.

**Where the code lives:** `src/` in the repo is the implementation. If the code and this
file disagree, **ask Dannel** rather than "fixing" either one quietly.

> Notation: *1 de Oros* = the ace of coins. *Meld* = a combination (set or run).
> *Deadwood* / *leftover* = cards not in a meld. In the Spanish UI the deadwood label
> is **"sobrante"**.

---

## Quick reference

| Topic | Rule |
|---|---|
| Deck | 2 × 40-card Spanish decks = **80 cards**; ranks 1–7, 10, 11, 12 (no 8/9); every card exists twice |
| Wild | **1 de Oros** (an existing card, so there are exactly **2 wilds**); max **one wild per meld** |
| Values | 1–7 = face value; 10/11/12 = **10**; 1 de Oros (wild) = **0** (R38) |
| Set | 3+ of the same rank; duplicate suits allowed |
| Run | 3+ of the same suit in sequence; **7 → 10 is consecutive** (7‑10‑11‑12); runs may go **12 → 1** (11‑12‑1) **and no further**: 12‑1‑2 is not a run (R37, R43) |
| Players | **2–7**; hands hidden until someone closes |
| Turn | draw 1 (stock or face-up discard) → discard 1; a card just taken from the discard may be thrown straight back |
| Close: clean | two melds using all 7 kept cards (4+3) → closer scores **−10**; nobody may lay off onto those two melds (R42) |
| Close: leftover | 3+3 (or one 6-card meld) + one leftover card worth **≤5** → closer scores that card's value (R47: your score does not block the close) |
| Can't close | leftover worth 6+, or more than one leftover |
| Chinchon | all 7 cards in **one** meld → **wins the whole match on the spot**, no lay-off |
| False close | nobody scores, round doesn't advance, closer's hand is exposed, play continues |
| Lay-off | rotation that starts with the closer's melds and goes round the table **twice** when 3+ players are still in the hand (Dec 15); a **2-player hand** (including a 3- or 4-player match reduced to 2 active seats) takes **one** pass after the close (Dec 28); the next player acts first; laying the close is the closer's first turn; each player is counted when their last turn ends, at once with an empty hand; no **Not yet** button; **no timer**, nudge or timeout (R39) |
| Elimination | **≥101 is out for good** (100 survives); no buy-back |
| Score floor | totals never go below **−50** |
| Winner | last player standing (or a chinchon); exactly one winner |
| Pre-start countdown | **60 s** before a game starts (R40) |
| Game modes | **Classic** (default), **Minus 10**, and **Chinchon** (R64). Public lobby tables stay Classic. **Smoking Break** / **Pausa de Cigarro**: Classic rules, out at 51, **17-second** turn clock that starts when it is your turn |

---

## The rules (numbered)

### A. Deck and cards

**R1. Two decks.** Two 40-card Spanish decks are shuffled together into one **80-card**
deck.

**R2. Ranks and suits.**
- Ranks are **1, 2, 3, 4, 5, 6, 7, 10, 11, 12**. There are **no 8s or 9s**.
- Suits are **Oros, Copas, Espadas, Bastos**.
- **Every card exists exactly twice**, once per deck. Holding two identical cards
  (two 5 de Copas, say) is legal.

**R3. The wild is the 1 de Oros.**
- It is *not* an extra card; it's one of the existing 40 in each deck. So there are
  **exactly two wilds** in play, and one lucky player can hold both.
- The other three 1s (Copas, Espadas, Bastos) are ordinary cards.

**R4. What the wild can do.** It can stand in for any card in a set or a run. It can
also be played as itself, a natural 1 de Oros (for example in 1‑2‑3 de Oros).

**R5. One wild per meld.**
- A meld may contain **at most one wild** (one card standing in for something else).
  Never two substitute wilds, not even to win with a chinchon.
- A 1 de Oros played as itself, the natural 1 in an Oros run, is not a wild for this
  cap, so both 1 de Oros may sit in the same Oros run when only one of them is
  substituting (R4, R23).
- Both wilds can still be used in the same hand if they sit in **separate** melds.
- The cap is enforced during the lay-off too, so you can't attach a substitute wild
  to a meld that already has one.

**R6. Card values (for deadwood and leftovers).**

| Card | Points |
|---|---|
| 1–7 | face value |
| 10, 11, 12 | 10 each, any suit |
| 1 de Oros (wild) | **0** (R38, Oct 2, 2026) |

Dannel's reasoning on the wild: it "can never not be placed", because when someone
closes there is always a meld on the table to drop it onto. On Oct 2, 2026 he ruled it
is worth **0** for that reason: it can sit with any other card at the table (R38).

### B. Melds

**R7. Set.** Three or more cards of the **same rank**. Because there are two decks,
**duplicate suits are allowed**: 5 de Copas + 5 de Copas + 5 de Espadas is a valid set.

**R8. Run.** Three or more cards of the **same suit in consecutive order**.
- Since 8 and 9 don't exist, **7 → 10 is consecutive**, so 6‑7‑10 and 7‑10‑11‑12 are
  valid runs.
- A run can't contain the same rank twice. If you hold the second deck's copy of a
  rank that's already in the run, that copy is blocked.
- A run with a real gap is invalid.
- A run **can go on from 12 to 1** (…11‑12‑1). Dannel ruled this on Oct 2, 2026
  (R37). The 1 then **ends** the run: 12‑1‑2 is not a run (R43, Nov 3, 2026). The
  engine (`isValidRun` in `src/melds.js`) and `scripts/cards-audit.js` follow both.

### C. Players and visibility

**R9. Player count.** 2 to 7 players. Seven players use 49 cards, which leaves 31 for
the stock.

**R10. Hidden hands.**
- Nobody sees anyone else's cards until someone closes.
- Melds are **not** laid on the table during normal play.
- This hidden information is the heart of the game: the closer is trying to catch
  everyone else holding high, unusable cards.

### D. Dealing and turns

**R11. Dealing.**
- The dealer deals **7 cards to each player**, one at a time, **clockwise starting with
  the player on their left**.
- The player on the dealer's left plays first, and the **dealer plays last**.

**R12. Rotation.** The deal moves **one seat to the left** after every round.
Eliminated players are skipped.
*Code status (Nov 3, 2026):* the engine had `nextDealer`, but the server re-dealt
every round with the **same** dealer, so the same seat always started (Dannel's
report, Nov 3). Fixed with `startNextRound` in `src/turn.js`; tests:
`test/dealer-rotation.test.js`.
*Code status (Dec 29, 2026):* within a match the deal already rotated in every
mode, including Smoking Break. A rematch still called `startRound()` with no
dealer, so seat 0 (often the host) led every new game. Rematch now uses
`startMatchRound`, which continues R12 from the previous match's last dealer.
Tests: `test/dealer-rotation-modes-dec29.test.js`.

**R13. The face-up card.**
- After the deal, one card is turned **face up** beside the stock to start the discard
  pile.
- The first player may take it on the very first turn.
- The discard pile never has fewer than one card.

**R14. A turn.**
- Draw **one** card, either from the stock or the top of the face-up discard pile.
- Then discard **one** card.
- You always end your turn holding seven cards.

**R15. No discard restriction.**
- A card you just took from the discard pile **may be discarded again on the same
  turn**. In Dannel's words: "if I pick one from the pile and it doesn't work, I can
  just drop it off."
- The drawn 8th card is always discardable, whether it came from the stock or the
  discard pile.
- Do **not** import the Gin Rummy restriction.

**R16. Empty stock.**
- When the stock runs out, flip the discard pile, **keep its top card face up**,
  reshuffle the rest into a new stock, and carry on.
- There's **no limit** on how many times this can happen.
- Running out of stock **never ends or scores a round**; only a close does.
- Dannel confirmed this on Aug 20: "when stock pile ends reshuffle the same pile and
  continue, that's the rule".
- The UI shows a short "Stock reshuffled" note.

### E. Closing a round

**R17. When you can close.**
- You close as part of your discard.
- The close is judged on the **7 cards you keep after discarding**, not on the 8 you
  hold during the discard step.

**R18. Clean close (−10).** If your 7 kept cards form **two melds with nothing left
over** (a 4 and a 3), you score **−10** for the round.

**R19. Close with a leftover.**
- **Shape:** two 3-card melds plus **one leftover card worth 5 or less**. You score
  that card's value.
- **6-card meld:** a single 6-card meld plus one leftover worth 5 or less is also
  legal. Dannel confirmed this on Sep 12, and a test pins it. In the family's words:
  "6 card meld is a legal close but normally people don't close but wait for the needed
  card to Chinchon and win the game."
- Don't "tidy" this into a two-melds-only rule. Re-confirmed Oct 29, 2026 as **R41**.
- Your running total does **not** block a leftover close (R47). If the leftover takes
  you to 101 or more, you are out by ordinary scoring (R33).

**R20. When you can't close.** A leftover worth **6 or more**, or **more than one**
leftover card, blocks the close completely.

**R21. The closer picks which melds to reveal.**
- Since Oct 8, 2026 (Dannel's design): you tap **Close**, put your own cards into
  melds face up on the felt, then pick the card to throw and **Discard & close**.
  The game never lists, suggests or auto-picks melds; it judges exactly what you laid
  out. (Before Oct 8 it listed every legal decomposition with its score.)
- Your score follows what you declared: a chinchon hand laid down as 4+3 is a −10
  close, not a chinchon (a chinchon is one declared 7-card group), and a leftover you
  chose to keep is what you pay.
- This is real strategy, not cosmetics: everyone else lays off onto the melds you
  reveal, so what you show (and what you hide) matters.

**R22. A mis-discard just continues the hand.**
- The **Close** button only appears when a close exists (a rules gate; it never says
  which melds), and you can still simply tap a card to discard and keep playing.
- If you throw a card that ruins your own close, the hand simply continues. Other
  players may not even notice.
- Dannel wants players to have this agency.

**R23. Chinchon.**
- All **7 cards in a single meld**: either a 7-card run in one suit, or 7 cards of the
  same rank.
- It **wins the entire match immediately**, whatever the scores. A player sitting on
  98 can still win this way.
- There is no lay-off.
- **One** substitute wild is allowed. A second 1 de Oros is allowed when it is being
  played as the **natural 1 de Oros** in the sequence, not as a wild. A Chinchon may
  never use two substitute wilds. From Dannel on Aug 16; reconfirmed Nov 12, 2026:
  "as long as one is as itself, chinchón can't do 2 wilds".
- *Code status:* In code in `ddb38bb` on branch `r23-nov12` (not deployed):
  `runAssignment` / `isValidRun` / `orderRun` (`src/melds.js`) treat one 1 de
  Oros as the natural 1 when the run occupies the 1 slot; `canAttach`
  (`src/layoff.js`) uses that same validator, so bots and humans follow one
  rule. Tests: `test/r23-chinchon-wilds-nov12.test.js`.

**R24. False close.**
- **What triggers it:** a player declares a close without actually having a valid game.
  Since Oct 8, 2026 that means the melds they laid out are not valid (a group that
  isn't a meld, two leftover cards, or a leftover worth 6+). There is no "rearrange
  and try again".
- **Scoring:** nobody scores, no points move, and the round counter doesn't advance.
- **Penalty:** the would-be closer's hand is **exposed** to the table, so everyone now
  knows what they hold.
- **Afterwards:** play continues from that state. In the game the shown hand stays
  up for everyone until that player's next discard (or the end of the round).

### F. Lay-off (after a valid close)

**R25. Only after a valid close.** The lay-off only happens after a real close. The
closer's chosen melds go **face-up on the table first**.

**R26. The lay-off is a rotation.**
- It **starts with the closer**, whose game is already face up, then goes round the
  table in turn order and **wraps around**.
- It ends only when **every active player has declared Ready**.
- Dannel described the order this way: "the person who close the game first with their
  closing game selection then everybody else."
- The order is there to keep things tidy so the close isn't chaos, not to hide
  anything.

**R27. What you can do on your lay-off turn.**
- Lay down your own valid melds, which then become available to everyone after you.
- Attach cards to **any** meld on the table, not just the closer's, **except** the
  closer's melds after a clean −10 close, which are locked (R42).
- **Nobody is trusted:** every play goes through the same validator as the closer's.
  You can't lay junk, you can't lay cards you don't hold, and a card that doesn't fit
  is rejected.

**R28. Two lay-off rounds (Dec 15, 2026, replaces "Not yet").** Dannel: "auto
rounds 2 after someone closes to make sure they put in other melds ... eliminate
the not yet button that can be confusing", "unless the computer knows we have
nothing in our hand then just counts points".
- The lay-off goes round the table twice. Laying the close is the closer's first
  turn, so the wrap is their last word (R29).
- One button ends your turn: "Done, one more round" on the first, "Ready, score
  my hand" on the second. You are counted when your second turn ends.
- An empty hand is counted at once, and laying your last card ends your turn
  by itself.
- The old Not yet call (older tabs) ends the turn the same way, so it cannot
  stall the round.
- **2-player hands (Dec 28, 2026).** Dannel: "when 2 players the button for
  done wait for a second round is redundant. When 2 players only one round
  after closing is enough." When only 2 active players remain in the hand
  (a 2-seat game, or a 3- or 4-player match after the others are out), there
  is no other opponent who can extend the table. One pass after the close is
  enough: the finish button is **Ready — score my hand** / **Listo — contadme**,
  and Done counts you at once. The closer still gets the last word (R29) if
  they hold a leftover. 3+ active players keep the two-round flow.

**R28 (until Dec 15, 2026). "Not yet" and "Ready".**
- Shedding is **never automatic**. You act, then you explicitly declare **Ready**
  ("count me").
- Whatever is still in your hand at that moment is what you pay.
- If you need a later chance (because a gap might open after others lay down), choose
  **Not yet**. You stay in the rotation, aren't counted yet, and can act again on the
  wrap.

**R29. The closer's last word.**
- On the wrap-around turn, the closer may shed the leftover card that didn't fit
  earlier.
- If they do, they score **0** for the round. A clean close stays −10.
- Worked example (Dannel, Sep 12, 3 players):
  1. The closer lays 5‑6‑7 de Oros and keeps the 3 de Oros as their leftover.
  2. Player 2 lays their game and attaches the 4 de Oros.
  3. Player 3 holds the *other* 4 de Oros (now a duplicate, so blocked) and a 2 de
     Oros. They choose **Not yet**.
  4. The rotation comes back to the closer, who sheds the 3 and scores 0.
  5. That 3 is what lets player 3 shed the 2 afterwards.
- A single pass would have cost the closer 3 points and player 3 their 2.

**R30. Lay-off is damage control.**
- The closer gains nothing from other players' lay-offs.
- **Only the closer can score −10.** Another player who empties their hand during the
  lay-off scores **0**.

### G. Scoring, elimination, winning

**R31. The computer keeps score.** Round scores are added to running totals. Dannel
was explicit: "I need the computer keeping the score for them."

**R32. Score floor.**
- Totals never drop below **−50**. Repeated clean closes stack until they hit −50.
- Going up isn't affected: −10 followed by +20 gives +10.
- An earlier "−15" figure was a misunderstanding, which Dannel confirmed on Aug 16.

**R33. Elimination.**
- A total of **101 or more** knocks you out **permanently**. Exactly 100 is still
  alive.
- There is **no buy-back** (no *recompra*, no re-entry).

**R34. Eliminated players.**
- They get **no cards**, **no turns**, take no part in the lay-off, score nothing more,
  and are skipped when the deal rotates.
- They only get dealt back in when a fresh match starts.
- The scoreboard still shows their final score.

**R35. Winning.**
- The **last player standing** wins, or whoever makes a chinchon.
- There is **exactly one winner**; second place is not "a winner".

**R36. Leaderboard at match end.**
- The winner is shown at the top with a 🏆 and their points.
- If they won with a chinchon, the word **"Chinchon"** is shown **instead of points**.
- Everyone else is ranked by **elimination order**: the last player eliminated sits just
  below the winner, and the first player eliminated is at the bottom.

### H. Rulings confirmed by Dannel on Oct 2, 2026

These were open questions until Oct 2, 2026 (see C12–C15 below). All four are
implemented (checked Oct 8, 2026).

**R37. Runs wrap from 12 to 1.** A run may continue from 12 round to 1, so …11‑12‑1
in one suit is consecutive (this is on top of the 7 → 10 bridge in R8). Dannel's
ruling. **Refined by R43 (Nov 3, 2026):** the 1 ends the run, so 12‑1‑2 is not a
run. *Code status:* implemented in `d8cc416` (`isValidRun` in `src/melds.js`; the
audit checks the wrap); the code allowed a full circle (12‑1‑2…) until R43.

**R38. The wild scores 0.** A 1 de Oros left in your hand counts **0** points, because
it can sit with any other card at the table. *Code status:* implemented in `d8cc416`
(`cardValue` in `src/cards.js` and its client mirror `window.__cardVal` score it 0).

**R39. No lay-off timer.** Slow players get **no nudge and no timeout** during the
lay-off; the table waits until they act, pass (**Not yet**) or declare **Ready**. The
YOUR TURN / WAITING FOR *name* marker shows who everyone is waiting on. Dannel's
ruling. *Code status:* matches current behaviour.

**R40. Pre-start countdown is 60 seconds.** A room's countdown before a game starts is
**60s**. Dannel's ruling (it restates the Aug 18 decision). Details of the room flow
are in `lobby-and-session.md` §3. *Code status:* implemented in `6ef221e`
(`PUBLIC_COUNTDOWN_MS` / `PRIVATE_HUMAN_COUNTDOWN_MS` = 60s in `server.js`; the
separate rematch window, `REMATCH_COUNTDOWN_MS`, is 15s as of R66, Dec 29, 2026).

### I. Ruling confirmed by Dannel on Oct 29, 2026

**R41. A 6-card meld closes as 3 + 3.** One 6-card meld (run or set) plus **one
leftover card worth 5 or less** is a valid close: the 6-card meld counts as two
3-card melds, so it scores exactly like any other 3 + 3 + leftover close (the
closer pays the leftover's value, or 0 if they shed it in the lay-off, R29).
Dannel's words, Oct 29, 2026: "of course, it would be silly since one more card would
be needed to win the game but yes that 6 card meld can close as split 3 and 3". This
restates R19. A 6-card run may use the wild (one per meld, R5); a 6-card set is
possible because two decks give 8 copies of each rank.
*Code status:* branch `close-6meld`. Every judge already accepted this hand. The same
work made `canClose` (bots and engine) agree with the Close button's check
(`allCloseSplits`) in every case: before, it missed rare closes whose least-deadwood
split was not itself a close (e.g. one 5-card meld with two low cards left, when a
3 + 3 + leftover close also existed). Tests: `test/close-6meld.test.js`.

### J. Rulings confirmed by Dannel on Nov 3, 2026

**R42. No lay-off onto a −10 close.** When the closer goes out clean (all 7 cards in
two melds, nothing left over, −10), those two melds are **locked**: during the
lay-off nobody may attach cards to them. Melds that other players lay down during the
lay-off stay open as usual (R27), and a close with a leftover is unchanged. Dannel's
words, Nov 3, 2026: "when you close for the -10 play, those two melds when layed on
the table no one should be able to lay cards on those".
*Code status:* In code on branch `fixes-nov3` (not deployed): `locked` per table meld
in `beginLayoff` / `attachCard` (`src/layoff-interactive.js`), the automatic resolver
(`src/layoff.js`), the bots (`findAttach` in `src/bot.js`), and the felt view (locked
melds show 🔒 and can't be tapped). Tests: `test/layoff-lock-r42.test.js`; four
lay-off tests that attached onto a −10 close now use a close with a leftover.

**R43. A run stops at the 1 after the 12 (refines R37).** A run may go 11‑12‑1 (and
10‑11‑12‑1 and so on), but nothing continues past that 1: 12‑1‑2 and 12‑1‑2‑3 are
**not** runs. Low runs that start at the 1 (1‑2‑3) are unchanged. A wild next to
12‑1 can play as the 11, never as the 2. Dannel's words, Nov 3, 2026: "it recognises
12-1-2 as a valid meld, it goes 11-12-1 and no further".
*Code status:* In code on branch `fixes-nov3` (not deployed): `runWindowStarts` /
`isValidRun` / `orderRun` in `src/melds.js` (used by the close check, lay-off and
bots), the bots' run-neighbour check in `src/bot.js`, and `scripts/cards-audit.js`.
Tests: `test/run-wrap-r43.test.js`; the R37 tests in `test/rulings-oct2.test.js`
that expected 12‑1‑2 to be a run were changed to this ruling.

**R44. The closer's turn ends with their melds (refines R26, R28, R29).** Once the
closer confirms their melds and their discard, the close is done and the lay-off
starts with the **next** player. The closer never presses Ready or Not yet and sees no
lay-off buttons, only "Waiting for others" / "Esperando a los demás". A clean −10
close is counted at once. With a leftover, the closer keeps their last word (R29):
when the rotation wraps back to them, the game sheds that leftover for them if it now
fits an open meld (scoring 0), otherwise counts it, and play moves on. The default
closing discard is the highest-value leftover that still leaves a legal close; a tap
on another card overrides it (Dannel's example: 6‑6‑6, 4‑4‑4, 7, 1 throws the 7 and
keeps the 1). Dannel's words, Nov 3, 2026: "once this step of laying down melds is
done, the turn should pass to the next player without the closer having to do
anything else" and "the buttons should clear while the next players lay their melds".
*Code status:* In code on branch `fixes-nov3` (not deployed): `openPastCloser` and
the closer's automatic last word in `advance` (`src/layoff-interactive.js`), called
from `beginLayoffForRoom` (`server.js`); `defaultCloseDiscard` (`src/scoring.js`),
the bots' tie-break in `closeOptions` (`src/turn.js`), and the marked default card in
close mode (`closeDiscardFor` in `public/app.js`). Tests:
`test/close-discard-nov3.test.js`, and the HTTP lay-off test in
`test/card-close.test.js`. *Open for Dannel:* whether the automatic last word should
always shed a fitting leftover (it can only lower the closer's score).

**Dec 9, 2026 change to R44 (Dannel).** "the game handling my leftover keeps me from
possibly putting it in another player's meld and get zero points, that's what the
not yet button is for to pass and wait for other melds to possibly lose my leftover".
A **human** closer with a leftover is no longer played for. The lay-off still opens
with the next player, and the closer presses nothing then. When the rotation wraps
back to them, they get **Lay**, **Ready** and **Not yet** like everyone else (R28,
R29), so they can wait for melds laid later and shed the leftover for 0. A clean −10
close is still counted at once, and bot closers (and stand-ins) keep the automatic
last word. *Code:* `openPastCloser(lo, { manualCloser })` in
`src/layoff-interactive.js`, set from `beginLayoffForRoom` in `server.js`. Tests:
`test/closer-not-yet-dec9.test.js`, plus the updated HTTP tests in
`test/card-close.test.js` and `test/gameover-table-nov3.test.js`.

**R45. The round pauses before the next deal (Nov 8, 2026).** Dannel: "I want to see
what the bots have". After the lay-off every meld (bots' too) stays on the felt, the
closer's leftover is shed onto any open meld that fits (R44, now replayed on the
table), and each seat's counted cards and points are shown face up. A player still
in the match taps **Next round** to deal on; a table with no such human deals on at
once. Code: `finishLayoff`/`continueRound`, `/api/next-round` (`server.js`).

**R46. No close that would take you over 100 (Nov 8, 2026). Withdrawn Dec 4, 2026.**
Dannel: "Make it a rule that you couldn't close with anything that will leave you a
card in your hand" (on 100). A leftover close was legal only when total plus leftover
was 100 or less; a clean −10 or a Chinchon stayed legal on 100. *Withdrawn Dec 4,
2026:* Dannel said there is no restriction on closing based on score. See **R47**.
The Nov 8 all-bust fallback ("lowest total wins" if everyone goes out in the same
round) had been removed as unreachable under this rule; it is restored under R47.

**R47. Closing is not limited by your score (Dec 4, 2026).** Dannel: a player at 100,
or anywhere near it, may close with any legal leftover they like. If that leftover
takes them over 100, they are eliminated by ordinary scoring (R33: 101 or more is
out; exactly 100 survives). The in-game Closing rules no longer say that only a
clean close is allowed near or at 100. *Code status:* deployed 4 Dec 2026, 12:38 AM PT (America/Los_Angeles). Live on
`main` as `3d00838` (rules change `045b923`). Railway deployment `8280828545`
(divine-fascination / production) succeeded at 12:38:38 AM PT. The leftover
over-100 check is removed from `allCloseSplits`, `judgeSplit` and
`validateDeclaredClose` (`src/scoring.js`); the server no longer refuses those
closes. Elimination is unchanged: `isEliminated` in `src/match.js` is still
`total >= 101`. Because a closer can now go out on their own close, the
previously withdrawn all-bust fallback is restored in `applyRound`: if nobody is
left standing, the lowest total wins (earlier seat on a tie), so the match still
has one winner (R35). Dannel approved that fallback with "Test and push" on
4 Dec 2026. Tests: `test/r47-close-not-limited-dec4.test.js`.


**R48. One Create room button; humans only (Dec 4, 2026).** Dannel: Play solo is the
only bot path. The Create public room and Create private room buttons are replaced by
a single **Create room** / **Crear sala**. A Create room game is humans only, there is
no lone-host bot fill, and the room uses private visibility (joined by code or room
link; the code is never published). The R40 60s countdown, Ready, and host Start
remain; Start needs two or more humans. The tutorial (learning) room still lets its
lone host start with bots. **Amended Dec 28, 2026 by R65:** if the countdown ends
with only the host seated, one default bot is added and the match starts; Start
itself still needs two humans. *Code status:* deployed 4 Dec 2026, 12:47 AM PT
(America/Los_Angeles). Live on `main` as `cd019b8` (R48 change `99dd2b7`). Railway
deployment `8281007748` (divine-fascination / production) succeeded at 12:48:16 AM PT.
Tests: `test/create-room-single-dec4.test.js`. Detail: `lobby-and-session.md` section 3b.

**R49. "Up for a game" / "Me apunto" lobby table (Dec 4, 2026).** A live sign-up
table on the main lobby, shown as a small round felt with seats around the rim (not
a second plain list of names next to Players here). One tap puts your existing name on the table (account name, or the
guest name already entered); one tap takes it off. Players never type a name here. The
first name is the host; if they leave, the next name becomes host. Up to 7 names (R9).
The host's Start needs at least two names, seats everyone in one humans-only multi
room, and deals straight away. The table clears the instant Start is pressed, so a
new group can sign up. One table at a time (amended by R50: four tables, auto-start). *Code status:* deployed 4 Dec 2026,
12:47 AM PT (America/Los_Angeles). Live on `main` as `cd019b8` (R49 change `5e7f373`).
Railway deployment `8281007748` (divine-fascination / production) succeeded at
12:48:16 AM PT. Tests: `test/lobby-table-engine-dec4.test.js`,
`test/lobby-table-server-dec4.test.js`, `test/lobby-table-ui-dec4.test.js`. Detail:
`lobby-and-session.md` section 3b.

**R50. Four lobby tables that deal by themselves, and a lighter lobby poll (Dec 13, 2026).**
Amends R49. Dannel: "Fix the railway load, set to auto start after 7 and add 3 more tables one
for 7 players one for 6 max players another with 5 max and another with 4 and make the tables note
that players total and auto start each once the players have met". The lobby now has **four
"Up for a game" / "Me apunto" tables, for 7, 6, 5 and 4 players**, in that order (R54, Dec 13, 2026, later made the 4-seat table a free 2-seat table and put it first: 2, 7, 6 and 5). Each shows its
total ("3/7") and "Starts by itself at N". A player sits at **one table at a time**; tapping
another table moves them. A table **deals by itself the moment its last seat is taken** (no
countdown), as one private, humans-only multi room, and that table clears for a new group. The
host's manual Start (2+ names, R49) still works on any table. Everything else in R49 is
unchanged (first name hosts, stale 30s, busy names, XP rides along, one-tap sit/stand). The
lobby is also cheaper to poll: a seated player polls every 2s, an unseated one every 4s (10s
with the tab hidden), and a poll that finds nothing new gets a tiny reply. *Code status:* **Deployed** 13 Dec 2026, 1:28 PM PT (America/Los_Angeles), on Dannel's "Push". Live on `main` as `53213e3` (fast-forward from `8771fdc`). Railway deployment `a217a6a8-3d9e-46c5-a4dc-587e486ee6b9` (divine-fascination / production) succeeded at 1:28:54 PM PT. Tests: 743/743 on the merged result; 0 active games at push time. Tests: `test/lobby-tables-engine-dec13.test.js`,
`test/lobby-tables-server-dec13.test.js`, `test/lobby-tables-ui-dec13.test.js`. Detail:
`lobby-and-session.md` section 3c.

### K. Rulings confirmed by Dannel on Dec 11, 2026 (coins)

**R51. Coins are bought only; games give XP, never coins (Dec 11, 2026).** Dannel:
"finished games give only XP, never coins, for legal safety. Don't build any
game-earning function or config at all." Coins come only from a paid Stripe pack
(200 for $1.99, 500 for $4.99, 1,000 for $9.99), credited once by the verified
webhook. They can't be cashed out, sold or sent to another player, they never
expire, and unused bought coins are refundable within 14 days of the purchase.
The ledger has four types only: bought, spent, refunded, adjust. No loot boxes,
betting, prize pools or tournaments. **Status: In code on branch `coins-phase1`
(`1cc2a96`), not merged, not deployed.** Tests: `test/coins-ledger-dec11.test.js`
(the "no game ever earns coins" test and the four-type check),
`test/coins-stripe-dec11.test.js`, `test/coins-admin-refund-dec11.test.js`. Detail:
`lobby-and-session.md` section 7c and `docs/COINS.md`.

**R52. Levels are status only; looks are bought in the coin shop (Dec 11, 2026).**
Levels unlock nothing. Shop prices: card backs 200, tables 200, decks 500, theme
pack (deck + back + table) 800, each shown with its real-money value (1 coin is about
$0.01). Free for everyone: Classic deck and Dos esquinas back. For coins: Stained
Glass and Birra decks, Horizonte Glow back, green felt table. A locked item says
"Buy for 500 coins" / "Comprar por 500 monedas", with no level text. Ownership is
checked on the server, and choices are saved per account (guests: free items only, on
the device). Defaults chosen for Dannel to confirm: Negro and Rosa stay free, the blue
table is free, no grandfathering, and the theme pack is Birra + Horizonte + green felt
(never priced above the missing items). **Status: In code on branch `coins-phase1`
(`1cc2a96`), not merged, not deployed.** Tests: `test/coins-shop-dec11.test.js`,
`test/deck-unlock-levels-nov29.test.js`, `test/reward-backs-dec10.test.js`.

**R53. Only Classic, Dos esquinas and the blue table are free (Dec 13, 2026).** Dannel:
"Everything will be to shop except the classic deck and dos esquinas card back",
then corrected the same evening: the blue table is free too. So the free items are
the Classic deck, the Dos esquinas card back and the blue table (the default table).
Every other deck, card back and table is bought with coins in the shop. Negro and
Rosa, free by a Dec 11 build default (R52), now cost 200 coins, the backs price.
Numbering: R50 is the lobby tables ruling on main (Dec 13); the coins rulings,
first written as R50 to R52 on the coins branch, were renumbered R51 to R53 when
main was merged in (Dec 13). **Status: In code
on branch coins-with-lobby (coins work plus main), not merged to main, not deployed.**
Test: test/free-items-dec13.test.js.

**R54. Free live play is 2 players; "Host live tables up to 7 players" unlocks 3 to 7 (Dec 13, 2026).**
Dannel: "the free version is now 2 players live, not 3. Without the unlock, a host can
make private rooms of at most 2, and the free lobby table becomes 2 seats, so the lobby
tables are 7, 6, 5 and 2. The unlock 'Host live tables up to 7 players' is needed to host
3 to 7 and to sit at the 7, 6 and 5 tables." (Earlier the same evening the free size had
been 3, with the unlock for 4 to 7; this replaces it.) The unlock is a **one-time 500-coin
purchase**, owned for good, sold in its own shop tab **Live Host** / **Anfitrion en vivo**
(tab order: Coins, Decks, Card backs, Tables, Live Host, Bundles). Player-facing name: **"Host
live tables up to 7 players"** / **"Organiza mesas en vivo de hasta 7 jugadores"**, used in the
shop, the server messages and the lock hint on greyed tables; the internal id stays
`bigger-rooms`. Without it: a private multiplayer room holds at most 2 (asking for more gets
"needs the live host unlock"; a 3rd person joining gets "This room is full" / "Esta sala esta
llena"), and only the **2-seat lobby table** is open; the 7, 6 and 5 seat tables show greyed with
"Unlock in the shop", which opens the Live Host tab. With it (or for full-access testers): rooms of
up to 7 (the default) and every table. Only the host needs it; people who join a room play free.
The lobby tables are now **7, 6, 5 and 2** (amends R50's 4-seat table). Later on Dec 13 Dannel put the free table first: the lobby shows **2, 7, 6 and 5**, in that order. A join that names no table still means the 7-table. The 2-seat table the 2-seat table follows
R50 exactly: it deals itself the moment its 2nd seat is taken, no countdown, and the host's manual
Start works as before. With coins off (`CHINCHON_COINS=off`) nothing is gated. Rooms dealt from a
lobby table and rooms saved before this ruling keep R9's cap of 7. **Status: In code on branch
coins-with-lobby, not merged to main, not deployed.** Tests: `test/live-host-dec13.test.js`,
`test/lobby-tables-engine-dec13.test.js`, `test/lobby-tables-server-dec13.test.js`,
`test/lobby-tables-ui-dec13.test.js`, `test/shop-tabs-dec13.test.js`. Code: `src/host-limits.js`,
`src/lobby-table.js`, `server.js`, `public/deck-levels.js`, `public/app.js`.

**R55. Locked decks show only in the shop; every shop deck has a 4-card preview (Dec 13, 2026).**
Dannel: "Locked decks can show in the shop just shop-able, a hover over should bring 4 cards
sample with joker, another 1, a 7 and a king." And: "It's the same spot where you will go if
you want to use any of the decks or card backs or tables." The shop is the single place to use
and buy decks, card backs and tables (shop-single-place rule, Dec 11). In the shop's Decks tab an
owned or free deck shows **Use** / **In use**, and a locked deck shows its price with **Buy**.
There is no deck list anywhere else: the solo screen and the waiting room show only the current
deck's name and an "Open shop" button, so no locked deck is listed outside the shop and no
change was needed there. The server's ownership checks are unchanged.

Every deck in the shop, owned or locked, has a preview on its picture: **4 sample cards drawn in
that deck's own art**, the joker, another 1, a 7 and a king (rey, 12). This game has no separate
joker card: the joker is the wild, **1 de Oros** (R3), drawn as the game draws it (the brand mark
in Doce (the emblem deck, id `classic`), the deck's own 01-oros with the wild star in Stained Glass and the other art decks). The sample is
**1 de Oros (joker), 1 de Bastos, 7 de Copas, 12 de Espadas**, one card of each suit. It shows on
mouse hover, on keyboard focus, and on touch by tapping the picture, which toggles it; tapping
elsewhere or Escape closes it. A preview tap never buys or uses anything. The picture is a button
labelled "Preview: joker, 1, 7, king" / "Vista previa: comodin, 1, 7, rey". The four cards sit in
one row under the deck, scaled down on a 390px phone. **Status: In code on branch coins-with-lobby,
not merged to main, not deployed.** Test: `test/deck-preview-dec13.test.js`. Code: `public/app.js`,
`public/style.css`.

**R56. The buyer covers the payment processing fee on coin refunds (Dec 13, 2026).**
*(The partial-refund part, refunding the unused share of a pack, was superseded by R57 the same
evening: only a wholly unused pack can be refunded. The fee deduction itself stays.)*
Dannel: "Make the percentage of the refund to be cover by the guest and put it in the policy."
A refund of unused coins within 14 days returns the unused share of what was paid, minus the
unused share of Stripe's fee. The fee is Stripe's standard US card pricing, 2.9% of the pack
price plus 30 cents: `fee = round(price * 2.9%) + 30`, and
`refund = floor((price - fee) * unused / coins)`. Both fee numbers are named defaults that
`CHINCHON_STRIPE_FEE_PERCENT` and `CHINCHON_STRIPE_FEE_FIXED_CENTS` can override. Examples:
$4.99 pack with 200 of 500 unused: $1.82; whole $4.99 pack unused: $4.55; whole $1.99 pack:
$1.63; whole $9.99 pack: $9.40; $4.99 pack with 300 unused: $2.73 (was $2.99). The refund
still takes back exactly the unused coins quoted. A refund made directly in the Stripe
dashboard is mapped back to coins at the fee-adjusted rate; chargebacks are unchanged.
**Status: In code on branch coins-with-lobby, not merged to main, not deployed.**
Test: `test/coins-refund-fee-dec13.test.js`. Code: `src/refund-fee.js`, `src/coins.js`,
`src/coin-routes.js`.

**R57. A coin pack is refundable only if it is wholly unused; no partial refunds (Dec 13, 2026).**
Dannel: "Put that the coins are refundable if the pack the shop is wholly unused, no partial
refunds." A pack bought in the shop can be refunded within **14 days** of the purchase only if
**none of its coins have been used**. If any coin of that pack has been used, the refund is
refused; the proportional partial refunds of unused coins (oldest purchase first) are removed.
The refund is the pack price minus the buyer's share of Stripe's fee, as in R56:
$4.99 / 500 coins gives $4.55, $1.99 / 200 gives $1.63, $9.99 / 1,000 gives $9.40.
**Which coins count as used from a pack:** spending uses adjust credits first, then the oldest
pack first, so a newer pack can be wholly unused while an older one is partly spent; each pack
is judged on its own coins. A pack that has already had some money refunded cannot be refunded
again. A refund made directly in the Stripe dashboard (money already returned) removes that
pack's unspent coins; a dashboard amount other than the fee-adjusted whole-pack refund or the
full price is treated as a partial refund: it does not fail, the pack's unspent coins are
removed and the account is flagged for review. Chargebacks are unchanged.
**Status: In code on branch coins-with-lobby, not merged to main, not deployed.**
Test: `test/coins-whole-pack-refund-dec13.test.js`. Code: `src/coins.js`, `src/coin-routes.js`,
`scripts/refund-coins.js`.

**R58. New shop prices; no bundles for now (Dec 13, 2026, 9:52 PM PT).**
Dannel: "All decks 200 all card back 100 / Table cloth 50 coins _ no bundles for now _ access to
all features published except tournaments entries USD 7.99 a year". **Every deck costs 200 coins,
every card back 100 coins and every table cloth 50 coins. No bundles for now:** the Birra theme
pack (800) is taken off sale and the empty Bundles tab is hidden, so the shop tabs are Coins,
Decks, Card backs, Tables, Live Host. Free items stay free (R53: Classic deck, Dos esquinas back,
blue table; Dec 28, 2026: Stained Glass and Doce are the free decks). The Live Host unlock stays 500 coins (R54). Anyone who bought the Birra theme pack
keeps its items (buying a pack stored its items one by one); if an account ever holds the
`pack-birra` id itself, it still counts as owning birra, horizonte and green felt.
**Supersedes** the shop prices of R52 (decks 500, backs 200, tables 200, theme pack 800) and the
backs price of 200 in R53 (Negro and Rosa now 100). Items already bought keep what was paid; no
coins are refunded or charged for the change.
**The yearly pass** ("access to all features published except tournament entries, USD 7.99 a
year") was left pending here; Dannel then chose auto-renew yearly until cancelled, built as R59.
**Status: In code on coins-with-lobby, not on main, not deployed.**
Test: `test/repricing-r58-dec13.test.js` (plus updated price checks in
`test/coins-shop-dec11.test.js`, `test/free-items-dec13.test.js`, `test/shop-tabs-dec13.test.js`).
Code: `public/deck-levels.js`, `src/coins.js`.

**R59. Yearly All-access pass, auto-renews until cancelled (Dec 13, 2026).**
Dannel: "access to all features published except tournaments entries USD 7.99 a year", then
chose "Auto-renew yearly until cancelled". Product name **"All-access pass"** / **"Pase de
acceso total"**, **USD 7.99 a year**, sold as a Stripe subscription (Checkout Session in
subscription mode), sandbox only at first; **sold live since Dec 15, 2026** (Dannel: "Yes, go ahead"). The
price is sent inline unless `CHINCHON_STRIPE_PASS_PRICE_ID` is set. While the subscription is
active, the account can use every published deck, card back, table and the Live Host unlock
without buying them. **Tournament entries are excluded** (there are no tournaments yet; the
entitlement hook `tournamentEntryIncluded()` always says no). The pass is kept apart from
bought items, so when it lapses only items actually bought with coins (plus the free ones)
remain. Cancelling happens in Stripe's customer billing portal; access continues until the
paid period ends. Webhooks handled, idempotently and in order: `checkout.session.completed`
(subscription mode), `invoice.paid`, `customer.subscription.updated` and
`customer.subscription.deleted`. Shop tab **Pass** / **Pase**, after Live Host, hidden when
coins are off; it shows the active status and the renewal or end date.
**Status: In code on coins-with-lobby, not on main, not deployed.**
Tests: `test/pass-entitlement-r59-dec13.test.js`, `test/pass-r59-dec13.test.js`.
Code: `src/pass.js`, `src/coins.js`, `src/stripe.js`, `src/coin-routes.js`, `server.js`, `public/app.js`.

**R59 price change (Dec 13, 2026): All-access pass USD 8.99 a year.**
Dannel: the all-access pass ("Pase de acceso total") price goes from $7.99 a year to **$8.99 a year (899 cents)**. Logged as a price change to R59, not a new ruling. The inline Stripe Checkout price, the Pass tab price (EN "$8.99 a year", ES "$8.99 al ano") and the tests use 899. If `CHINCHON_STRIPE_PASS_PRICE_ID` is set, Stripe charges whatever that Stripe Price says instead of the inline price, so that Price must be 8.99 too. Everything else in R59 is unchanged.
**Status: In code on coins-with-lobby, not on main, not deployed.**
Tests: `test/pass-r59-dec13.test.js`, `test/pass-entitlement-r59-dec13.test.js`.

**R59 price change (Dec 23, 2026): All-access pass USD 6.99 a year.**
Dannel: the all-access pass ("Pase de acceso total") price goes from $8.99 a year to **$6.99 a year (699 cents)**. Logged as a price change to R59, not a new ruling. The inline Stripe Checkout price, the Pass tab price (EN "$6.99 a year", ES "$6.99 al ano"), legal/billing copy (EN "$6.99/year", ES "$6.99/año") and the tests use 699. If `CHINCHON_STRIPE_PASS_PRICE_ID` is set, Stripe charges whatever that Stripe Price says instead of the inline price, so that Price must be 6.99 too. Everything else in R59 is unchanged.
**Status: In code on branch, not merged, not deployed.**
Tests: `test/pass-r59-dec13.test.js`, `test/pass-entitlement-r59-dec13.test.js`, `test/pass-price-dec23.test.js`, `test/legal-seo-dec20.test.js`.

**Premier Pass one-time lifetime payment (Dec 25, 2026).**
Dannel: the Premier Pass / Pase Premier is a **one-time USD 8.99 lifetime payment**, replacing the yearly subscription. Checkout is Stripe `mode: 'payment'` with inline `unit_amount: 899` unless `CHINCHON_STRIPE_PASS_PRICE_ID` is set. A paid session grants a permanent pass (`lifetime: true`, no expiry). Refunds and disputes of that payment revoke the pass. Legacy yearly records stay readable until their paid period ends.
**Status: In code on branch, not merged, not deployed.**
Tests: `test/pass-lifetime-dec25.test.js`, `test/pass-r59-dec13.test.js`, `test/pass-entitlement-r59-dec13.test.js`, `test/pass-price-dec23.test.js`, `test/legal-seo-dec20.test.js`.

**R60. 200 welcome coins for every new sign-up account, not for tournaments (Dec 13, 2026).**
Dannel (10:07 PM PT): "start every sign up account with a 200 coin in their account, the free 200 cannot be used towards tournaments." Later confirmed: "one name one email one bonus".
- Every account **created** at sign-up (the moment the permanent name is chosen after the email code) gets **200 welcome coins**, once.
- **Once per email, forever.** The grant is recorded in the `bonus` table keyed to the normalised email (trimmed, lowercase, UNIQUE), so it is not granted again if the email is typed with different casing or spaces, or if the account is deleted and created again with the same email (a new account id). Retries and repeated grant calls never double-grant.
- **No backfill:** accounts that already existed get nothing.
- **Coins off** (`CHINCHON_COINS=off` or no node:sqlite): nothing is granted or recorded, and turning coins on later does not backfill.
- Welcome coins are a **distinct ledger kind** (`bonus`). They are free, **not refundable**, never counted in a refund quote or clawback, and cannot be bought.
- **Shop spending order:** welcome coins first, then admin adjust credits, then paid packs oldest first, so paid packs stay wholly unused and refundable under R57 for longer.
- **Tournaments:** a spend tagged `tournament` (`coins.spendFor(account, cost, 'tournament')`) never uses welcome coins; it draws only admin adjust credits (treated like paid coins) and paid packs. If only welcome coins would cover it, it is refused with `bonus-not-for-tournaments`. There are no tournaments yet; the hook is tested directly.
- **Shown:** the balance as usual, plus a small note by the lobby coin button, the lobby coin line and in the shop Coins tab while the account holds welcome coins, with the amount still left: EN "Includes 200 welcome coins (not for tournaments)", ES "Incluye 200 monedas de bienvenida (no validas para torneos)".
- Abuse risk: extra accounts on other email addresses each get 200 welcome coins. They cannot be cashed out, transferred (R61) or used for tournaments, so the gain is limited to shop cosmetics.
**Numbering:** R60 assumes the guest-name work (SM-23, branch guest-prefix) does not take R60 first; renumber if it does.
**Status: In code on coins-with-lobby, not on main, not deployed.**
Tests: `test/signup-bonus-r60-dec13.test.js`, `test/signup-bonus-server-r60-dec13.test.js`, `test/signup-bonus-coins-off-r60-dec13.test.js`, `test/signup-bonus-ui-r60-dec13.test.js`.
Code: `src/coins.js`, `src/coin-routes.js`, `server.js`, `public/app.js`, `public/index.html`, `public/style.css`.

**R61. Coins are not transferable; after 14 days non-refundable (Dec 13, 2026).**
Dannel: "coins are not transferable and after 14 days non refundable".
- Coins, bought packs and owned items can never move between accounts: no gift, transfer, send or merge, and no admin grant that moves coins from one account to another. Checked: the server has no such route or code, and `adjust` is not exposed by any route. Regression tests check that transfer-like routes answer 404/401 and change nothing, and that the source never reassigns an account on lots, owned items, balances, the ledger or welcome coins.
- The 14-day limit already exists (R57 and earlier): a pack, even wholly unused, is not refundable more than 14 days after purchase (`outside-14-days`). Already covered by `test/coins-ledger-dec11.test.js` and `test/coins-admin-refund-dec11.test.js`.
- Shop refund rules text adds: EN "Coins can't be transferred to another account." ES "Las monedas no se pueden transferir a otra cuenta."
**Numbering:** after R60 and after any ruling from the guest-name work (SM-23); renumber if needed.
**Status: In code on coins-with-lobby (text and tests; no transfer path existed), not on main, not deployed.**
Test: `test/coins-not-transferable-dec13.test.js`.

**R63. Account suspension: no harassment; we may suspend any account (Dec 13, 2026).**
Dannel: a no-harassment policy, with the right to suspend any account for misconduct, using bots or
cheating, or abusing other users. Built as an admin-only tool so the policy can be enforced.
- **Who and how:** only the owner (Bearer `CHINCHON_ADMIN_TOKEN`, the same check as the coin admin routes) can suspend. `POST /api/admin/suspend {email, reason, until?}`, `POST /api/admin/unsuspend {email}`, `GET /api/admin/suspensions`, or `node scripts/suspend-account.js --url <host> --email a@b.com --reason "..." [--days 7 | --until 2026-12-31] | --lift | --list`. No `until` means permanent. The reason is for the owner only; the player never sees it.
- **Store:** `suspensions.json` beside `accounts.json` (and in the daily backup), keyed by trimmed lower-case email; each entry has the reason, start, optional end and who set it ("admin"). A temporary suspension ends on its own at `until`.
- **Effect:** the email cannot get a sign-in code or sign in; every live session ends at once; the player leaves the lobby, its table seat and any room not yet started (normal leave, host passes on); in a game under way the seat is handled exactly like a dropped player (the stand-in bot plays its turns, normal scoring decides it), it can never be reclaimed, earns no XP and does not carry into a rematch; it cannot buy coins or the pass, or spend coins. Coins, owned items and the account are kept, and the name stays locked to the email (suspending never frees a name).
- **Player message:** EN "This account has been suspended for breaking the community rules." plus " until <date>" if temporary; ES "Esta cuenta ha sido suspendida por incumplir las normas de la comunidad." plus " hasta el <fecha>" (dates in UTC, Spanish without accents). Shown at sign-in and on an open tab, in the page's Baloo 2 font.
- **Out of scope:** guests have no email, so they cannot be suspended; a suspended person could still play as a guest under a different name (their own name stays locked). The legal drafts stay frozen until Stripe decides; the policy wording goes in then.
**Numbering:** R63 follows R62 (guest names, branch guest-prefix); renumber at merge if needed.
**Status: In code on branch admin-ban (rebased on guest-prefix), not on main, not deployed.**
Tests: `test/suspensions-engine-dec13.test.js`, `test/suspensions-server-dec13.test.js`, `test/suspensions-ui-dec13.test.js`.

**R64. Game modes: Classic, Minus 10, and Chinchon (Dec 19, 2026).**
The current family ruleset is **Classic** (EN `Classic`, ES `Clasico`) and stays the
default for existing rooms, snapshots without a mode field, and public lobby tables.
**Minus 10** (EN `Minus 10`, ES `Menos 10`) and **Chinchon** (EN `Chinchon`, ES
`Chinchon`) are chosen on Solo and Create room only. Classic stays free.
Minus 10 and Chinchon need the 300-coin Extras pack **Extra Game Modes**
(ES `Modos de Juego`). Only the host needs the pack; people who join that
room play free. With coins off, every mode is open.
- Closing: only a valid **−10** (all 7 kept cards melded, 0 deadwood). A leftover
  close is a false close.
- A 7-card meld (Chinchon) does **not** win the match on the spot. It closes the
  round and scores **−10**, with the usual −10 lay-off (R42 locks those melds).
- If you do not close, you still lay your formed melds. After a −10 close,
  non-closers lay their own melds and score only remaining unmatched deadwood,
  never the whole 7-card hand.
- Lay-offs follow the existing −10 rule (R42): leftover cards may be attached
  onto other non-closers' melds, never onto the −10 closer's melds.
- Hitting **−50 or lower** wins the match immediately. If every other player is
  eliminated, the last player standing still wins.
- Hitting **+51 or higher** eliminates the player for good. No re-entry.
- On the discard turn the Close button is **always available**. The game does not
  pre-check or disable it. A Close without a valid −10 still discards, exposes that
  hand face up to everyone for the **rest of the round** (cleared on the next deal),
  and play continues. The table gets a short EN/ES notice.
- Empty stock still follows **R16**: reshuffle the discard pile, keep the top card
  face up, and continue. Running out of stock never ends a Minus 10 round.
- Bots follow the same Minus 10 rules as humans.

**Chinchon mode**
- The only legal close is a 7-card Chinchon (R23: one 7-card meld, wilds as usual,
  wrap 12 to 1 per R37/R43). A −10 hand is a false close.
- Making a Chinchon closes the round and scores **0** for the closer. It does
  **not** win the match on the spot.
- Non-closers still lay their formed melds and score remaining deadwood.
  No lay-offs onto anyone's melds, closer or non-closer. Classic lay-off is unchanged.
- Because nothing can be laid off, the lay-off is **one round**: lay your melds
  and count. The second-round "Done — one more round" button is not shown.
  Classic and Minus 10 keep two lay-off rounds when 3+ players are still
  in the hand. A 2-player hand is one pass (Dec 28, 2026, R28).
- Play continues to the next round. At **75 or under** you stay in. At **76 or
  higher** you are out for good; no re-entry.
- If the last two active players both go out on the same round **and are tied**
  (same total, so there is no lower-score winner), those two play **one
  additional sudden-death tiebreaker round**. Whoever wins that round wins the
  match. If they go out together with different totals, the lower total wins.
- Close is always available. A false close discards, exposes the hand for the
  rest of the round, and play continues.
- Empty stock still follows R16.
- Bots close only when they hold a valid Chinchon.
*Code:* `src/game-modes.js`, scoring/match/turn/layoff, `server.js` (`gameMode` on
the room; `room.mode` stays solo/multi), Solo and Create room selectors. Tests:
`test/game-modes-minus10.test.js`, `test/game-modes-server-dec19.test.js`,
`test/game-modes-ui-dec19.test.js`.

**Smoking Break / Pausa de Cigarro (Dec 25, 2026; clock updated Dec 27, 2026 and Dec 29, 2026).**
Classic close, Chinchon, and lay-off rules, out at **51**. Each human draw or
discard has a **17-second** clock that **starts when it is that player's turn**
(after bots, deal/shuffle, and the pre-start countdown). Timeout auto-plays.
Premier Pass to host; anyone can join by invite or Quick Play.
*Code status (Dec 29, 2026):* in code. Source of truth is `TURN_CLOCK_MS = 17000`
and `TURN_SECONDS = 17` in `src/game-modes.js`; the server arms that limit and
the client countdown follows `turnDeadline` / `turnSeconds`. Other modes keep
no turn clock.

**Decks (Dec 28, 2026).** Stained Glass is free for everyone and is the default
deck. The original emblem deck stays free; its player-facing name is **Doce** in
English and Spanish (internal id `classic`). Classic Mode is unchanged. The Birra
deck is removed: it is not sold, not offered, and a saved `birra` value falls back
to Stained Glass. Hispania and Americana stay 200 coins.

**R65. Lone host at countdown expiry gets one bot (Dec 28, 2026).** Dannel: "Right
now this mode if nobody joins after 60 seconds it sends me back to the lobby make
it by default to assign me one bot and start the game if no player is available."
When the R40 60s pre-start countdown ends and only one human is seated, the server
adds **one** default bot, **Wanape.Bot** (the free Play solo bot), and starts the
match in the room's chosen game mode and deck. Modes: Classic, Minus 10, Chinchon
Mode, One Killer Round, Smoking Break. If a real player joins before expiry, the
table stays humans-only and no bot is added. Host **Start** still needs two humans
(R48). The host is not returned to the lobby. XP and coins follow the existing
solo-vs-bot rules: signed-in humans earn the mode's usual XP; bots and guests earn
none; games never award coins (R51). Crash-rejoin keeps the host seat. Red Table
still waits for another live player. *Code status:* in this change on branch
`cursor/waiting-bot-fill-69c5`, not merged, not deployed. Tests:
`test/waiting-bot-fill-dec28.test.js`, updated `test/create-room-single-dec4.test.js`.

**R66. Rematch wait is 15 seconds (Dec 29, 2026).** Dannel: "when the game ends to
play another round, it waits for 90 seconds. That's a long wait. Make it like 15
seconds." After a match ends, Play again / rematch opens a **15-second** pending
window (`REMATCH_COUNTDOWN_MS` in `server.js`). Solo and multi rooms share this
timer. The client countdown (`pending.secondsLeft`) follows the server. Hold still
pauses the window; resume starts a fresh 15s. There is still no start-now button.
Leave, lobby join during the window, crash-rejoin, and bots are unchanged. Scores,
coins, and XP still settle when the match ends, before this countdown. The R40
pre-start countdown stays **60s**. Between hands inside a match, the table still
pauses on **Next round** until a player taps it (R45); that pause is not this timer.
*Code status:* in code on this branch, not merged, not deployed. Test:
`test/countdown.test.js`.

**R67. Smoking Break timeout keeps a wild and auto-closes a legal hand (Dec 29, 2026).**
Room PUMP: a player drew the wild 1 de Oros and was arranging a close when the
discard clock threw `lastDrawn` (the wild). Timeout discard never
throws a wild unless every card in hand is wild. It prefers the discard that
leaves the lowest leftover on the kept seven; ties go to the last-drawn
non-wild card, then the highest-value card. If the 8-card hand can legally
close under the room's mode (Classic / Smoking Break leftover or clean close,
Minus 10 clean only, Chinchon / One Killer Round only a 7-card Chinchon; R47
still ignores score), timeout auto-closes with the engine's best legal close
and never declares a false close. If the player has already entered close mode
(`Closing…`) when the discard clock expires, they get one extra turn-length to
finish; arrange after Discard & close is already off the clock. Draw-phase
timeout is unchanged: draw from stock and throw that drawn card. Modes without
a turn clock are unaffected.
*Code status:* in code on branch `cursor/smoking-break-timeout-close-2858`, not
merged, not deployed. Tests: `test/smoking-break-timeout-close-dec29.test.js`.

**Total: 66 numbered house rules (R1–R61 and R63–R67; R62, guest names, is recorded in `../history/decision-log.md` and `lobby-and-session.md`).** Presentation rules (suit emblems, colours, Presentation rules (suit emblems, colours,
card faces) aren't game rules and live in `../preferences/ui-and-design.md`. Lobby,
room and session behaviour is in `lobby-and-session.md`.

---

## Where the rules live in the code (as of Sep 14, 2026)

| File | Owns |
|---|---|
| `src/cards.js` | 80-card deck, `cardValue`, `isWild`, `rankIndex`, shuffle |
| `src/melds.js` | `isValidSet` / `isValidRun` / `isValidMeld`, `MAX_WILDS_PER_MELD` |
| `src/scoring.js` | `bestSplit`, `canClose`, `allCloseSplits`, `isChinchon`, `CLOSE_BONUS` |
| `src/turn.js` | deal, dealer rotation, draw/discard, `closeOptions`, false close, `replenishStock` |
| `src/layoff.js` | automatic lay-off resolver (bots / soak), `layoffOrder` |
| `src/layoff-interactive.js` | human lay-off rotation: `beginLayoff` (closer's declared melds), `layMeld`, `attachCard`, `passTurn` (Not yet), `declareReady` |
| `src/match.js` | totals, `MIN_SCORE = -50`, elimination at 101, `eliminatedOrder`, winner |
| `public/app.js` | client mirrors `__isWild` / `__cardVal`, guarded by `test/client-cards.test.js` |

The hard invariants the engine must never break:
- Exactly 80 cards at all times: `stock + discard + all hands = 80`.
- 2–7 players.
- One wild per meld.
- 101 means out.
- A chinchon wins outright.
- Eliminated seats get no cards and no turns.

---

## Open questions & resolved conflicts

Check every **Open** item with Dannel before you change behaviour.

### Open

None. (Q1, Q2 and Q4 were resolved by Dannel on Oct 2, 2026; Q3 was resolved on
Nov 12, 2026 when the engine was brought into line with R23. See C12–C18 below. The
numbering is kept so older references still point at the right item.)

### Resolved (the newest rule wins; kept here for history)

| # | Topic | Older version | Current rule (newest) |
|---|---|---|---|
| C1 | Lay-off order | Aug 2–Sep 2: players after the closer go first, **closer last** (the `chinchon-project` and `chinchon-elimination` skills still say this) | Sep 3: **closer first**. Sep 12: a full **rotation with wrap + Not yet** (R26–R29) |
| C2 | Sets with duplicate suits | Aug 2, Hermes' first assumption: a set needs three different suits | Dannel: duplicates allowed ("it can repeat") (R7) |
| C3 | Deck size | Aug 2, first reading: two decks plus a joker each = 82 | Dannel corrected it: the wild **is** the 1 de Oros, so 80 cards (R1, R3) |
| C4 | Discarding a card you just picked up | Early engine blocked it (Gin Rummy rule, with a test) | Allowed (R15) |
| C5 | Dealer | Early engine had no dealer; seat 0 always started | Dealer deals clockwise, plays last, rotates left (R11–R12) |
| C6 | Score floor | "−15" mentioned | Misunderstanding; the floor is **−50** (R32). The old ruleset's "do not clamp at zero" still holds, because the clamp is at −50, not 0 |
| C7 | Who can score −10 | unclear | Only the closer; others who go clean in the lay-off score 0 (R30) |
| C8 | 6-card meld + leftover | `canClose` comment said "needs two combinations" | Legal close, confirmed Sep 12 and pinned by a test (R19) |
| C9 | Stock exhaustion | Hermes asked whether it should end the round | Reshuffle and continue, no cap, never scores (R16) |
| C10 | Buy-back | Hermes asked about *recompra* | No buy-back; 101 is out for good (R33) |
| C11 | Single winner | — | Exactly one winner; others ranked by elimination order (R35–R36) |
| C12 | Run wrap 12 → 1 (was Q1) | Aug 2: Dannel described the 7→10 bridge only. Aug 17–18: Hermes' notes and tutorial text said "11‑12‑1 is also a valid run" (source message lost). The engine (`src/melds.js`) and `scripts/cards-audit.js` treat runs as **not** wrapping; only the bot's run heuristic in `src/bot.js` uses cyclic adjacency | Oct 2, 2026, Dannel's ruling: runs **wrap** (…11‑12‑1…) (R37). Engine and audit changed in `d8cc416` |
| C13 | Value of a stranded wild (was Q2) | Engine and the Sep 12 card audit: wild = **1**. Aug 18 tutorial draft: "counts as 0 (it's wild)" | Oct 2, 2026: the wild is worth **0**, because it can sit with any other card at the table (R38). Engine and client mirror changed in `d8cc416` |
| C14 | Lay-off timer (was Q4) | No timer; Hermes asked on Sep 12 whether Dannel wanted a nudge or timeout, with no answer | Oct 2, 2026, Dannel's ruling: **no timer, no nudge, no timeout** (R39). Matches current behaviour |
| C15 | Pre-start countdown | Aug 18 decision: 60s. The code as described in Sep notes: about 90s | Oct 2, 2026, Dannel's ruling: **60s** (R40). Server changed in `6ef221e` |
| C16 | Run past the 1 (12‑1‑2) | R37 (Oct 2) as coded: rank order fully circular, so 12‑1‑2 and 12‑1‑2‑3 were runs | Nov 3, 2026, Dannel: 11‑12‑1 and no further (R43) |
| C17 | Lay-off onto a −10 close | R27: attach to **any** meld on the table | Nov 3, 2026, Dannel: the closer's −10 melds are locked (R42) |
| C18 | Chinchon with two 1 de Oros (was Q3) | Engine rejected any meld with two 1 de Oros, including a 7-card Oros run where one is the natural 1 (R23, Aug 16) | Nov 12, 2026: Dannel reconfirmed "as long as one is as itself, chinchón can't do 2 wilds". The run validator treats one 1 de Oros as natural when the run occupies the 1 slot; a Chinchon that needs two substitute wilds is still rejected (`ddb38bb` on branch `r23-nov12`) |
