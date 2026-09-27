# 09: Turn-end discard event

Type: grilling
Status: resolved
Blocked by:

## Question

Does the new turn-end discard (see [Rules and session wiring for class stats](03-rules-session-wiring.md)) emit a `BattleEvent`, and if so, what is its shape?

- Today no event covers a card moving hand → discard outside `CardPlayed`. Without one, the unplayed hand disappears and the discard count jumps only when the batch commits.
- If there's a new event (for example `HandDiscarded { combatantIndex, cardIds | null, count }`, mirroring `CardsDrawn`'s hidden-info shape), decide what the event log shows, whether the battle screen animates it, and how opponents' card ids are redacted in the session view.
- Fold the answer into `.scratch/classes/spec.md` (the Rules and session wiring section, and the Testing Decisions for rules and the battle view-model), then clear its "(pending 09)" markers.

## Answer

Yes: the turn-end discard emits a new public event.

- **Shape**: `HandDiscarded { combatantIndex: number; cardIds: string[] }`. There's no `count`; the log derives N from `cardIds.length`.
- **Public, not redacted.** `PublicCombatantView.discard` already lists every combatant's discard pile, so unplayed cards become public when they're discarded, the same as played cards. `redactEventsForViewer` stays scoped to `CardsDrawn`.
- **Empty hand**: no event.
- **Ordering and death**: status-hook events → `HandDiscarded` → the next `TurnStarted` → `CardsDrawn`. The discard is skipped if the actor died to a turn-end status or the battle has ended.
- **Client**: log line only. `describeEvent` prints "HandDiscarded (N)", and the pile counts and your own hand still change at commit. Live pile updates and card animation are out of scope.
- Folded into [spec.md](../spec.md): Rules and session wiring, Testing Decisions (rules, session view, battle view-model) and Out of Scope. The "(pending 09)" markers are cleared.
