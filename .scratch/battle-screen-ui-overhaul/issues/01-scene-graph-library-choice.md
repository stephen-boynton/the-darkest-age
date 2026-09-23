Type: grilling
Status: resolved

## Question

Which canvas scene-graph library should the battle screen render against — **Konva** or **PixiJS** (or another candidate, if research surfaces one) — and why?

This is the foundational epic: every other ticket on this map (rendering architecture, interaction/animation, testing strategy, migration plan) depends on the library's actual API shape, so it should resolve first.

Facts to gather (dispatch the `research` skill rather than guessing):
- Scene-graph model, text/image node support, and TypeScript support for each candidate.
- Native drag-and-drop / hit-testing support (relevant to the interaction epic).
- Built-in tweening/animation support vs needing a separate library (relevant to the animation epic).
- Bundle size and rendering backend (Canvas2D vs WebGL) — and whether WebGL has any downside for a two-laptop LAN playtest.
- Headless/testing story (jsdom compatibility, or lack thereof) — the current screen is tested under `node:test` + jsdom (`test/battle-screen.test.ts`, `test/card-view.test.ts`); losing that would be a real cost.
- License and maintenance status.

This ticket is coarse by design — expect it to be broken down further (e.g. into a research ticket plus a follow-up decision ticket) before being resolved.

## Answer

**Konva**, over PixiJS and (ruled out without a close look) Fabric.js/Two.js.

Full sourced comparison: [Konva vs PixiJS research](01-research-konva-vs-pixijs.md).

Deciding factors:
- **Drag-and-drop and hit-testing are built into Konva** (`draggable: true`, automatic shape-accurate hit testing) and **absent from PixiJS** (hand-rolled from raw pointer events, bounding-box hit test by default). This ticket exists specifically to support drag-to-play and a drawn targeting line — Konva's built-ins map directly onto both.
- **Tweening is built into Konva** (`Konva.Tween`/`Konva.Animation`) and **absent from PixiJS** (pushes toward GSAP or unofficial plugins). Directly relevant to replacing the project's fixed-timestep event player with real motion.
- **Bundle size**: Konva ≈53kB gzip / 0 runtime deps vs PixiJS ≈255kB gzip / 10 runtime deps.
- PixiJS's core advantage — WebGL-backed throughput at high node counts — is irrelevant here: the battle screen renders a handful of combatant panels and a hand of at most a few cards, nowhere near the scale where that matters.
- Both are MIT-licensed and actively maintained (both had releases within the week of research); license/maintenance was a wash, not a deciding factor.
- Fabric.js and Two.js were considered and dropped: Fabric.js occupies the same Canvas2D-interactive-object niche as Konva with no distinguishing capability; Two.js is smaller and less capable. Neither earns a place as a genuine third option.

**Known risk carried forward, not resolved here**: neither library plays cleanly with the project's current jsdom-based test setup (`test/battle-screen.test.ts`, `test/card-view.test.ts` will not survive the move as-is regardless of which library was picked). This is explicitly the [Testing and accessibility strategy](04-testing-and-accessibility-strategy.md) ticket's problem to solve, not reopened here.

