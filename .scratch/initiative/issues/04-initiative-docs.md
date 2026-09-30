# 04: Initiative docs and ADR

Type: task
Status: resolved
Blocked by: 01

Spec: [Docs](../spec.md#docs-04)

## What to build

- CONTEXT.md:
  - New terms: **Round** (one pass through the initiative order; `turnNumber` counts rounds), **Initiative** (d20 + class bonus, re-rolled each round, public, with the tie rules) and **Turn order**.
  - Update **Class** (initiative bonus now drives turn order), **Block** (the round wrap is the end of the initiative order), **Belief state** (the public seed includes initiative) and **Balance run** (the first mover is the round-1 initiative winner; the seat swap no longer decides who acts first).
- ADR 0008 in `docs/adr/`, `0008-initiative-rerolled-each-round.md`: initiative is re-rolled each round from the battle RNG, stored in battle state and passed flat through the spec. Rejected: fixed seat order, one roll per battle, and a weighted shuffle with no visible roll. Link it from CONTEXT.md's ADR list.
- SPEC.md and ARCHITECTURE.md: fix any wording that describes seat-order turns.
- `.scratch/classes/map.md`: point the two "not yet specified" initiative and tracker lines at `.scratch/initiative/`.

## Acceptance criteria

- [ ] No doc still describes turn order as seat order.
- [ ] ADR 0008 is linked from CONTEXT.md.

## Comments

- Implemented.
