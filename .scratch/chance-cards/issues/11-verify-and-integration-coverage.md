# 11: Verify and integration coverage for Roll cards

Type: grilling
Status: resolved
Blocked by: 01, 02, 06, 07, 08

## Question

What must ADR 0004's repository-level checks (the `verify` chain, `test/integration-round-trip.test.ts`, `test/card-editor-canonical-round-trip.test.ts`, content validation and replay tests) add so that Roll cards and HP loss are covered end to end: editor → canonical files → `validateContent` → rules → session → client?

- Which seams need a Roll-card case, and which are already covered by the per-ticket unit tests (01, 02, 06, 07, 08)?
- Does replay determinism need its own Roll coverage (a Roll in the replay coverage test, forced outcomes never leaking into real play)?
- Does `DieRolled` need a protocol/session-view check (public, unredacted, survives the wire)?

## Answer

Resolved by grilling on 2026-09-28. Every check lands inside the existing `verify` steps (root tests, editor Vitest). The `verify` script, the bundle-boundary scan and ADR 0004 are unchanged.

- **Repository round trip** (`test/integration-round-trip.test.ts`). A second test: the editor stores save a Reckless Blow-shaped card (a Roll with a success branch and a `loseHp` failure branch) and a deck. They load through `validateContent` and play once through `resolve()` on the real rng. The test asserts `CardPlayed` → `DieRolled` → the events of the branch that `success` names, and none from the other branch. It doesn't use forced outcomes: that seam is rules-internal, and branch coverage belongs to the rules unit tests ([Roll effect schema and resolution](01-roll-effect-schema.md)).
- **Editor canonical round trip** (`test/card-editor-canonical-round-trip.test.ts`). One test with two cards that load deep-equal to what was saved:
  - a Gambit Guard shape `[block, roll{d4, 3+, [block, draw]}]`, which covers list order, a plain effect before the Roll, a multi-effect branch and `draw`;
  - a Reckless Blow shape, which covers the failure branch and `loseHp`.

  The draft behaviours (an unticked failure branch keeps its contents, no silent drops on load, menu filtering) stay in the editor's Vitest draft tests ([Card-editor authoring for Roll](06-editor-roll-authoring.md)).
- **Replay** (`test/replay.test.ts`). The coverage test's driven game reaches `DieRolled` with both a hit and a miss. A new test checks that a battle where a planner-profile AI seat holds Chance cards replays byte-identically from its initial state. This is the guard that the planner's forced outcomes and search never move the real `rngState`. The existing planner replay test uses decks with no Rolls, so it can't catch that.
- **Session view** (`test/session-view.test.ts`). `redactEventsForViewer` passes `DieRolled` through unchanged for every seat. `test/protocol.test.ts` only validates client messages, so it gets nothing.
- **Shipped content** (`test/content.test.ts`). Mirroring the Sharpshot/Fireball test, the shipped catalog carries Wild Swing, Reckless Blow, Gambit Guard and the `warden_chance` deck. The test pins ids and shapes (die, Hit number, branch effect kinds), never amounts, so the build can retune within the 45–55% band ([Starter Chance cards](08-starter-chance-cards.md)). Their art is already covered by the existing "every shipped card has authored art" test.
- **Balance smoke.** No addition: `rolls > 0` on the `chance-warden` preset is already [Balance-run roll metrics](07-balance-roll-metrics.md)' rule.
- **Client presentation.** Tested within the build tickets for [Chance card face and roll readout](05-card-face-and-roll-readout.md): `battle-view-model` and `event-batch-animator` tests driven by a fixture `DieRolled`. No repository-level client end-to-end check: none exists for any other event, and the replay and session-view checks already prove the event reaches the client intact.
