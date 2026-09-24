# 03: Konva card art + hand region

**What to build:** The player's hand renders on the stage's hand layer at the bottom edge, same content and order as today, and a full click-to-play loop works through the canvas.

Card art gets a Konva equivalent of the card view's DOM-building half: resolve face/hover URLs with the existing card-art resolver (unchanged), load an `HTMLImageElement`, and only once it has loaded wrap it in a `Konva.Image`. An error handler on the pending image swaps the load to the card-back URL *before* the `Konva.Image` is constructed — the existing one-shot degrade contract: a card with no usable art metadata shows the card back from the start, and a URL that resolves but fails to fetch/decode degrades exactly once, never loops. This loader is reused by the center play area (ticket 05).

Each hand card shows its art, name, effect summary, and two row controls (play action / stage synergy, with cost) driven by the view-model's hand card state. Playable rows are clickable and enter the view-model's card-selection transition (targeting or immediate submit); unplayable rows render visibly disabled. Pointer enter/leave feeds the hover interaction state; selection follows targeting. Input is ignored while animation-locked. The DOM hand, the DOM-building half of the card view, and their DOM tests are removed.

**Blocked by:** 02 (Konva stage shell + combatant panels)

**Status:** ready-for-agent

- [ ] Card art loads into `Konva.Image` via a loaded `HTMLImageElement`; the card-art resolver is unchanged
- [ ] No-metadata cards show the card back from the start; a failing art URL degrades to the card back exactly once
- [ ] Hand renders at the bottom edge in hand order with art, name, summary, and both row controls with costs
- [ ] Playable rows can be clicked to play/stage (single target submits, multi-target enters targeting); unplayable rows look disabled and ignore clicks
- [ ] Hover and selection update the view-model's hand interaction state
- [ ] Clicks are ignored while animation-locked
- [ ] DOM hand, DOM card-view builder, and their DOM tests removed
- [ ] Manual: in a LAN playtest, play an untargeted card, a single-target card, and a multi-target card end-to-end; break an art URL and confirm a single fallback to the card back
- [ ] `pnpm test`, `pnpm run build`, `pnpm run lint` clean
