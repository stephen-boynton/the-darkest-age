# Spec: Combat Systems

**Status:** `ready-for-agent`
**Parent:** `.scratch/combat-systems/epic.md`
**Upstream:** Core Rules Engine (`.scratch/core-rules-engine/spec.md`) — must be complete.

## Problem Statement

The Core Rules Engine resolves intents deterministically, but a battle built on it alone is not yet a playable game. Players cannot coordinate synergy combos with allies: staging a synergy card does nothing until a partner can pair with it, and nothing defines when a staged slot expires, fizzles, or is replaced. Cooperative cards (Ember, Mend, team shields) exist as data shapes but have no behaviour-backed guarantees. And when a battle includes an AI opponent, nobody takes its turns — there is no policy that selects intents deterministically. Finally, event logs leak hidden information: a spectator or opponent can read `CardsDrawn.cardIds` and see another player's hand.

Without these systems, PvE, co-op, and PvP modes are dead ends: the rules engine resolves basic card plays, but no one can combo, no one shields their ally, and the AI never acts.

## Solution

Extend the Rules layer so synergy slots are first-class state with defined staging, replacement, expiry (at the T+1 turn boundary), and fizzle (when a pairing condition stops holding) semantics; pairing by colour fires the combo effect with the first slot's owner as source and their first living enemy as target, gated by the `comboScope` configuration ('team' blocks cross-team pairing; 'any' allows it). Add the cooperative cards Ember and Mend to a new `coop_skirmish` deck and guarantee `shieldTeam` block grants reach living allies other than the source via `BlockGained.targetId`. Add a deterministic EnemyPolicy as a pure Rules function that chooses intents in a fixed pass order (close existing combo, open a new slot, play an action card, end turn) using `livingEnemies`/`livingAllies` targeting. Make `CardsDrawn` redactable per viewer at the Session layer: the drawing viewer sees full `cardIds`, everyone else sees `cardIds: null` with `count` preserved.

All behaviour stays deterministic and replayable: same seed and same state produce identical intents and identical event logs.

## User Stories

1. As a co-op player, I want to stage a synergy card while already holding one, so that I can swap my planned combo without wasting my turn
2. As a co-op player, I want my staged synergy slot to survive my ally's intervening turns, so that we can coordinate combos across turn order
3. As a co-op player, I want my staged slot to expire exactly one turn after staging, so that stale combos don't linger indefinitely
4. As a co-op player, I want a SynergyExpired event when my slot is replaced or expires, so that the UI can clear my synergy strip
5. As a co-op player, I want a combo to fire when my ally pairs a same-colour synergy card with my slot, so that our coordination pays off
6. As a co-op player, I want the combo effect sourced from the first slot's owner and targeted at their first living enemy, so that combo outcomes are predictable and testable
7. As a co-op player, I want the paired cards sent to the exhaust pile with a CardPlayed event (row 'synergy', destination 'exhaust'), so that the client animator can visualise the play
8. As a co-op player, I want a SynergyFizzled event for both slots when a combo condition stops holding before pairing, so that I understand why my combo failed
9. As a co-op player, I want slot cleanup after fizzle or expiry, so that battle state never carries dead slots
10. As a player in a team-scoped game, I want opponents blocked from pairing with my slot, so that synergy remains a cooperative mechanic
11. As a designer, I want a comboScope configuration ('team' or 'any'), so that I can tune whether synergy cards work in PvP without code changes
12. As a PvP player, I want 'any' scope to let my opponent pair with my slot, so that alternative game modes are possible
13. As a co-op player, I want Ember as a synergy card, so that my ally and I can combo for damage
14. As a co-op player, I want Mend as a synergy card, so that my ally and I can combo for healing
15. As a co-op player, I want SHIELD_TEAM to grant block to every living ally other than me, so that defending my team scales with team size
16. As a co-op player, I want a BlockGained event per shielded ally with the correct targetId, so that the client can show block appearing on each fighter
17. As a player facing an AI, I want the AI to take its turns automatically, so that I don't have to play both sides
18. As a player facing an AI, I want the AI to close an existing combo when one is pairable, so that it plays combo-coherently
19. As a player facing an AI, I want the AI to open a synergy slot when it has no held combo, so that combos actually happen
20. As a player facing an AI, I want the AI to fall back to an action card when synergy plays aren't possible, so that it still makes progress
21. As a player facing an AI, I want the AI to end its turn when nothing else is playable, so that battles never stall
22. As a developer, I want the AI's pass order to be deterministic and replayable, so that the same seed and state produce identical games
23. As a developer, I want AI targeting to use the same livingEnemies/livingAllies helpers as humans, so that AI and human turns behave identically
24. As a player, I want getValidActions to show synergy rows with correct unavailableReasons, so that I know why I can't stage or pair
25. As a developer, I want each RejectReason returned only for its exact condition with state untouched, so that validation is trustworthy
26. As a human player, I want to see the card ids I drew, so that I can plan my turn
27. As an opponent or spectator, I want other players' draws redacted to cardIds: null with count preserved, so that hidden information stays hidden
28. As a developer, I want the drawing viewer's event to keep the full cardIds array, so that the Rules layer stays seat-agnostic and redaction is a Session concern
29. As a designer, I want combo expiry and fizzle to interoperate correctly with turn-number logic that wraps on activeIndex, so that a dead combatant doesn't corrupt expiry timing
30. As a replay consumer, I want all combo, AI, and draw events in the event log, so that replays reconstruct battles exactly

## Implementation Decisions

- All combo logic lives in the Rules layer (`resolve(state, intent)` and helpers), extending the existing resolve pipeline; no new layers are introduced.
- **Staging:** playing a card with `row: 'synergy'` stages a SynergySlot (cardId, ownerIndex, colour, stagedTurn) in that combatant's slot and exhausts the card, emitting CardPlayed with row 'synergy' and destination 'exhaust'. Staging while holding a slot replaces it and emits SynergyExpired for the old slot before the new staging.
- **Expiry:** a slot staged on turn T expires at the boundary of turn T+1 — i.e., when the turn number increments past stagedTurn + expiresAfterTurn, checked on the turn boundary where turn numbers advance (activeIndex wrap). Expiry emits SynergyExpired and nulls the slot.
- **Pairing:** when a second combatant stages a same-colour synergy card while a pairable slot exists (per comboScope), the combo fires immediately: the new slot's synergy effect executes with the held slot's owner (slot A owner) as source and their first living enemy (livingEnemies) as target. Both cards are already exhausted. A ComboFired event is emitted for the combo; both slots clear.
- **comboScope:** RulesConfig.comboScope ('team' default) gates pairing: 'team' requires both slot owners to share a team; 'any' permits cross-team pairing. Unavailable pairing shows as a synergy-row unavailableReason from getValidActions rather than a post-hoc rejection.
- **Fizzle:** if a slot's pairing condition (colour match availability per scope, both owners alive) stops holding before pairing, SynergyFizzled is emitted for both affected slots and the slots are cleaned up.
- **Source/target stats:** combo effect uses slot A owner's stats as source; the SPEC's open question on whose stats apply is resolved in favour of the first (held) slot's owner.
- **Cooperative cards:** Ember (synergy damage) and Mend (synergy heal) are added to a new coop_skirmish deck (2× Attack, Defend, Mend, 2× Ember, Fire Strike). The shieldTeam effect grants block to livingAllies(src) other than the source, emitting one BlockGained event per ally with targetId.
- **EnemyPolicy:** a pure exported function in Rules (e.g. chooseEnemyIntent(state): Intent | null) that inspects the AI combatant's state and returns exactly one intent per call, in this fixed pass order: (1) close an existing pairable combo, (2) stage a synergy slot if possible, (3) play an action card (affordable, with valid target), (4) end turn. It uses getValidActions and livingEnemies/livingAllies for targeting so AI and human validation share one code path. The Session layer calls it on AI-controlled combatants' turns and feeds the result back through submitIntent; the Session's AI-turn plumbing already exists and only needs wiring.
- **Determinism:** EnemyPolicy is a pure function of state (no Math.random, no time); same seed + state yields the same intent sequence. All AI intents and their resolution flow through the standard event log, preserving replay integrity.
- **Draw redaction:** Rules keeps emitting the full cardIds array on CardsDrawn for the drawing combatant. The Session layer, when producing per-viewer views/events, replaces cardIds with null (count preserved) for every viewer other than the drawing combatant.
- **SHIELD_TEAM and frail:** applying frail to shielded allies is treated as no — shieldTeam grants plain block only (per the epic's open question, resolved conservatively).
- Rejection behaviour is unchanged from Core Rules Engine: one IntentRejected per invalid intent, first failure wins, state untouched.

## Testing Decisions

- Good tests here assert only external behaviour: the intents returned by the AI, the events emitted by resolve, and the final visible state (slots, hp, block, exhaust piles). No test should poke at internal helper call order or private structures.
- **Modules under test:**
  - Rules resolve: staging, replacement + SynergyExpired, expiry at the T+1 boundary, fizzle + SynergyFizzled, ComboFired source/target resolution, comboScope 'team' vs 'any', CardPlayed for synergy plays.
  - Rules EnemyPolicy: given hand-crafted battle states, assert the exact intent returned for each pass-order case (combo available → close; slot openable → stage; action affordable → play; else → end turn), then feed the intent through resolve and assert it is accepted.
  - Session views: draw redaction — drawing viewer sees cardIds, other viewers see cardIds: null with count intact.
- **Prior art:** test/turn-flow.test.ts (turn-boundary behaviour, synergy exhaust), test/valid-actions.test.ts (unavailableReasons), test/targeting.test.ts (livingEnemies/livingAllies), test/replay.test.ts (deterministic event-log assertions), test/rules.test.ts (hand-built BattleState fixtures). New combo and AI tests follow these fixture patterns.
- Determinism is asserted by running the same seeded state through EnemyPolicy + resolve twice and comparing event logs.

## Out of Scope

- Core resolution, phase machine, basic effects, conditions, energy costs (Core Rules Engine epic)
- Session-layer auto-phase advancement and seat management beyond the AI-turn wiring described here
- WebSocket rooms, reconnect, turn timer, wire protocol (server epic)
- Client renderer, event animation, input flow, targeting UI
- Balancing and tuning of card values, deck contents beyond the defined coop_skirmish list, HP/energy numbers
- shared_skirmish final deck contents (placeholder used)
- Opponent AI for cooperative modes (multiple AI teammates coordinating)

## Further Notes

- Open question flagged for designer validation: with comboScope: 'team' (the default), synergy cards can never fire in PvE and PvP, because a solo team member has no partner. This may require the decks to be redesigned or the scope changed per mode. The implementation must make scope a configuration value so this is a data change, not a code change.
- Expiry interacts with turn-number logic (turn increments on activeIndex wrap); tests must cover the dead-combatant edge case where wrap arithmetic could mis-time expiry.
- CardsDrawn events for synergy plays and combo plays must be consistent with the Core Rules Engine's event schema.
- EnemyPolicy pass ordering is deliberately locked as a deterministic structure; heuristics beyond the four-pass order (e.g. which action card to prefer) are left simple and expected to be tuned later without changing the pass-order contract.
