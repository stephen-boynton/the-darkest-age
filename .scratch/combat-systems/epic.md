# Epic: Combat Systems

**Status:** `draft`

**Goal:** Team-based combo mechanics and AI opponent behavior that extend the Core Rules Engine into fully playable PvE, co-op, and PvP battles.

## Problem / Opportunity

The Core Rules Engine resolves intents deterministically, but a battle needs more than basic card play. Players must be able to coordinate synergy combos with allies, and AI opponents must take turns without human input. These systems are the difference between a working rules engine and a playable game. They also introduce the most complex edge cases: combo expiry across turns, fizzle on condition change, team scope versus global scope, and AI pass-order heuristics. This epic isolates that complexity so it can be specified, implemented, and tested after the core is solid.

## Scope

- **Combo system:** Synergy slot staging, pairing by colour, combo effect execution, expiry on turn boundary, fizzle on condition change, replacement of held slots
- **Team scope:** comboScope configuration ('team' or 'any') — whether an opponent can pair with your slot; default 'team'; implications for PvE and PvP synergy card viability
- **New cooperative cards and effects:** Ember, Mend, SHIELD_TEAM, and any other cooperative effects defined in coop_skirmish
- **EnemyPolicy:** AI intent selection with deterministic pass order — close existing combo, open new slot, play action card, end turn
- **AI targeting:** livingEnemies(src) for targeting, livingAllies(src) for team effects (including source)
- **Combo-related events:** SynergyExpired, SynergyFizzled, ComboFired
- **CardPlayed extension:** row: 'synergy', destination: 'exhaust' for combo plays
- **BlockGained.targetId:** Team shielding that grants block to allies other than source
- **CardsDrawn redaction:** cardIds as string array or null plus count, allowing server-side redaction for other viewers

## Out of Scope

- Core resolution, phase machine, basic effects, conditions, energy costs — see Core Rules Engine epic
- Session layer auto-phase advancement, seat management, hidden information views
- WebSocket rooms, reconnect, turn timer, wire protocol
- Client renderer, event animation, input flow, targeting UI
- Balancing and tuning of card values, deck contents, HP/energy numbers
- shared_skirmish final deck contents (placeholder used)

## Success Criteria

- [ ] Two allies can stage same-colour cards; combo effect fires with slot A's owner as source and their first living enemy as target
- [ ] A synergy slot staged on turn T survives intervening turns and expires at T+1's boundary
- [ ] A condition that turns false before pairing emits SynergyFizzled for both slots
- [ ] Staging a second slot while holding one replaces the old slot and emits SynergyExpired
- [ ] comboScope: 'team' prevents cross-team pairing; comboScope: 'any' allows it
- [ ] EnemyPolicy passes in order: close combo, open slot, action card, end turn; deterministic and replayable
- [ ] CardsDrawn supports redaction: cardIds is null for non-drawing viewers with count preserved
- [ ] BlockGained.targetId correctly applies team shields to living allies other than source
- [ ] All combo and AI behavior is deterministic and produces identical event logs on replay
- [ ] Each RejectReason is returned for its exact condition, with state untouched

## Sub-features / Phases

| # | Name | Description | Size |
|---|------|-------------|------|
| 1 | Synergy Slot Mechanics | Staging, replacement, expiry on turn boundary | small |
| 2 | Combo Resolution | Pairing by colour, combo effect execution, ComboFired event, source/target resolution | medium |
| 3 | Combo Fizzle and Edge Cases | Condition change before pairing, SynergyFizzled event, slot cleanup | small |
| 4 | Team Scope Configuration | comboScope 'team' vs 'any', implications for game modes, synergy card viability | small |
| 5 | Cooperative Cards and Effects | Ember, Mend, SHIELD_TEAM, BlockGained.targetId, coop_skirmish deck | medium |
| 6 | EnemyPolicy AI | Intent selection, pass ordering, targeting, deterministic behavior | medium |
| 7 | Draw Redaction | CardsDrawn.cardIds nullable with count, per-viewer filtering | small |

## Dependencies

**Upstream:**
- Core Rules Engine epic must be complete — this epic extends resolve(), BattleState, and Combatant

**Downstream:**
- Session layer (integrates combos into phase loop, handles AI turns via EnemyPolicy)
- Server layer (broadcasts combo events, redacts draws per seat)
- Client layer (animates combo effects, renders synergy strip, shows expiry/fizzle)

## Risks and Assumptions

- **Assumption:** comboScope: 'team' is the correct default. The SPEC notes this makes synergy cards useless in PvE and PvP unless the deck is redesigned or scope changed. This is marked as an open question that may need to-questionnaire validation with the designer.
- **Risk:** The shared_skirmish deck is undefined; placeholder content may misrepresent PvP balance.
- **Risk:** EnemyPolicy pass ordering may need tuning once real gameplay feedback arrives; the epic should lock in deterministic structure but not over-tune heuristics.
- **Risk:** Combo expiry timing interacts with turn number logic (which increments on activeIndex wrap). Edge cases where a combatant dies and the turn count behaves unexpectedly could affect expiry.

## Further Notes

- The SPEC defines several open questions that this epic should surface for validation: cross-team pairing, whose stats apply to combo effects, whether SHIELD_TEAM applies frail.
- EnemyPolicy is deterministic; same seed plus same game state produces same AI intent. This preserves replay integrity.
- CardPlayed events for synergy plays use row: 'synergy' and destination: 'exhaust' — the client animator will need to handle this.
- The combo system must integrate cleanly with getValidActions so that unavailable synergy rows show correct unavailableReasons.
