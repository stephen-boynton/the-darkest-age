# Battle screen UI overhaul — map

## Destination

A decided UI architecture and spec for the battle screen (`index.html`, `src/client/battle-screen.ts`, `card-view.ts`, `card-art.ts`, `event-batch-animator.ts`): moving its presentation from DOM+CSS onto a canvas scene graph (Konva or PixiJS), fixing the viewport-height overflow that hides enemy/ally panels, adding drag-to-play and a drawn targeting line, and fixing the missing card art data — ready to hand off for implementation. Planning only; no code changes land as part of this map.

## Notes

- Domain: `CONTEXT.md` (client is presentation-only; never calls `resolve()`; server-authoritative views) and `ARCHITECTURE.md` (import direction, "nothing in the game imports Svelte or any framework" boundary pinned by `test/integration-round-trip.test.ts`, ADR 0004).
- Scope is the battle screen only — not the card editor (separate Svelte app) and not a lobby screen (none exists).
- Standing decisions (see below) every ticket should treat as fixed unless a ticket explicitly reopens one:
  - No component framework (React/Svelte/etc.) for the game client.
  - No CSS utility framework (Tailwind/UnoCSS) — moot once rendering moves to canvas, but stays the rule for anything that remains DOM (e.g. the connection-status line).
  - Desktop/laptop browser windows only (two Macs on a LAN playtest); no mobile/touch target.
  - Click-card → click-target selection stays as a fallback alongside drag-and-drop.
- Every epic ticket here is intentionally coarse — the user will break each down further before implementation. Call the Skill tool for "grilling" and "domain-modeling" when resolving one; call it for "research" first where a ticket says so.

## Decisions so far

- [Scene-graph library choice](issues/01-scene-graph-library-choice.md): **Konva**, over PixiJS (no built-in drag/hit-test/tween, 5x the bundle size for irrelevant WebGL throughput at this scale) and Fabric.js/Two.js (no distinguishing capability). Sourced comparison: [research](issues/01-research-konva-vs-pixijs.md). Known carried-forward risk: neither library plays cleanly with the project's current jsdom test setup — punted to the testing-strategy ticket.
- [Rendering architecture](issues/02-rendering-architecture.md): new region layout — enemy row (top, up to 4 slots), center play area (persistent last-played-card slot per combatant, driven by `CardPlayed` events), synergy strip, own-status+ally cluster (bottom, above hand), hand. Fixed-aspect logical stage scaled to fit the window (fixes the overflow bug directly). One `Konva.Layer` per region. Connection-status line stays DOM. Card art loading moves to `Konva.Image` wrapping a loaded `HTMLImageElement`, preserving the existing one-shot fallback-to-card-back contract.
- [Interaction and animation layer](issues/03-interaction-and-animation-layer.md): drag-to-play (drop on combatant = action row + target, drop on synergy strip = stage synergy; single-target only, multi-target action cards stay click-then-click) coexists with click-then-click via shared cancel-on-drag-start state; invalid drops get a return tween, not an instant snap. A single aim line (replacing the text hint) is live in both click and drag modes, snapping to the hovered valid target. Feedback tweens (floats, panel reaction, bar fills) ship together in v1, all via `Konva.Tween` — no separate animation library. `event-batch-animator.ts`'s fixed-per-event timestep is kept as-is, unaware of tween durations.
- [Testing and accessibility strategy](issues/04-testing-and-accessibility-strategy.md): keep automated tests, but split `battle-screen.ts`/`card-view.ts` into a plain-data view-model layer (turn/targeting/panel/hand/card state) tested directly, with a thin untested Konva rendering layer on top — avoids the `canvas` native-binding devDependency entirely. Event floats/tweens tested at the trigger boundary (emitted "visual effect request" data), not through actual tween playback. Accessibility (`aria-label`, `role="list"`, disabled-reasons) is explicitly dropped — two-person LAN playtest tool, no target audience for it — to be recorded as a conscious trade-off in the canvas-rendering ADR.
- [Migration and rollout plan](issues/05-migration-and-rollout-plan.md): full rewrite in one pass (single branch/PR), not an incremental or flagged port — codebase is under 900 lines total, two-person LAN playtest tool, git is the rollback path. Build order: view-model layer first, then Konva rendering layer, then interaction/animation layer. DOM version replaced outright, no runtime toggle, no dual-renderer coexistence, no separate acceptance checklist beyond what tickets 01–04 and 07 already carry.
- [Card art data fix](issues/06-card-art-data-fix.md): fixed directly (independent of the canvas rewrite). All 7 shipped cards now carry `art_family`/`art_tier` (e.g. `attack` → `Attack_Card_1`); required adding those fields to the `CardDefinition` schema and `catalog.ts` validation, which had been silently stripping them. Added the missing real-art packaging test coverage the ticket called for.
- [Write ADR: canvas rendering decision](issues/07-write-adr-canvas-rendering-decision.md): filed as [ADR 0005](../../docs/adr/0005-konva-canvas-rendering-for-battle-screen.md), recording the Konva-over-PixiJS decision, considered alternatives, and the two consequences (Node-testing native-binding cost, lost DOM accessibility affordances) for future readers.

## Not yet specified

- Exact resize/scaling math for the canvas stage across different laptop window sizes (depends on the rendering-architecture epic).
- Exact tween durations/easing curves and `perEventMs` tuning (behavior and model are decided per the interaction/animation epic; only numeric constants are left, deferred to implementation).

## Out of scope

- Mobile/touch input and phone/tablet layout — deferred as a different problem; not part of this destination.
- CSS utility frameworks (Tailwind/UnoCSS) for any surface.
- A component framework (React/Svelte/etc.) for the game client.
- Card editor UI changes (separate Svelte app, already has its own UI).
- Creating new art assets — only wiring existing `src/art/` files to card metadata.
