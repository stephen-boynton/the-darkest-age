# 16: Lobby class selection

**What to build:** In the Room lobby, players pick a class for their own seat and the Host picks classes for AI seats and added enemies. Picking a class brings its default deck, and the deck picker stays as a playtesting override. See [Lobby class selection](04-lobby-class-selection.md).

- **Protocol:** new messages `select_class { classId }` (your own seat) and `set_ai_class { seat, classId }` (Host, AI seat or added enemy). Class ids use the deck-id wire grammar `[\w-]{1,64}` and are checked by a `requireClass` refusal that mirrors `requireDeck`. `select_deck`/`set_ai_deck` stay as the override. `SeatState` gains `classId` next to `deckId`, with no "overridden" flag.
- **Runtime:**
  - A class change sets `classId` and resets `deckId` to the class's default deck in one step. Re-picking the current class is a no-op: the deck override and ready are left alone.
  - Ready clearing matches decks: your own change clears your ready, and a Host's AI change clears nobody's.
  - `endBattle` keeps every seat's class and deck.
  - There's no `OwnershipSignal` for class selections.
- **UI:**
  - A class gallery (every class in file order, with no `classType` filtering) sits above the deck-override gallery.
  - Each class card shows the large image or the large placeholder (a tinted rounded rectangle with large centred initials, swapping once on a load error), plus the name, description, a `classType` chip, HP, "{energyName|Energy} N", hand draw and the signed initiative ("Initiative +0").
  - The deck gallery marks the class's default deck.
  - The seat chip shows the class name, plus the deck name only when `deckId` differs from the class's default deck.
- In CONTEXT.md, drop the "(until Class lands)" clauses from **Added enemy** and **Deck selection**.

**Blocked by:** 12 (Classes drive combatant stats), 14 (Class image placeholder helpers)

**Status:** ready-for-agent

- [ ] Protocol tests: `select_class`/`set_ai_class` parse, and a bad or unknown class id is refused through `requireClass`
- [ ] Room-runtime tests: a class change resets the deck to the class default, and re-picking the current class keeps the override and ready
- [ ] Room-runtime tests: your own class change clears your ready, and a Host AI class change clears nobody's
- [ ] Room-runtime tests: class and deck persist across `endBattle`, and a released seat returns to its mode's class and default deck
- [ ] Room-runtime test: a battle started after a class pick uses that class's stats and deck
- [ ] Lobby-flow tests cover picking a class for your seat and the Host picking one for an AI seat
- [ ] The class gallery sits above the deck gallery, and class cards show the placeholder and every listed stat
- [ ] The deck gallery marks the class's default deck, and the seat chip shows the deck only when it's overridden
- [ ] The CONTEXT.md clauses are updated
