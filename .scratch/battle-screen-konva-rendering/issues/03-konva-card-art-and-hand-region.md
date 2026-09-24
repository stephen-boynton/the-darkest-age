# 03: Konva card art + hand region

**What to build:** The player's hand renders on the stage's hand layer at the bottom edge, same content and order as today, and a full click-to-play loop works through the canvas.

Card art gets a Konva equivalent of the card view's DOM-building half: resolve face/hover URLs with the existing card-art resolver (unchanged), load an `HTMLImageElement`, and only once it has loaded wrap it in a `Konva.Image`. An error handler on the pending image swaps the load to the card-back URL *before* the `Konva.Image` is constructed — the existing one-shot degrade contract: a card with no usable art metadata shows the card back from the start, and a URL that resolves but fails to fetch/decode degrades exactly once, never loops. This loader is reused by the center play area (ticket 05).

Each hand card shows its art, name, effect summary, and two row controls (play action / stage synergy, with cost) driven by the view-model's hand card state. Playable rows are clickable and enter the view-model's card-selection transition (targeting or immediate submit); unplayable rows render visibly disabled. Pointer enter/leave feeds the hover interaction state; selection follows targeting. Input is ignored while animation-locked. The DOM hand, the DOM-building half of the card view, and their DOM tests are removed.

**Blocked by:** 02 (Konva stage shell + combatant panels)

**Status:** ready-for-agent

- [x] Card art loads into `Konva.Image` via a loaded `HTMLImageElement`; the card-art resolver is unchanged
- [x] No-metadata cards show the card back from the start; a failing art URL degrades to the card back exactly once
- [x] Hand renders at the bottom edge in hand order with art, name, summary, and both row controls with costs
- [x] Playable rows can be clicked to play/stage (single target submits, multi-target enters targeting); unplayable rows look disabled and ignore clicks
- [x] Hover and selection update the view-model's hand interaction state
- [x] Clicks are ignored while animation-locked
- [x] DOM hand, DOM card-view builder, and their DOM tests removed
- [ ] Manual: in a LAN playtest, play an untargeted card, a single-target card, and a multi-target card end-to-end; break an art URL and confirm a single fallback to the card back
- [x] `pnpm test`, `pnpm run build`, `pnpm run lint` clean

## Completion

- Loader: `src/client/card-image.ts` (tested under jsdom with an injected image factory); Konva wrapping in `src/client/konva-card-art.ts`, loads shared per art URL so redraws neither reload nor re-degrade. Only the face URL is loaded — nothing draws the hover variant yet.
- The hand is drawn by `BattleStage.renderHand` and reports input through `onHandInput`; the screen owns every decision (tested through the fake stage).
- Manual check done on a temporary preview page mounting the real Konva stage + screen on fixture data (Playwright, 1366x768): untargeted, single-target and multi-target plays submit the right intents; unplayable and locked clicks are ignored; a 404 art URL fetched once, then the card back once. **Not done in a LAN playtest**, blocked by two pre-existing issues:
  - the live join fails with "establish a session before joining" (the server logs `session_established` then `session_disconnected` before the battle join);
  - the game client's Vite dev server serves no `/art` route (only the card editor's config does), so every art URL returns `index.html` and even the card back fails to decode.
- The card-back asset (`Back_Card_emblem_text_panel.png`) is nearly fully transparent, so a degraded card looks like the empty placeholder.

