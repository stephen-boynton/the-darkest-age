Type: grilling
Status: resolved
Blocked by: 01

## Question

Once a scene-graph library is chosen, how does the battle screen's rendering architecture work: how do the existing regions (turn header, enemy panels, synergy strip, ally panels, hand, event log, end-turn control) get laid out and resized against the canvas stage, replacing the CSS Grid/flex layout `index.html` doesn't currently have?

In scope:
- A layout scheme that keeps every region visible within the laptop browser window (the original "screen is too tall" complaint) — proportional regions, a fixed-aspect stage that scales to the window, or something else.
- How `BattleView`/`PublicCombatantView` data (from `battle-screen.ts`'s current `commit()`) maps onto scene-graph nodes instead of DOM elements.
- How card art (`card-art.ts`/`card-view.ts`) loads into the chosen library's image/texture model.
- Where the connection-status line and any genuinely-DOM chrome (if any survives) sits relative to the canvas.

Out of scope (belongs to other tickets): which library (ticket 01), drag/targeting-line interaction (ticket 03), test strategy (ticket 04), rollout sequencing (ticket 05).

## Answer

**Layout scheme.** The region split is redrawn from scratch, not ported 1:1 from the current DOM stacking (which is the actual cause of the overflow bug). New regions, top to bottom:

1. **Enemy row** (top) — up to 4 combatant-status slots for enemies, laid out left-to-right. Only PvE/PvP (1 enemy) and coop (1 enemy) exist today, but the row reserves 4 slots so a future larger mode doesn't need a layout redo.
2. **Center play area** — a shared zone where every combatant's played cards appear. Driven purely by `CardPlayed` events during playback: each combatant gets a **persistent last-played-card slot** in this area (client-side memory of the most recent `CardPlayed` event per combatant index), overwritten the next time that combatant plays a card. No new server data — this is client state derived entirely from event history, same boundary the event log/floats already work within.
3. **Synergy strip** — its own thin row directly below the center play area, above the own-status cluster. Same content as today (staged slot, colour, owner, expiry) rendered as canvas nodes instead of DOM.
4. **Own-status + ally cluster** (bottom, above hand) — your own energy pips, HP bar, and status-effect icons; when a coop ally exists, their status slot sits beside yours in the same cluster (not in the enemy row) so "your team" reads as grouped, opposite the enemy row at top. Deck/discard counts are kept as small numeric text near each combatant's status display (own cluster, ally slot, and enemy row) — same information as today's panels, restyled to fit.
5. **Hand** (bottom edge) — unchanged in content/order from today; rendering moves to Konva nodes (see card-art below).

The end-turn control and event log keep their current fixed-position roles, rendered as canvas nodes anchored to fixed corners of the logical stage rather than DOM `position: fixed` elements.

**Stage sizing.** A fixed logical resolution (e.g. 1280×800, exact numbers left to implementation) hosts every region; the `Konva.Stage` is scaled (uniform `scaleX`/`scaleY`, letterboxed if the window's aspect ratio doesn't match) to the largest size that fits the current window. Every region is authored once in logical coordinates against a canvas that's guaranteed to fit — this is what actually fixes the "screen too tall" bug, rather than patching the current stacking's resize behavior. Exact resize/scaling math is left to implementation (map's "Not yet specified").

**Layer structure.** One `Konva.Layer` per region (enemy row, center play area, synergy strip, own-status+ally cluster, hand, plus a static layer for end-turn/event-log chrome) — each backed by its own canvas element. This isolates the frequently-redrawn regions (hand during drag, center play area during a card landing, floating damage numbers) from the mostly-static ones (enemy/ally status panels), so animating one doesn't force a repaint of the others.

**Connection-status line.** Stays a plain DOM element overlaid on top of the canvas (per the map's Notes, this was already the expected exception) — no drag/hit-test/animation need, and canvas gives no benefit here.

**Data mapping.** `BattleView`/`PublicCombatantView` fields map onto the layers above directly: `combatants` split by team into the enemy row vs the own-status+ally cluster (same team-vs-seat logic `renderPanels` uses today), `synergySlots` onto the synergy strip layer, and each seat's `hand` (own only — others' `hand` stays `null` per the existing server redaction) onto the hand layer. No new server fields are needed; the center play area is populated from event playback data the client already receives, not from `BattleView`.

**Card art loading.** `card-art.ts`'s pure `resolveCardArt` (metadata → URLs) is unchanged — it stays framework-agnostic. `card-view.ts`'s DOM-building half is replaced by a Konva equivalent: load an `HTMLImageElement` for the resolved face/hover URL, then wrap it in a `Konva.Image` once loaded. The existing one-shot degrade-to-card-back behavior is preserved exactly: an `img.onerror` handler swaps the pending load to the card-back URL before the `Konva.Image` is constructed, so a URL that resolves but fails to fetch/decode still degrades exactly once, never loops — same contract as today's `<img>` `error` listener, just applied before the canvas node exists instead of after it's in the DOM.
