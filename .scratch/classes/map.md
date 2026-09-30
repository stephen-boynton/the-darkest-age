# Map: Classes

Label: wayfinder:map

## Destination

An implementation-ready spec for **Classes**: the content schema, rules/session wiring, lobby class selection, editor authoring and battle-UI presentation. Every decision is locked, and the spec is ready to slice into build tickets. No code.

## Notes

- Domain: game content and rules. Every session consults the `grilling` and `domain-modeling` skills, works in the CONTEXT.md vocabulary (Canonical deck, Deck type, Deck selection, Host, Added enemy) and respects ADRs 0001–0003.
- A class carries: HP, energy amount, an energy flavor name, a hand draw amount, an initiative bonus, a name, a description, small and large images, and a default deck.
- Settled while charting:
  - A seat picks a **Class**, and the class supplies its **default deck**. Deck selection can still override it for playtesting. Switching class resets the deck to the new class's default.
  - There is one Class concept with a descriptive player/enemy/both label. The label never restricts seats, the same as Deck type.
  - Mode-spec combatants and added enemies carry a **class id only**. All stats come from the class. `ADDED_ENEMY_STATS` goes away.
  - The **hand draw amount** covers both the opening hand and the per-turn draw, replacing the global `HAND_SIZE` per combatant.
  - The **initiative bonus** is stored only; nothing consumes it yet. (Superseded by [Initiative](../initiative/map.md), which rolls it into turn order each round.)
  - The **small and large images** are stored as fields with a placeholder fallback. The real art pipeline is out of scope.
  - In scope: editor authoring, lobby selection, and battle UI (small image and energy name).

## Decisions so far

<!-- one line per closed ticket: - [title](issues/NN-slug.md): gist -->

- [Class content schema](issues/01-class-content-schema.md): `classes.json` keyed by id, with strict unknown-field-rejecting validation. `energyName` is optional (defaults to "Energy"), images are optional with a placeholder, and default-deck and mode-spec class references are strict, with editor deletion guards. Deck type retires.
- [Initial class roster](issues/02-initial-class-roster.md): four classes (Warden and Pyrotechnik 40/3, Spider Queen 40/3, Baby Spider 20/3; hand draw 4, initiative 0, no energy names or images). The Wight is dropped, and coop's enemy seat is a Spider Queen. The coop Pyre plays Pyrotechnik, pvp seats are Wardens, and the added enemy defaults to Baby Spider.
- [Rules and session wiring for class stats](issues/03-rules-session-wiring.md): a content function flattens class + seat into a flat `CombatantSpec` at battle start (rules-level `createBattle(mode)` removed). Rules change: draw `handDraw` every own turn and discard the hand at turn end, with no separate opening hand. An opaque `classId` reaches the view for client-side presentation lookup; the initiative bonus stays in content (reversed by [Initiative](../initiative/map.md): it now flows flat through `CombatantSpec`, ADR 0008); seats keep their own names.
- [Lobby class selection](issues/04-lobby-class-selection.md): `select_class` / `set_ai_class` switch the class and reset the deck to its default (the deck messages stay as the override), and `SeatState` gains `classId`. Ready clears as for decks, re-picking the current class is a no-op, rematches keep the class, seat release resets it to the mode's class, added enemies start as Baby Spider, and there are no signals. The UI is a class gallery (large image, stats including the signed initiative) above a deck-override gallery.
- [Editor class authoring](issues/05-editor-class-authoring.md): a Classes section above Decks with its own editor session and store; class ids lock after the first save; server-side delete guards that name referrers (the class guard imports `modes.ts`); a required default-deck select; free-text image filenames checked only for filename safety; Deck type is removed from the editor; a shared per-class validator lives in `src/content/`.
- [Battle panel class presentation](issues/06-battle-panel-class-presentation.md): prototype variant B. The small image is a round medallion overhanging the panel's top-left corner, the class name sits in gold italic under the seat name, the HP bar is full width, and energy shows as pips labelled with the energy name (the energy bar goes).
- [Enemy policy and class data](issues/07-enemy-policy-class-data.md): no policy change. The greedy one-intent loop already plays everything it can afford, so the turn-end discard costs it nothing, and the policy never reads `classId` or class content.
- [Assemble the Classes spec](issues/08-assemble-classes-spec.md): [`spec.md`](spec.md) is written (`needs-info`) and links every ticket. Two gaps surfaced as new tickets, Turn-end discard event and Class image placeholder, and each folds into the spec when it resolves.
- [Turn-end discard event](issues/09-turn-end-discard-event.md): a public, unredacted `HandDiscarded { combatantIndex, cardIds }` fires after the status hooks and before the next `TurnStarted`. There's none for an empty hand or a dead actor, and it shows as a log line only (piles update at commit).
- [Class image placeholder](issues/10-class-image-placeholder.md): a code-drawn initials placeholder, tinted by hashing the id (a circle in the medallion, a rectangle in the lobby); no asset and no card back. `classImageUrl` returns `null` for unserved names, with a one-time swap on a load error, and the editor preview shows the placeholder with a note.

## Not yet specified

<!-- all graduated; no open tickets remain. The spec is ready-for-agent. -->

## Out of scope

- The class art pipeline: extending the art-family contract (ADR 0002) or adding a portrait contract, and producing real small or large portraits. Until then, class image filenames outside the card-art naming pattern aren't served and show the placeholder (see [Editor class authoring](issues/05-editor-class-authoring.md)).
- Using the initiative bonus to weight random turn order. Now specified in [Initiative](../initiative/map.md): d20 + bonus, re-rolled each round ([spec](../initiative/spec.md), ADR 0008).
- The turn-order tracker UI. Now specified in [Initiative](../initiative/map.md) ([ticket 03](../initiative/issues/03-turn-tracker.md)).
- Hiding the pvp mode from the lobby to focus on coop (decided in [Initial class roster](issues/02-initial-class-roster.md)). It's unrelated to classes, so it's a separate follow-up; pvp keeps a valid class mapping.
- Rebalancing deck sizes for the per-turn draw and discard (decided in [Rules and session wiring for class stats](issues/03-rules-session-wiring.md)). The shipped 6–7-card decks will cycle much faster; that's editor tuning, not part of the Classes spec.
- Class-specific AI behaviour (the enemy policy branching on class), ruled out in [Enemy policy and class data](issues/07-enemy-policy-class-data.md). Enemy classes differ through their decks; per-class AI is a future enemy-behaviour effort.
- Live pile updates and card animation (your hand and the deck/discard counts moving as draws and discards play, rather than at commit), ruled out in [Turn-end discard event](issues/09-turn-end-discard-event.md). Draws don't animate today either, so it's a separate presentation follow-up.
