# 05: Investigate and, if real, fix the empty-starting-hand gap

**What to build:** `createBattle` starts every combatant in phase `MAIN` with an empty hand. Nothing in the rules engine fills a hand except a `draw` card effect — which itself needs a card in hand to be playable. If nothing else deals a starting hand, no combatant has a playable card from turn one in any battle. This may be intentional WIP (the repo's most recent commit before this sweep is "pause") rather than a real defect, so this ticket starts with diagnosis, not an assumed fix.

Determine whether any other path (mode-spec setup, a session/server-side step, a deck-to-hand deal on battle start) is meant to populate starting hands and simply isn't wired up yet, versus this being a deliberately unfinished piece of in-progress work. If it's a real gap, fix it so every combatant starts a battle with a playable hand dealt from their deck, consistent with how deck/hand/draw are otherwise modeled in the rules engine. If it's intentional WIP, leave a clear trace (e.g. a tracked follow-up or an explicit TODO tied to the actual planned mechanism) rather than a silent gap, and close this ticket with that finding documented instead of a code change.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] Diagnosis recorded: is starting-hand dealing wired up anywhere today, and if not, was it ever intended to land as part of already-completed work?
- [x] If a real gap: every combatant has a non-empty, playable hand dealt from their deck at the start of a fresh battle, verified by a test
- [ ] If intentional WIP: the finding is documented (follow-up ticket or explicit TODO referencing the planned mechanism), not silently left as-is — n/a, real gap
- [x] `pnpm verify` passes

## Completion

**Diagnosis: real, undocumented gap — not intentional WIP.** Confirmed by reading `createBattle()`, `advanceAutomatic()`, and the full `applyEffects`/`drawCards` path in `resolve.ts`: the only place cards ever move deck/discard -> hand is the `draw` card effect, which itself requires a card already in hand to be played. Checked `docs/adr/0001`-`0004` and `CONTEXT.md`: none mention hand size, starting hands, or a dealing step — turn structure is documented only in terms of phases (`TURN_START`/`MAIN`/`TURN_END`) and energy refill. Found corroborating evidence in `test/integrated-runtime.test.ts` (`makeInjectedSession`, line ~52-56): its own comment already states "the shipped content has no initial draw" and manually injects hands (`['attack', 'fire_strike', 'focus', 'defend']`) to work around the gap in integration tests — i.e. the test suite already knew about and routed around this defect rather than exercising a real dealing mechanism. No TODO, ADR, or comment anywhere frames this as planned/in-progress work. Treated as a real defect per the ticket's default.

**Fix:** `createBattle()` (`src/rules/battle.ts`) now deals a starting hand to every combatant immediately after constructing the battle state, by calling `resolve.ts`'s existing `drawCards()` (newly exported) once per combatant — reusing the same deck-pop/reshuffle-on-empty logic the `draw` card effect already uses, rather than reimplementing it.

**Hand size / dealing point decision:** `STARTING_HAND_SIZE = 4`, dealt once at battle start only (not re-dealt at `TURN_START`). Shipped decks (`src/content/data/decks.json`) run 6-7 cards; 4 is roughly half-to-two-thirds of a deck, leaving 2-3 cards in reserve so the deck isn't instantly emptied while giving every combatant an immediately playable hand from turn one. Considered also drawing at each `TURN_START` (energy already refills there, so it's the natural per-turn hook) but decided against it: the codebase already has one dedicated hand-refill mechanism (the `draw` card effect), and adding an automatic per-turn draw on top isn't needed just to close the "no playable card at all" defect this ticket targets — it would be new design surface the ticket didn't ask for. If per-turn drawing turns out to be the intended long-term design, that's a separate, explicit follow-up.

**Test-file fallout fixed (all in `src/rules/` tests, no other src changes):**
- `test/battle.test.ts`: added a new test asserting every combatant in every mode starts with a non-empty hand whose cards come from, and total with the remaining deck to, their own deck; updated the now-false `hand.length === 0` assertion and the deck-length/shuffle-order assertions to account for the dealt hand.
- `test/coop-battle.test.ts`: `dealHand()` test helper now clears the pre-dealt starting hand and pulls its hand-picked cards from the combined hand+deck pool (previously assumed an empty starting hand).
- `test/integration-round-trip.test.ts`: the "mode spec draws from the editor-saved deck" assertion now checks deck-or-hand membership, since with a real starting-hand deal a 2-card test deck can have its card dealt straight into the starting hand.
- `test/replay.test.ts`: `initialBattle()` now reconstructs the pre-deal shuffled deck (`deck ++ reverse(hand)`) before overriding it with the scenario's hand-picked test hand, so the AI-driven playthroughs still draw through the full intended card pool instead of a starting hand permanently removed 4 cards from it.

**Verification:** `pnpm exec tsc --noEmit` clean; `pnpm test` — 390/390 passing; `pnpm run verify` (build, lint, full test suite, client build, card-editor check/test/build) — all green.

## Comments

Code review (both axes) flagged one nit: `createBattle` built a `dealEvents: BattleEvent[]` array, threaded it into every combatant's starting `drawCards()` call, then never read or returned it — `createBattle`'s return type stayed `BattleState`, so the opening hand's `CardsDrawn` events never reached `BattleSession.openingEvents` or the client. Surfacing those events properly would mean changing `createBattle`'s return shape and `BattleSession`'s constructor, which ripples into ~15 test call sites across other tickets' in-flight files — out of proportion to what this ticket asked for (a non-empty, playable starting hand, verified by a test; nothing in the spec requires the deal to be event-visible). Resolved by dropping the dead array and passing a throwaway `[]` to each `drawCards()` call instead, with a comment at the call site recording why deal-time events aren't surfaced and where a future ticket would need to change things if that becomes a requirement.
