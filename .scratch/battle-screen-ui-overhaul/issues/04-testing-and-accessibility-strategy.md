Type: grilling
Status: resolved
Blocked by: 01

## Question

Moving the battle screen from DOM elements to canvas drawing breaks the current testing and accessibility posture — what replaces it?

Concretely:
- `test/battle-screen.test.ts` and `test/card-view.test.ts` currently assert against real DOM (jsdom): turn header text, combatant panel contents, hand button states/disabled-reasons, targeting mode, event floats. A canvas-rendered screen has no DOM to query. What does the equivalent coverage look like — asserting against the scene-graph's own node tree/state, a snapshot approach, or something else — and does the chosen library (ticket 01) support that headlessly?
- The current screen has real accessibility: `aria-label`, `role="list"` on the hand, semantic buttons with disabled reasons. Canvas has none of this for free. Is accessibility explicitly out of scope for this rewrite (reasonable given this is a two-person LAN playtest tool, not a shipped product), or does some minimum (e.g. an off-screen live region announcing state) need to be designed in?

This decision should be recorded as one of the "Not yet specified" items this map flagged (whether an ADR is warranted) once it resolves — losing jsdom-testability and accessibility is a real, hard-to-reverse trade-off worth writing down.

## Answer

**Testing: keep automated coverage, retarget at a new state/view-model layer, skip canvas rendering entirely.**

Both `battle-screen.ts` and `card-view.ts` are split so the DOM/Konva-independent parts — turn state, targeting mode, per-combatant panel data, hand contents, and per-card state (playable/disabled + reason, hover, selected) — become plain data (a view-model), computed the same way `commit()`/`renderPanels()` do today but with no DOM or Konva node construction mixed in. A thin Konva rendering layer then draws that data; it isn't unit-tested. `test/battle-screen.test.ts` and `test/card-view.test.ts` are rewritten to assert against the view-model's plain-data output instead of querying jsdom — same coverage surface as today (turn header content, disabled-reasons, targeting mode, hand contents), just one layer removed from the DOM. This sidesteps the `canvas` native-binding devDependency entirely (ticket 01's research flagged Konva v10 dropped default Node support and needs `canvas` + a container-less `Stage` for any headless rendering test) — no native build tooling enters the test suite.

Event floats and other tween-driven feedback (damage numbers, panel reactions, bar fills) are tested at the trigger boundary: the state/event layer emits plain-data "visual effect requests" (e.g. `{ kind: 'float', text: '+3', slot: X }`) for a given event batch, and tests assert on that emitted sequence — the same assertions today's DOM tests make on float text/position, just captured before `Konva.Tween` touches it. The tween/animation playback itself (easing, timing, visual result) is not unit-tested; that's a rendering concern, same status as the rest of the Konva layer.

This is additive to ticket 02's rendering architecture (Rendering architecture): ticket 02 describes `BattleView`/`PublicCombatantView` mapping onto scene-graph nodes; this ticket adds an explicit intermediate view-model stage between that server data and the Konva nodes, specifically so the mapping logic is testable without canvas.

**Accessibility: explicitly out of scope.**

`aria-label`, `role="list"`, and semantic disabled-button reasons are dropped along with the rest of the DOM. No off-screen live region or other minimum is built. Rationale: this is a two-person LAN playtest tool, not a shipped product, and no screen-reader or keyboard-only user is in the actual audience. This is a conscious, hard-to-reverse trade-off, not an oversight — to be written down in the canvas-rendering ADR (Write ADR: canvas rendering decision).
