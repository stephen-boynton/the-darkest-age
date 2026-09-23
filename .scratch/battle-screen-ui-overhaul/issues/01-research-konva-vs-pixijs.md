# Research: Konva vs PixiJS for the battle-screen canvas rewrite

**Context.** The battle screen currently renders as DOM + hand-written CSS (`src/client/battle-screen.ts`, `src/client/card-view.ts`, `index.html`), driven by a fixed-timestep event player (`src/client/event-batch-animator.ts`). The team decided to move rendering onto a canvas scene-graph library to fix a viewport-height overflow bug and to support drag-to-play cards plus a drawn targeting line. Constraint: no component framework (React/Svelte/Vue) — a rendering/interaction library only. This doc compares Konva and PixiJS against six axes, sanity-checks for a third contender, and gives a recommendation.

Data pulled 2026-09-22 directly from npm registry API, GitHub API, and official docs (WebFetch failed against bundlephobia.com's JS-rendered page and returned 403 on npmjs.com's page, so bundle size and download counts below come from the npm registry/download-counts APIs and Bundlephobia's underlying JSON API, both primary/first-party endpoints, not blog posts).

---

## 1. Scene-graph model & TypeScript support

**Konva.** Hierarchy is `Stage → Layer → Group → Shape` (Rect, Circle, Text, Image, Path, etc. are all first-class `Konva.Shape` subclasses); each `Layer` is backed by its own `<canvas>` element, and shapes are plain objects with getter/setter-style attributes (`node.x(10)`, `node.draggable(true)`). Text is `Konva.Text` (canvas-rendered, not DOM), images are `Konva.Image` wrapping an `HTMLImageElement`/`ImageBitmap`. Source: https://konvajs.org/docs/

TypeScript: Konva is built with its own build producing `./lib/index.d.ts` shipped in the package itself (confirmed in `package.json`'s `"types"` field — no `@types/konva` needed, no community package). Source: https://github.com/konvajs/konva (package.json), https://konvajs.org/docs/faq.html

**PixiJS.** Hierarchy is `Application → Stage (Container) → Container/Sprite/Text/Graphics/Mesh`, a classic retained scene graph where `Container` is the composable node and `Sprite`/`Text`/`Graphics` are leaf renderables; v8 is a full rewrite in TypeScript, and the npm package ships its own official `.d.ts` (no DefinitelyTyped package needed either). Source: https://pixijs.com/8.x/guides/basics/getting-started, https://github.com/pixijs/pixijs

**Verdict on this axis:** both ship first-party, actively-maintained TypeScript types — no material gap. Konva's model is closer to Canvas2D primitives; PixiJS's model is a GPU-batched scene graph with more node types (Mesh, Graphics, filters) which is more machinery than a simple battle screen needs.

## 2. Native drag-and-drop / hit-testing

**Konva.** Drag-and-drop is a first-class built-in feature: set `draggable: true` on any node and Konva handles pointer capture, movement, and emits `dragstart`/`dragmove`/`dragend`/`dragBoundFunc` events out of the box; drop-target detection (what a card was dropped onto) is not built in as a "drop zone" concept — the docs' own "Drop Events" pattern is: track drag position and manually test `Konva.Util.haveIntersection()` (rect-based) or query the target layer for shapes under the pointer on `dragend`. Hit testing itself is automatic (shape-accurate, not just bounding-box, via an internal hit-graph canvas) — Konva renders each shape to an offscreen hit-canvas so hit detection follows actual shape geometry, not just its bbox. Sources: https://konvajs.org/docs/drag_and_drop/Drop_Events.html, https://konvajs.org/docs/select_and_transform/Basic_demo.html, https://konvajs.org/docs/

**PixiJS.** No built-in `draggable` flag or drag/drop node API. The official examples page ships a canonical drag pattern built from pointer events (`pointerdown`/`pointermove`/`pointerup` with `eventMode: 'static'`), i.e., you write the drag state machine yourself (a few dozen lines, well-documented, but not built in). Hit testing is bounds-based by default; precise interaction needs an explicit `hitArea` (Circle/Rectangle/Polygon) or a custom `containsPoint` override for pixel-perfect testing — this is "extra code" in the same sense as Konva's drop-target code, but Konva ships automatic shape-accurate hit testing by default where Pixi ships bbox-by-default and precision is opt-in. Sources: https://pixijs.com/examples/events/dragging, https://pixijs.com/8.x/guides/components/events, https://pixijs.download/dev/docs/events.IHitArea.html

**Verdict:** Konva has a real edge here — drag itself is zero-code, and its default hit testing is already shape-precise. PixiJS requires hand-rolling both the drag interaction and (for anything not axis-aligned-rect-shaped, e.g., a card) the precise hit area. For "drag a card onto a target," both need custom code for the drop-target/target-line logic, but Konva starts from a stronger built-in baseline.

## 3. Built-in tweening/animation

**Konva.** Ships `Konva.Tween` (property tweening with easing presets: `Easings.EaseIn`, `BounceEaseOut`, etc., `onFinish` callbacks, `tween.play()/reverse()/pause()`) and a separate lower-level `Konva.Animation` for frame-by-frame callback-driven animation, both part of the core package — no extra dependency needed for interpolated moves, fades, or scale changes. Source: https://konvajs.org/docs/tweens/All_Controls.html (via https://konvajs.org/docs/), https://konvajs.org/docs/animations/Create_an_Animation.html

**PixiJS.** No built-in tweening. Core ships only a `Ticker` (a per-frame clock/event emitter) — interpolation is left entirely to the app or an ecosystem library. Common choices: GSAP (general-purpose, not Pixi-specific, needs manual `ticker`-driven `update()` wiring for some integrations), or Pixi-specific community plugins like `pixi-tween` or `pixi-actions`, none of which are officially maintained by the PixiJS org. Sources: https://github.com/Nazariglez/pixi-tween, https://github.com/srpatel/pixi-actions, https://gsap.com/community/forums/topic/27094-tween-doesnt-start-from-the-start-when-using-it-inside-pixijs-oncomplete-function/

**Verdict:** Clear Konva advantage for this project specifically — the battle screen already runs a fixed-timestep event player (`event-batch-animator.ts`) driving discrete animated transitions (card moves, HP changes, etc.); `Konva.Tween`/`Konva.Animation` map onto that need directly with zero new dependencies. PixiJS would require adopting GSAP or a third-party tween plugin as an additional dependency and additional integration surface.

## 4. Bundle size & rendering backend

Sizes below are gzipped, minified bundle size from Bundlephobia's data API (`https://bundlephobia.com/api/size?package=<name>`), at the current published versions as of 2026-09-22.

| | Version | Minified | Gzipped | Dependencies |
|---|---|---|---|---|
| **Konva** | 10.6.0 | 179,993 B | **53,893 B (~52.6 kB)** | 0 runtime deps (peer-optional `canvas`/`skia-canvas` for Node only) |
| **PixiJS** | 8.21.0 | 913,088 B | **261,014 B (~255 kB)**, plus two small chunks (~245 B, 180 B) | 10 runtime deps (eventemitter3, earcut, @xmldom/xmldom, ismobilejs, etc.) |

Source: https://bundlephobia.com/api/size?package=konva, https://bundlephobia.com/api/size?package=pixi.js (Bundlephobia's underlying API, since the rendered bundlephobia.com page itself returned 403 to the fetch tool)

**Rendering backend.**
- **Konva** renders exclusively to Canvas2D (`each Layer is a separate <canvas> element`) — no WebGL, no WebGPU, no fallback needed because there's only one backend. Source: https://konvajs.org/docs/
- **PixiJS v8** renders via WebGL or WebGPU, with an automatic WebGPU→WebGL fallback ("a nice fallback from GPU to GL" — the team explicitly built this so you don't have to branch your code). WebGPU is described by the Pixi team as feature-complete but browser-implementation-inconsistent, so WebGL is the recommended default for production. **v8 currently has no Canvas2D renderer** — it was dropped in the v8 rewrite and the team has only discussed potentially re-adding it; `pixi.js-legacy` (an older, non-current package) is the only route to a canvas2d fallback. Sources: https://pixijs.com/blog/pixi-v8-launches, https://github.com/pixijs/pixijs/discussions/10682, https://github.com/pixijs/pixijs/issues/10614

**Is WebGL a real downside for a two-laptop LAN playtest?** Being honest: no meaningful downside for this use case. WebGL has been supported in every evergreen desktop browser (Chrome, Firefox, Safari, Edge) for close to a decade, requires no special GPU beyond what any 2020s-era laptop integrated graphics provides, and a card game's rendering demands (a few dozen sprites/text nodes) are trivial for even weak integrated GPUs. The one real-world failure mode — headless CI/automation environments or heavily locked-down corporate machines without GPU driver access — doesn't apply to two laptops being used interactively for a playtest. This is not a reason to prefer Konva.

**Verdict:** Konva is ~5x smaller gzipped (53 kB vs 255 kB) and has zero runtime dependencies vs Pixi's 10. For a simple 2D battle screen with modest node counts, Konva's Canvas2D-only approach is also architecturally simpler (one rendering path, no GPU fallback logic to reason about). PixiJS's WebGL/WebGPU pipeline is real horsepower this project doesn't need.

## 5. Headless/testing story (Node + jsdom)

The project currently unit-tests the DOM battle screen under `node:test` + `jsdom` (`jsdom: ^30.1.0` in package.json).

**Konva.** As of v10, Konva **dropped default Node.js support** and requires you to explicitly install and wire up a canvas backend — either `canvas` (node-canvas, native bindings) or `skia-canvas` — as an optional peer dependency (confirmed directly in Konva's `package.json`: `peerDependencies: { canvas: "^3.0.0", skia-canvas: "^3.0.0" }`, both marked optional). The documented pattern for server-side/Node usage is to import the canvas backend and construct a `Stage` **without** a `container` (i.e., not paired with jsdom — jsdom is not the recommended path; a native canvas backend standing in for the DOM canvas element is). This means adopting Konva for testing under Node adds a native-binding dependency (`canvas`, which needs system-level build tooling / prebuilt binaries) rather than working through the project's existing pure-JS jsdom setup. Sources: https://konvajs.org/docs/nodejs/nodejs-setup, https://github.com/konvajs/konva/issues/1240

**PixiJS.** Also not straightforwardly jsdom-compatible: GitHub issues confirm PixiJS test runs under plain jsdom broke starting around v6.2.0 due to `CanvasRenderingContext2D` requirements, and WebGL (Pixi's default renderer) is unsupported in headless/jsdom environments outright. Community workarounds exist (a custom `Adapter` implementation, `jest-canvas-mock`, polyfilling with the `gl` library for a software WebGL context, or running tests under `@jest-runner/electron`/`@pixi/jest-electron` for a real browser-like environment instead of jsdom), but none of these are first-party-blessed, zero-setup paths either. `pixi.js-legacy`'s Canvas2D fallback would sidestep the WebGL-in-headless problem but isn't the current v8 package. Sources: https://github.com/pixijs/pixijs/discussions/8326, https://github.com/pixijs/pixijs/issues/8197, https://www.npmjs.com/package/@pixi/jest-electron, https://pixijs.com/8.x/guides/concepts/environments

**Verdict:** Neither library is a drop-in win for the project's existing `node:test` + jsdom setup — both need a real canvas/GPU shim rather than jsdom's native canvas stub. Konva's path (add `canvas` as a devDependency, construct `Stage` without a DOM container) is the more direct and better-documented of the two, and avoids WebGL-in-headless entirely since it's Canvas2D-only. PixiJS's path is murkier (competing community workarounds, no single blessed approach, and its default WebGL renderer is specifically the thing headless environments struggle with). Net: mild edge to Konva, but expect the battle-screen unit tests to need rework either way — this is worth flagging as a follow-up risk in the ticket regardless of which library is chosen.

## 6. License & maintenance status

| | License | Latest version | Latest release | GitHub stars | Open issues | Weekly npm downloads |
|---|---|---|---|---|---|---|
| **Konva** | MIT (LICENSE file: "Original work Copyright (C) 2011-2013 Eric Rowell (KineticJS), Modified work Copyright (C) 2014-present Anton Lavrenov") | 10.6.0 | 2026-09-19 | 14,816 | 0 (GitHub API `open_issues_count`) | 1,927,585 |
| **PixiJS** | MIT | 8.21.0 | 2026-09-17 | 48,207 | 345 | 802,791 |

Sources: https://registry.npmjs.org/konva, https://registry.npmjs.org/pixi.js, https://raw.githubusercontent.com/konvajs/konva/master/LICENSE, https://raw.githubusercontent.com/pixijs/pixijs/dev/LICENSE, https://api.github.com/repos/konvajs/konva, https://api.github.com/repos/pixijs/pixijs, https://api.npmjs.org/downloads/point/last-week/konva, https://api.npmjs.org/downloads/point/last-week/pixi.js

Both projects released within the past week of this research (2026-09-22), both are MIT-licensed, neither is archived, and both show active commit activity (`pushed_at` within days). Konva's "0 open issues" is a maintenance-discipline signal (issues get triaged/closed aggressively) rather than a sign of a smaller or less-scrutinized project — its download count is actually higher than PixiJS's. PixiJS's 345 open issues is proportionate to a much larger, more complex codebase (GPU renderer, filters, multiple backends) and a much larger install base/star count; it's not evidence of neglect, just more surface area. Neither library shows a license or maintenance red flag.

**Verdict:** No differentiator — both are safe, healthy, MIT-licensed, actively maintained choices.

---

## Third-option sanity check

Searched for other actively-maintained 2025/2026 canvas scene-graph libraries that could be a genuine third contender:

- **Fabric.js** (https://github.com/fabricjs/fabric.js) — MIT, 31,455 stars, 471 open issues, pushed today (2026-09-22), latest npm release actively maintained. Fabric is a strong, healthy project, but its whole design center is interactive *object-manipulation* (design-tool-style select/scale/rotate handles, SVG import/export, free-form editing) — a closer cousin to Konva's niche than a genuinely different option, and it doesn't bring anything (drag, tweening, hit-testing, bundle size) that would beat Konva for this specific card-game use case. Not a strong enough differentiator to add as a third option here. Source: https://api.github.com/repos/fabricjs/fabric.js, https://www.npmjs.com/package/fabric
- **Two.js** (https://github.com/jonobr1/two.js) — MIT, 8,661 stars, 35 open issues, latest release 7.4.0 (2026-05-18), still maintained but a much smaller community and download base than either candidate, and it's positioned as a renderer-agnostic drawing API (SVG/Canvas/WebGL) rather than a game/interaction-focused scene graph — it lacks the drag/hit-testing/tweening depth of Konva or the GPU performance headroom of PixiJS. Not a strong contender. Source: https://api.github.com/repos/jonobr1/two.js, https://registry.npmjs.org/... (checked via GitHub API)

**Conclusion on third option:** No genuinely strong third contender. Konva and PixiJS remain the two realistic candidates; nothing else combines the maintenance health, TypeScript support, and interaction feature set this project needs better than one of the two already under consideration.

---

## Summary / Lean

The evidence favors **Konva** for this specific rewrite, and it isn't especially close on the axes that matter most to this ticket:

- **Drag-to-play + hit testing (the actual driver of this rewrite):** Konva ships draggable nodes and shape-accurate hit testing out of the box; PixiJS requires hand-rolling the drag state machine and opting into precise hit areas.
- **Tweening (the other driver — replacing/augmenting the fixed-timestep animator):** Konva ships `Konva.Tween`/`Konva.Animation` in core; PixiJS ships only a bare ticker and pushes you to an external dependency (GSAP or a community tween plugin) to get the same capability.
- **Bundle size:** Konva is ~53 kB gzipped with zero runtime deps vs PixiJS's ~255 kB gzipped with 10 runtime deps — roughly 5x smaller, for a screen with no need for GPU-scale rendering throughput.
- **Backend complexity:** Konva's Canvas2D-only model is a simpler mental model and implementation surface than Pixi's WebGL/WebGPU pipeline with automatic fallback, for a card game with a few dozen on-screen nodes. The WebGL "downside" some teams worry about (driver/GPU quirks) is not a real concern for two laptops running an interactive playtest — this is not a factor that should move the decision.
- **TypeScript support, license, maintenance health:** a wash — both ship first-party types, both are MIT, both are actively maintained with no red flags.
- **Headless testing:** a wash-to-mild-Konva-edge — neither is a drop-in fit for the project's existing jsdom setup, and the battle-screen tests will need rework regardless of which library is picked; Konva's Node story (install `canvas`, skip the DOM container) is somewhat more direct and first-party-documented than PixiJS's competing community workarounds around its WebGL-in-headless problem.

**Where PixiJS would win:** if the battle screen were expected to need GPU-scale rendering (hundreds/thousands of animated sprites, particle effects, shader-based visual effects) PixiJS's WebGL/WebGPU pipeline would be the right call. Nothing in the stated requirements (fix viewport overflow, drag-to-play, a drawn targeting line, moderate node counts for a card game) needs that headroom.

**Recommendation: Konva.** It matches the project's actual needs (drag, tweening, precise hit-testing, small footprint, simple Canvas2D model) with less code to write and fewer dependencies to add, and nothing in PixiJS's advantages (GPU throughput, a11y features aimed at high-node-count applications) is relevant to a two-player card game battle screen.
