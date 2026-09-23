Status: ready-for-agent

## Problem Statement

The battle screen's current code (`src/client/battle-screen.ts`, `src/client/card-view.ts`) mixes turn/targeting/panel/hand state directly into DOM construction and mutation. The battle screen is moving off DOM onto a Konva canvas scene graph (see [ADR 0005](../../docs/adr/0005-konva-canvas-rendering-for-battle-screen.md) and the sibling epic `battle-screen-konva-rendering`), and canvas has no queryable tree the way jsdom does — `test/battle-screen.test.ts` and `test/card-view.test.ts` today assert against real DOM nodes (turn header text, combatant panel contents, hand button states/disabled-reasons, targeting mode, event floats), and that coverage has no equivalent once rendering moves to Konva.

Without separating the state computation from the DOM-building, the rewrite either loses this automated coverage outright or drags a `canvas` native-binding devDependency into the test suite to render Konva headlessly.

## Solution

Split `battle-screen.ts` and `card-view.ts` into a plain-data view-model layer and a rendering layer, and land the view-model layer first, independently of the Konva work. The view-model computes exactly what `commit()`/`renderPanels()` compute today — turn state, targeting mode, per-combatant panel data, hand contents, per-card state (playable/disabled + reason, hover, selected) — as plain data, with no DOM or Konva node construction mixed in. Automated tests assert against this plain-data output directly, giving the rewrite the same coverage surface it has today (turn header content, disabled-reasons, targeting mode, hand contents) one layer removed from the DOM, and without ever constructing a canvas.

Event floats and other tween-driven feedback (damage numbers, panel reactions, bar fills) are captured the same way: the view-model layer emits plain-data "visual effect requests" (e.g. `{ kind: 'float', text: '+3', slot: X }`) for a given event batch. Tests assert on that emitted sequence — the same assertions today's DOM tests make on float text/position, just captured before any tween touches it.

This epic delivers the view-model layer and its tests only. It does not render anything to a canvas — that is the `battle-screen-konva-rendering` epic, which consumes this layer's output. It does not add drag-to-play, the aim line, or tween playback — that is the `battle-screen-interaction-animation` epic.

## User Stories

1. As a developer maintaining the battle screen, I want turn/targeting/panel/hand state computed as plain data, so that I can test it without a DOM or canvas.
2. As a developer maintaining the battle screen, I want the view-model to compute the same turn header content as today, so that no behavior regresses when rendering later moves to Konva.
3. As a developer maintaining the battle screen, I want the view-model to compute per-card playable/disabled state with the existing disabled-reason strings, so that hand card affordances are unchanged for players.
4. As a developer maintaining the battle screen, I want the view-model to compute targeting mode (active/inactive, valid targets) as plain data, so that the future aim line and future click-then-click flow can both consume one source of truth.
5. As a developer maintaining the battle screen, I want the view-model to compute per-combatant panel data (HP, energy, status effects, deck/discard counts) for both the enemy row and the own-status+ally cluster, so that the rendering layer has everything it needs without touching `BattleView` directly.
6. As a developer maintaining the battle screen, I want the view-model to compute hand contents and hand card ordering exactly as today, so that hand rendering is unchanged.
7. As a developer maintaining the battle screen, I want the view-model to emit a plain-data visual-effect-request sequence for each processed event batch (floats, panel reactions, bar-fill deltas), so that the future tween layer has a well-defined input and the effect *triggering* logic stays unit-tested independently of tween playback.
8. As a developer maintaining the battle screen, I want `card-art.ts`'s pure `resolveCardArt` left untouched, so that card-art resolution logic isn't disturbed by this refactor.
9. As a developer maintaining the battle screen, I want `event-batch-animator.ts`'s fixed-per-event timestep left untouched, so that event playback pacing isn't disturbed by this refactor.
10. As a developer running `pnpm test`, I want the rewritten `test/battle-screen.test.ts` and `test/card-view.test.ts` to assert against the view-model's plain-data output, so that the suite keeps its current coverage surface without adding `canvas` as a devDependency.
11. As a developer picking up the next epic (Konva rendering), I want the view-model's output shape to be exactly what the rendering layer needs to map into scene-graph nodes, so that the rendering epic can consume it directly rather than re-deriving state from `BattleView`.

## Implementation Decisions

- `battle-screen.ts` and `card-view.ts` are split into two parts each: a view-model module (state computation, framework-agnostic) and a rendering module (DOM/Konva-specific). This epic ships only the view-model half; the existing DOM rendering half keeps working against it until the `battle-screen-konva-rendering` epic replaces it.
- The view-model computes, as plain data:
  - Turn state (whose turn, turn number, end-turn availability).
  - Targeting mode: whether targeting is active, the source card/row, and the set of currently-valid targets.
  - Per-combatant panel data for every seat: HP, energy/action-row availability, status effects, deck/discard counts — split by team the same way `renderPanels` splits today (enemy vs. own-status+ally cluster), matching the region model already decided in the `battle-screen-konva-rendering` epic's rendering-architecture ticket.
  - Hand contents: for each card, its definition, playable/disabled state and disabled-reason string, hover state, and selected state.
  - A per-event-batch sequence of visual-effect-request records (e.g. `{ kind: 'float', text, slot }`, panel-reaction requests, bar-fill delta requests) derived from the same event data `event-batch-animator.ts` already processes.
- `card-art.ts`'s `resolveCardArt` (metadata → URLs) is unchanged; it is already pure and framework-agnostic and is consumed by the view-model, not altered by it.
- `event-batch-animator.ts`'s fixed-per-event-timestep model is unchanged. This epic only adds the visual-effect-request emission on top of the events it already processes; timing/pacing logic is untouched.
- No new server data is introduced or required — the view-model is computed entirely from `BattleView`/`PublicCombatantView` (already delivered to the client) and locally-tracked event-history state (e.g. last-played-card-per-combatant), matching the client's existing "never calls `resolve()`" boundary (`CONTEXT.md`).
- This epic does not touch `index.html`, does not introduce Konva as a dependency, and does not change any rendered output — the existing DOM rendering keeps running against the new view-model's output, so the battle screen remains playable and testable in its current (DOM) form throughout this epic.

## Testing Decisions

- Good tests here assert on the view-model's plain-data output (turn header content, disabled-reasons, targeting mode, hand contents, emitted visual-effect-request sequences) — never on DOM structure, Konva node structure, or tween playback, since none of those exist inside this epic's scope and asserting on them would test the next epic's implementation details instead of this one's behavior.
- `test/battle-screen.test.ts` and `test/card-view.test.ts` are rewritten to import and call the new view-model functions directly, replacing their current jsdom queries, while preserving the same coverage surface: turn header text, combatant panel contents, hand button states/disabled-reasons, targeting mode, and event floats — now asserted as data instead of DOM.
- Prior art: the current `test/battle-screen.test.ts` and `test/card-view.test.ts` already enumerate the exact behaviors above against jsdom; this epic's test rewrite is a direct one-to-one retargeting of those same assertions onto the view-model's return values.
- Tween/animation playback (easing, duration, visual motion) is explicitly not under test in this epic — it doesn't exist yet, and even once built (in the `battle-screen-interaction-animation` epic) it remains a rendering concern that stays untested per that epic's own testing decisions.

## Out of Scope

- Any Konva/canvas rendering of the view-model's output — covered by the `battle-screen-konva-rendering` epic.
- Drag-to-play, the aim line, and feedback tween implementation — covered by the `battle-screen-interaction-animation` epic.
- Accessibility affordances (`aria-label`, `role="list"`, live regions) — explicitly out of scope for the whole rewrite per the `battle-screen-ui-overhaul` map and [ADR 0005](../../docs/adr/0005-konva-canvas-rendering-for-battle-screen.md).
- Changing `event-batch-animator.ts`'s timing model or `card-art.ts`'s resolution logic.
- Removing or replacing the current DOM rendering — it keeps running against the new view-model until the rendering epic replaces it.

## Further Notes

- This is the first of three sequenced epics from the `battle-screen-ui-overhaul` map's build order (decided in that map's [migration and rollout plan](../battle-screen-ui-overhaul/issues/05-migration-and-rollout-plan.md)): view-model layer first (this epic), then `battle-screen-konva-rendering`, then `battle-screen-interaction-animation`. All three land in a single branch/PR per that decision — this spec exists as an independently reviewable unit of work, not a separately shippable increment.
- Source decisions: [Rendering architecture](../battle-screen-ui-overhaul/issues/02-rendering-architecture.md) (region/data-mapping shape the view-model's panel data must match) and [Testing and accessibility strategy](../battle-screen-ui-overhaul/issues/04-testing-and-accessibility-strategy.md) (the view-model/testing decision this epic directly implements).
