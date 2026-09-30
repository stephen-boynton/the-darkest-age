# 04: Lobby class selection

Type: grilling
Status: resolved
Blocked by: 01

## Question

How is a class picked in the Room lobby?

- The human flow for their own seat, and the Host flow for AI seats and added enemies.
- AI seats' default class comes from the mode spec. Settled in Class content schema: that reference is strict (the editor refuses to delete a referenced class), so there's no fallback to design.
- How class selection and deck override interact in the UI and in state. Settled: switching class resets the deck to the class default. Deck type is retired, so the override picker lists every deck and has no Deck type ordering.
- Protocol messages (`src/net/protocol.ts`), and what persists across rematches.
- Whether class selections emit ownership signals. Deck selections don't.

## Answer

Resolved by grilling on 2026-09-27.

**Protocol (`src/net/protocol.ts`).**
- Two new lobby messages mirror the deck pair: `select_class { classId }` for your own seat, and `set_ai_class { seat, classId }` for the Host on an AI seat. Class ids use the deck-id wire grammar (`[\w-]{1,64}`). The runtime checks them against the catalog with a `requireClass` refusal, like `requireDeck`.
- A class change sets the seat's `classId` and resets its `deckId` to the class's `defaultDeck` in one step. `select_deck` / `set_ai_deck` stay as the deck override.
- `SeatState` gains `classId` next to `deckId`. There's no "overridden" flag: the client compares `deckId` with the class's `defaultDeck` from bundled content, keeping `classId` opaque as in Rules and session wiring.

**Behaviour (`src/server/room-runtime.ts`).**
- **Ready:** changing your own class clears your ready (the same as `select_deck`). A Host changing an AI seat's class clears nobody's ready (the same as `set_ai_deck`).
- **Re-picking the current class is a no-op:** any deck override stays and ready isn't cleared. To reset the deck, pick the class's default deck.
- **Persistence:** a rematch (`endBattle`) keeps every seat's class and deck. A seat release resets the class to the mode-spec class and the deck to that class's default, replacing today's `seat.spec.deck` reset. Added enemies keep their class and deck across rematches.
- **Added enemy:** it always starts as the added-enemy default class (`baby_spider`) with that class's default deck. It no longer copies the last seat's deck. The Host re-classes it as needed.
- **Signals:** class selections emit no `OwnershipSignal`, like deck selections.

**UI (`src/client/lobby-view.ts`, `lobby-flow.ts`).**
- **Class gallery (the main picker for the selected seat).** It lists every class in `classes.json` order, with no filtering or sorting by `classType`. Each card shows:
  - the **large** image, or the placeholder
  - the name, description and a `classType` chip
  - HP, energy with its flavor name (default "Energy"), hand draw, and the **signed initiative bonus** (for example "Initiative +0")
- **Deck override gallery** below it. It lists every deck and marks the class's default deck. The Deck type chip is removed.
- **Seat chip:** shows the class name, plus the deck name only when it's overridden.
- **Image split:** the lobby uses the large image and the battle panel uses the small one (see Battle panel class presentation).
