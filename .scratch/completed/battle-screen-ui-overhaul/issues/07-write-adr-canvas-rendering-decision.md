Type: task
Status: resolved

## Question

Write an ADR recording the decision to move the battle screen's rendering from DOM+CSS to a **Konva** canvas scene graph (resolved in [Scene-graph library choice](01-scene-graph-library-choice.md)).

This clears all three of `domain-modeling`'s ADR bar: hard to reverse (a full rewrite of `battle-screen.ts`/`card-view.ts`'s rendering model), surprising without context (departs from the DOM-only presentation style `ARCHITECTURE.md` currently describes, and from the "nothing in the game imports a framework" boundary's spirit even though Konva is a rendering library, not a component framework), and a real trade-off with named alternatives (PixiJS, Fabric.js, Two.js, staying DOM+CSS).

Use the format in `docs/agents/domain.md` / the `domain-modeling` skill's `ADR-FORMAT.md`. File it under `docs/adr/` following the existing numbering (`ADR 0001`–`0004` already exist — this is `ADR 0005`). Content should draw on ticket 01's research file and answer directly; no new research needed.

## Answer

Filed [ADR 0005: Konva canvas rendering for the battle screen](../../../docs/adr/0005-konva-canvas-rendering-for-battle-screen.md). Records the Konva-over-PixiJS decision (with Fabric.js/Two.js and staying DOM+CSS as considered-and-rejected options) drawing directly on ticket 01's research, plus two consequences worth calling out for future readers: Konva's Node-testing story pushed the testing-strategy ticket toward a view-model split rather than adopting the native `canvas` dependency, and moving text/art into the canvas stage drops browser-native accessibility affordances (already a conscious trade-off per the testing-and-accessibility-strategy ticket).
