Status: ready-for-agent

## Problem Statement

The battle screen (`index.html`, `src/client/battle-screen.ts`, `card-view.ts`, `card-art.ts`) renders with DOM+CSS today and has a longstanding viewport-height overflow bug that hides the enemy/ally panels on laptop windows. Its region layout was never designed against a fixed canvas — regions stack until they overflow the window. Separately, the current card-art loading path builds `<img>` elements directly into the DOM.

Per [ADR 0005](../../docs/adr/0005-konva-canvas-rendering-for-battle-screen.md), the project is moving this rendering onto Konva. This epic is the rendering-architecture half of that move: replacing DOM-based region layout with a Konva scene graph that actually fits the window, and replacing `<img>`-based card art with `Konva.Image`.

## Solution

Render the battle screen as a `Konva.Stage` at a fixed logical resolution, scaled uniformly to fit the current window (letterboxed if the window's aspect ratio doesn't match) — this is what directly fixes the overflow bug, since every region is authored once against a canvas guaranteed to fit, rather than patched into DOM stacking that doesn't. The screen is redrawn as five regions, top to bottom: an enemy row (top, up to 4 slots), a center play area (persistent last-played-card slot per combatant, driven by `CardPlayed` event history), a synergy strip, an own-status+ally cluster (bottom, above hand), and the hand. Each region is its own `Konva.Layer`. Card art loads into `Konva.Image` wrapping a loaded `HTMLImageElement`, preserving the existing one-shot fallback-to-card-back contract. The connection-status line stays a plain DOM element overlaid on the canvas — it needs no drag/hit-test/animation, so canvas gives it no benefit.

This epic consumes the plain-data view-model produced by the `battle-screen-view-model` epic and maps it onto Konva nodes; it does not itself compute turn/targeting/panel/hand state. It does not add drag-to-play, the aim line, or feedback tweens — those are the `battle-screen-interaction-animation` epic, built on top of the layers this epic creates.

## User Stories

1. As a player running a LAN playtest on a laptop, I want every region (enemy row, center play area, synergy strip, own-status+ally cluster, hand) visible within my browser window, so that the screen doesn't overflow and hide panels.
2. As a player, I want the battle screen to resize to fit my window without cutting off content, so that resizing my browser doesn't break the layout.
3. As a player, I want to see up to 4 enemy combatant slots laid out left-to-right at the top, so that larger future modes don't need a layout redo (even though only 1 enemy exists in shipped modes today).
4. As a player, I want to see each combatant's most recently played card in a shared center play area, so that I can follow what's happening in a round without hunting across panels.
5. As a player, I want the synergy strip (staged slot, colour, owner, expiry) rendered clearly below the center play area, so that I can track staged synergies the same way I do today.
6. As a player, I want my own energy, HP, and status effects — plus my ally's status slot when in coop — grouped together above my hand, so that "my team" reads as visually distinct from the enemy row.
7. As a player, I want deck/discard counts visible near each combatant's status display, so that I don't lose information the current DOM panels show.
8. As a player, I want my hand rendered at the bottom edge in the same order/content as today, so that playing cards feels familiar.
9. As a player, I want card art to load and display the same way it does today, including falling back to the card back exactly once if art fails to load, so that a broken art URL doesn't loop or crash the screen.
10. As a player, I want the end-turn control and event log to stay fixed in their current corners, so that I don't have to relearn where they are.
11. As a player, I want the connection-status line to keep working exactly as it does today, so that connection issues are still visible.
12. As a developer maintaining the battle screen, I want one `Konva.Layer` per region, so that animating a frequently-redrawn region (hand, center play area) doesn't force a repaint of mostly-static regions (enemy/ally status panels).
13. As a developer maintaining the battle screen, I want the stage's logical resolution and scaling math isolated to one place, so that future tuning of exact pixel values doesn't ripple through region code.
14. As a developer maintaining the battle screen, I want `BattleView`/`PublicCombatantView` data mapped onto layers using the same team-vs-seat split `renderPanels` uses today, so that the enemy-row/own-cluster split behaves identically to the current panel logic.
15. As a developer maintaining the battle screen, I want the center play area populated purely from client-side event-history state (last `CardPlayed` per combatant), so that no new server fields are required and the client's "never calls `resolve()`" boundary is preserved.
16. As a developer maintaining the battle screen, I want `card-art.ts`'s `resolveCardArt` left untouched, so that art-resolution logic isn't duplicated between the DOM and Konva rendering paths.

## Implementation Decisions

- Stage: a fixed logical resolution (exact pixel values left to implementation) hosts every region; `Konva.Stage` scaling (`scaleX`/`scaleY`, uniform, letterboxed) fits the largest size that fits the current window. Exact resize/scaling math is left to implementation.
- Layers: one `Konva.Layer` per region — enemy row, center play area, synergy strip, own-status+ally cluster, hand — plus a static layer for end-turn/event-log chrome.
- Regions, top to bottom:
  1. Enemy row (top) — up to 4 combatant-status slots, left-to-right.
  2. Center play area — one persistent last-played-card slot per combatant index, overwritten on each new `CardPlayed` event for that combatant; populated entirely from client-side event-history memory, not new server data.
  3. Synergy strip — same content as today (staged slot, colour, owner, expiry), rendered as canvas nodes.
  4. Own-status+ally cluster (bottom, above hand) — own energy/HP/status; coop ally's status slot sits beside it in the same cluster. Deck/discard counts render as small numeric text near each combatant's status display (own cluster, ally slot, enemy row).
  5. Hand (bottom edge) — unchanged content/order; rendered as Konva nodes.
- The end-turn control and event log render as canvas nodes anchored to fixed corners of the logical stage, replacing today's DOM `position: fixed`.
- Connection-status line stays a plain DOM element overlaid on top of the canvas.
- Data mapping: `combatants` split by team into the enemy row vs. own-status+ally cluster (same team-vs-seat logic `renderPanels` uses today); `synergySlots` onto the synergy strip layer; each seat's own `hand` onto the hand layer (others' `hand` stays `null` per existing server redaction).
- Card art: `card-art.ts`'s `resolveCardArt` (metadata → URLs) is unchanged. `card-view.ts`'s DOM-building half is replaced with a Konva equivalent: load an `HTMLImageElement` for the resolved face/hover URL, then wrap it in a `Konva.Image` once loaded. An `img.onerror` handler swaps the pending load to the card-back URL *before* the `Konva.Image` is constructed — preserving the existing one-shot degrade-to-card-back contract exactly (a URL that resolves but fails to fetch/decode degrades once, never loops).
- This epic consumes the `battle-screen-view-model` epic's plain-data output as its input; it does not recompute turn/targeting/panel/hand state itself.
- This epic does not add draggable nodes, hit-test-driven targeting, or tweens — nodes are rendered statically (updated on each `commit()`-equivalent), with interaction/animation layered on top by the `battle-screen-interaction-animation` epic.

## Testing Decisions

- Per [Testing and accessibility strategy](../battle-screen-ui-overhaul/issues/04-testing-and-accessibility-strategy.md), this rendering layer is explicitly **not unit-tested** — it's a thin layer that maps already-tested view-model output onto Konva nodes, and testing it would require the `canvas` native-binding devDependency (Konva v10 dropped default Node support; headless rendering needs `canvas` + a container-less `Stage`), which this project deliberately avoids.
- The behavior this layer implements is already covered by the `battle-screen-view-model` epic's tests at the data level (panel contents, hand contents, targeting mode) — this epic's own verification is manual: running the LAN playtest client in a real browser and confirming the region layout, art loading/fallback, and resize behavior visually.
- No new automated test files are expected from this epic. `pnpm test`, `pnpm run build`, and `pnpm run lint` must stay clean throughout.

## Out of Scope

- Computing turn/targeting/panel/hand state — covered by the `battle-screen-view-model` epic, consumed here as input.
- Drag-to-play, the aim line, and feedback tweens — covered by the `battle-screen-interaction-animation` epic.
- Accessibility affordances (`aria-label`, `role="list"`, live regions) — explicitly out of scope for the whole rewrite per [ADR 0005](../../docs/adr/0005-konva-canvas-rendering-for-battle-screen.md).
- Mobile/touch layout — out of scope for the whole rewrite (desktop/laptop browser windows only).
- Exact resize/scaling math and pixel constants — left to implementation per the map's "Not yet specified" list.

## Further Notes

- This is the second of three sequenced epics from the `battle-screen-ui-overhaul` map's build order: `battle-screen-view-model` first, then this epic, then `battle-screen-interaction-animation`. All three land in a single branch/PR per the [migration and rollout plan](../battle-screen-ui-overhaul/issues/05-migration-and-rollout-plan.md) — this spec exists as an independently reviewable unit of work, not a separately shippable increment.
- Source decision: [Rendering architecture](../battle-screen-ui-overhaul/issues/02-rendering-architecture.md), which this epic implements directly.
- Library choice (Konva over PixiJS/Fabric.js/Two.js) was decided and researched separately: [Scene-graph library choice](../battle-screen-ui-overhaul/issues/01-scene-graph-library-choice.md), [research](../battle-screen-ui-overhaul/issues/01-research-konva-vs-pixijs.md).
