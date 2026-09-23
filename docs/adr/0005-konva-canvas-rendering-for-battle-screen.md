# ADR 0005: Konva canvas rendering for the battle screen

Status: Accepted

## Context

The battle screen (`index.html`, `src/client/battle-screen.ts`, `card-view.ts`, `card-art.ts`, `event-batch-animator.ts`) currently renders as DOM + hand-written CSS. This has a live viewport-height overflow bug that hides enemy/ally panels, and the planned drag-to-play interaction plus a drawn targeting line are awkward to build on DOM+CSS. The team decided to move the battle screen's rendering onto a canvas scene-graph library — a full rewrite of its rendering model, and a departure from the DOM-only presentation style described in `ARCHITECTURE.md`.

## Decision

Render the battle screen with **Konva**, not PixiJS (the only other genuine contender; Fabric.js and Two.js were ruled out without a close look — see the sourced comparison linked below).

Konva ships built-in draggable nodes with shape-accurate hit testing (PixiJS requires hand-rolling the drag state machine and opting into precise hit areas), and built-in tweening via `Konva.Tween`/`Konva.Animation` (PixiJS ships only a bare ticker and pushes teams toward GSAP or an unofficial plugin). These map directly onto this rewrite's two drivers: drag-to-play with a drawn targeting line, and replacing/augmenting the fixed-timestep event player (`event-batch-animator.ts`) with real motion. Konva is also ~5x smaller gzipped (~53 kB vs ~255 kB) with zero runtime dependencies, and its Canvas2D-only model is architecturally simpler than PixiJS's WebGL/WebGPU pipeline — headroom this project, a two-player card game with a few dozen on-screen nodes, doesn't need.

Full sourced comparison: [Konva vs PixiJS research](../../.scratch/battle-screen-ui-overhaul/issues/01-research-konva-vs-pixijs.md).

## Considered Options

- **PixiJS** — WebGL/WebGPU-backed, built for high node-count/GPU-scale rendering. Rejected: that throughput is irrelevant here, and it lacks Konva's built-in drag/hit-testing/tweening, pulling in extra dependencies (GSAP or a community tween plugin) to match Konva's out-of-the-box capability.
- **Fabric.js** — occupies the same Canvas2D interactive-object niche as Konva with no distinguishing capability for this use case. Not considered a genuine third option.
- **Two.js** — smaller community, positioned as a renderer-agnostic drawing API rather than a game/interaction-focused scene graph; lacks the drag/hit-testing/tweening depth this rewrite needs. Not considered a genuine third option.
- **Staying DOM + CSS** — rejected as the status quo that motivated this decision: it's the direct cause of the viewport-overflow bug and doesn't support drag-to-play or a drawn targeting line without substantial hand-rolled hit-testing and drag logic.

## Consequences

- Konva dropped default Node.js support as of v10 and requires a native canvas backend (`canvas` or `skia-canvas`) rather than the project's existing `node:test` + jsdom setup — neither candidate was jsdom-compatible, but this is a real, known cost of the choice. The [testing and accessibility strategy](../../.scratch/battle-screen-ui-overhaul/issues/04-testing-and-accessibility-strategy.md) ticket addresses this by splitting `battle-screen.ts`/`card-view.ts` into a tested plain-data view-model layer with an untested thin Konva rendering layer on top, avoiding the native-binding dependency entirely rather than adopting it.
- Text, card art, and all other battle-screen visuals move from DOM elements to canvas-drawn nodes (`Konva.Text`, `Konva.Image` wrapping an `HTMLImageElement`), so browser-native accessibility affordances (`aria-label`, focus outlines, screen-reader text nodes) are lost for anything rendered inside the Konva stage. This is a deliberate, recorded trade-off for a two-person LAN playtest tool with no accessibility target audience (see the testing and accessibility strategy ticket).
- The connection-status line remains DOM, so it is unaffected by this decision.
