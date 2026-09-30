Status: in-progress

# Classes

## Problem Statement

A combatant's stats are scattered, and they're tied to the seat instead of to what the combatant *is*. Mode specs hard-code HP and energy per seat, so the coop heroes play at 35 HP in one mode and 40 in another. Added enemies get fixed `ADDED_ENEMY_STATS`. Every combatant draws the same global `HAND_SIZE`. A seat's deck comes from an optional mode-spec preference plus a Deck-type fallback (`defaultDeckFor`). Nothing in content says "this is a Warden: 40 HP, 3 energy, draws 4, plays the Warden deck", so a player can't choose a character, the Host can't pick what an AI seat plays as, and the card editor can't author one. There's also no home for character presentation: a name, a flavoured energy resource ("Rage"), or a portrait.

## Solution

Introduce the **Class** (see CONTEXT.md): canonical content in `classes.json` that carries a combatant's max HP, energy and its optional flavor name, hand draw, initiative bonus, name, description, small and large images, and a default deck. There's one concept for heroes and enemies, with a descriptive player/enemy/both label.

Mode-spec seats and added enemies name a class. In the lobby, each seat picks a class, which brings its default deck, and deck selection stays available as a playtesting override. At battle start the chosen class and deck flatten into the combatant spec the rules already consume. The rules gain a per-combatant hand draw with a new turn rhythm: draw `handDraw` at the start of each of your own turns, and discard the unplayed hand at turn end. The card editor gets a Classes section, and the battle panel shows the class through a medallion, the class name and energy pips. Deck type retires.

## User Stories

1. As a player, I want to pick a class for my seat in the lobby, so that I choose what I play as.
2. As a player, I want each class shown as a card with its large image, name, description, type, HP, energy (with its flavor name), hand draw and signed initiative, so that I can compare classes before I pick.
3. As a player, I want picking a class to bring that class's default deck, so that I don't have to pick a matching deck by hand.
4. As a playtester, I want to override my seat's deck after picking a class, so that I can try any deck with any class.
5. As a playtester, I want the deck-override gallery to mark the class's default deck, so that I can see whether I've overridden it.
6. As a player, I want picking a different class to reset my deck to the new class's default, so that I never keep a mismatched deck by accident.
7. As a player, I want re-picking the class I already have to leave my deck override and ready state alone, so that a stray click costs nothing.
8. As a player, I want changing my own class to clear my ready, the same as changing my deck, so that others know I've changed my loadout.
9. As a Host, I want to set the class of each AI seat and added enemy, so that I can shape the encounter.
10. As a Host, I want an added enemy to start as a Baby Spider with its default deck, so that adding enemies scales difficulty predictably.
11. As a lobby member, I want each seat's chip to show its class name, plus the deck name only when it's overridden, so that I can read the room at a glance.
12. As a player, I want my class and deck to persist across rematches, so that I don't re-pick every battle.
13. As a player, I want a released seat to go back to its mode's class and that class's default deck, so that the next occupant starts clean.
14. As a player, I want my combatant's max HP and energy to come from my class, so that the class I picked is what I play.
15. As a player, I want to draw my class's hand-draw amount at the start of each of my turns, so that a class's draw is part of its identity.
16. As a player, I want my unplayed hand discarded at the end of my turn, so that each turn starts fresh from the draw.
17. As a player, I want cards I draw mid-turn to be discarded at turn end with the rest, so that the rule is simple and consistent.
18. As a player going first, I want my turn-1 draw dealt when the battle starts, and other combatants to draw on their own first turn, so that nobody gets a separate opening hand.
19. As a player, I want the battle panel to show my class's small image as a medallion and the class name under my seat name, so that I can see who's who in battle.
20. As a player, I want energy shown as pips labelled with the class's energy name (default "Energy"), so that a flavoured resource reads as part of the class.
21. As a player, I want a class with no image to show a placeholder, so that missing art never breaks the lobby or the battle panel.
22. As a player, I want the enemy AI to keep playing everything it can afford each turn, so that the new discard doesn't make it weaker.
23. As a content author, I want a Classes section in the card editor above Decks, with a class editor and live preview, so that I can author classes without editing JSON.
24. As a content author, I want the class id to auto-slug from the name until the first save and then lock, so that the code references in mode specs stay valid.
25. As a content author, I want field-level validation errors (required name, description, type and default deck; integers ≥ 1; unique name), never silently dropped or clamped values, so that I know exactly what to fix.
26. As a content author, I want an optional energy-name field (blank means "Energy") and a signed initiative field defaulting to 0, so that I only fill in what differs.
27. As a content author, I want free-text small and large image filenames with a preview of what's actually served, so that I can see whether the art resolves.
28. As a content author, I want deleting a class that a mode spec or the added-enemy default names to be refused with a message naming the referrers, so that I can't break a mode.
29. As a content author, I want deleting a deck that some class uses as its default to be refused with a message naming those classes, and the deck row to show "default for: …", so that I see the guard before I click.
30. As a content author, I want the Deck type field gone from the deck editor, so that there's one "who is this for" label, on the class.
31. As a developer, I want content validation to reject unknown class fields, unresolved default decks, unresolved mode-spec or added-enemy class references, a missing classes file, and a legacy `deckType` on a deck, so that bad content fails loudly at load.
32. As a developer, I want rules to consume flat combatant specs and never read class content, so that the rules seam stays independent of the content layout.
33. As a developer, I want the initiative bonus stored in class content, so that the future turn-order work can find it through `classId`.

## Implementation Decisions

### Content schema ([Class content schema](issues/01-class-content-schema.md))

- **`src/content/data/classes.json`**: an object keyed by snake_case class id, alongside cards and decks (ADR 0001). Class names are unique ignoring case and surrounding whitespace.
- **Fields**: `name`, `description` (required, non-empty); `classType` `player|enemy|both` (required, descriptive only); `maxHp`, `energy`, `handDraw` (integers ≥ 1, no cap); `initiativeBonus` (integer, any sign, no range check, stored only); `defaultDeck` (required, must resolve); `energyName` (optional, singular, non-empty when present; displays as "Energy" when absent); `smallImage`, `largeImage` (optional filenames, checked for filename safety only: no separators, `..` or `:`, must end in `.png`; not checked on disk).
- **`validateContent`** (`src/content/catalog.ts`) rejects unknown class fields, requires at least one class (with a "No classes: add at least one class in the card editor" style error), fails on an unresolved `defaultDeck`, and fails on a mode-spec or added-enemy class reference that doesn't resolve. There is no fallback class.
- **A per-class validator is extracted into `src/content/`**, and both `validateContent` and the editor's class store use it, so there's one copy of the rules.
- **Deck type retires**: `deckType` leaves `decks.json`, and a deck that still carries it fails validation with a migration message, the way the legacy bare card list does. `defaultDeckFor` and its Deck-type fallback are removed.

### Launch roster and mode specs ([Initial class roster](issues/02-initial-class-roster.md))

- **Four classes**, all at hand draw 4 and initiative 0, with no energy name or images, and descriptions reused from the decks: `warden` (player, 40/3, deck `warden`), `pyrotechnik` (player, 40/3, deck `pyrotechnik`), `spider_queen` (enemy, 40/3, deck `spider_queen`), `baby_spider` (enemy, 20/3, deck `baby_spider`). The ticket has the exact table.
- **`src/content/modes.ts`**: mode-spec seats carry `{ id, name, team, controller, classId }`, with no stats and no deck.
  - pve: `player`→`warden`, `enemy`→`spider_queen`.
  - coop: `warden`→`warden`, `pyre`→`pyrotechnik`. The Wight is dropped, and its seat is renamed (e.g. `queen`)→`spider_queen`.
  - pvp: `north` and `south`→`warden`.
- **`ADDED_ENEMY_STATS` is replaced by an added-enemy default class**, `baby_spider`. `ADDED_ENEMY_TEAM` stays.
- **One value per class**: per-mode stat tuning goes away.

### Rules and session wiring ([Rules and session wiring for class stats](issues/03-rules-session-wiring.md))

- **One content-side function flattens class + seat** (+ chosen deck) into `CombatantSpec { id, name, team, controller, classId, maxHp, energy, handDraw, deck }`. `createBattleSession(mode, …)` calls it, and `BattleCatalog` gains `classes`. The room runtime calls it at battle start for its seats, using each seat's chosen `classId`/`deckId`, added enemies included. The validated `modeSpecs` stay as class references and aren't pre-resolved.
- **Rules keeps only `createBattleFromSpecs`.** The rules-level `createBattle(mode, …)` and `BattleFactory.modeSpecs` are removed, and their tests move to flat specs or the session seam. Rules never imports class content.
- **`Combatant` gains `handDraw` and `classId`** (from the spec). `Combatant.name` stays the seat name ("Player", "Pyre", "Enemy N").
- **Turn rhythm** (`src/rules/resolve.ts`, `src/rules/battle.ts`):
  - `HAND_SIZE` and `dealEmptyHand` are removed. The last `TURN_START` step draws `handDraw` cards unconditionally, through the existing `drawCards` with its reshuffle.
  - A new `TURN_END` step, after the status hooks, moves the whole unplayed hand to discard ([Turn-end discard event](issues/09-turn-end-discard-event.md)):
    - It emits a new `BattleEvent`, `HandDiscarded { combatantIndex: number; cardIds: string[] }`, with no `count`.
    - It emits nothing when the hand is empty, and it skips the discard entirely when the actor died to a turn-end status or the battle has ended.
    - Batch order: status-hook events → `HandDiscarded` → the next `TurnStarted` → `CardsDrawn`.
  - **No redaction for `HandDiscarded`.** The discard pile is already public in `PublicCombatantView`, so unplayed cards become public when they're discarded, the same as played cards. `redactEventsForViewer` stays scoped to `CardsDrawn`.
  - **Client**: `describeEvent` logs it as "HandDiscarded (N)", where N is `cardIds.length`. There's no animation and no live pile update: the panel's deck/discard counts and your own hand change when the batch commits, the same as for draws.
  - At battle creation only combatant 0 is dealt `handDraw`, as its turn-1 draw. Everyone else starts with an empty hand.
  - The `draw` card effect is unchanged.
- **Presentation travels as an opaque `classId`**: `CombatantSpec` → `Combatant` → `PublicCombatantView`. The client resolves the class name, `energyName` and images from bundled content. The session view adds no resolved presentation fields.
- **The initiative bonus stays in class content only.** It is not copied to `CombatantSpec` or `Combatant`.

### Class image placeholder ([Class image placeholder](issues/10-class-image-placeholder.md))

Every roster class ships without images, and non-card-art filenames aren't served, so this placeholder is what every class shows throughout this effort.

- **`classImageUrl(filename: string | undefined): string | null`** in `src/content/art.ts` builds the public URL under the art prefix. It returns `null` when the filename is absent or `artUrlToFilename` rejects the URL. A `null` means the renderer draws the placeholder straight away and makes no request.
- **Load-error fallback**: if a well-formed URL fails to load, the renderer swaps to the placeholder exactly once, like card art's fallback to the card back. The Konva medallion loader, the lobby `<img>` (`onerror`) and the editor preview each own this.
- **`classPlaceholder({ id, name }): { initials, tint }`** in `src/content/` is pure and has no DOM. Each renderer draws its own shape from it.
  - **Initials** come from `name`. For two or more words, take the first letter of each of the first two words, uppercased: Spider Queen → "SQ", Baby Spider → "BS". For one word, take its first two letters with the first uppercased: Warden → "Wa", Pyrotechnik → "Py". A one-letter name gives that letter.
  - **Tint**: a stable hash of the class **id** into a fixed palette of about 8 muted tints. The id locks after the first save, so the tint never shifts. Two classes may share a tint; their initials still tell them apart.
- **No asset**: the card back is not used, and ADR 0002 gains no new named role.
- **Shapes**:
  - **Small** (battle medallion, Konva): a tinted circle about 60px across with a dark stroke, as in prototype B.
  - **Large** (lobby class card, DOM): a tinted rounded rectangle filling the large-image slot, with the initials centred and large.

### Lobby ([Lobby class selection](issues/04-lobby-class-selection.md))

- **Protocol** (`src/net/protocol.ts`): new `select_class { classId }` (your own seat) and `set_ai_class { seat, classId }` (Host, AI seat) messages. Class ids use the deck-id wire grammar `[\w-]{1,64}` and are checked with a `requireClass` refusal mirroring `requireDeck`. `select_deck`/`set_ai_deck` stay as the override. `SeatState` gains `classId` next to `deckId`, with no "overridden" flag: the client compares `deckId` with the class's `defaultDeck`.
- **Runtime** (`src/server/room-runtime.ts`):
  - A class change sets `classId` and resets `deckId` to the class's `defaultDeck` in one step. Re-picking the current class is a no-op.
  - Ready clearing matches decks: your own change clears your ready, and a Host's AI change clears nobody's.
  - `endBattle` keeps every seat's class and deck. A seat release resets to the mode-spec class and its default deck, replacing today's `seat.spec.deck` reset.
  - An added enemy starts as `baby_spider` with its default deck and no longer copies the last seat's deck.
  - No `OwnershipSignal` for class selections.
- **UI** (`src/client/lobby-view.ts`, `lobby-flow.ts`):
  - A class gallery (every class in file order, no `classType` filtering) sits above a deck-override gallery (every deck, with the class's default marked and the Deck type chip removed).
  - Class cards use the **large** image, or the large placeholder (see Class image placeholder), and show the name, description, a `classType` chip, HP, "{energyName|Energy} N", hand draw and the signed initiative ("Initiative +0").
  - The seat chip shows the class name, plus the deck name only when it's overridden.

### Card editor ([Editor class authoring](issues/05-editor-class-authoring.md))

- **Home list**: a "Classes (N)" section with "+ New Class" sits above Decks. Each row shows `name (id · classType · HP/energy/draw · default deck name)`, Edit and 🗑.
- **Class editor view**: the form sits on the left and a Svelte preview card on the right. It's driven by a third `EditorSession` (`/api/save-class`, Ctrl/Cmd+S).
- **Draft and store**: a `class-draft.ts` handles field-level errors (validation errors, never dropped fields). A node-side `canonical-class-store.ts` handles load, save and delete against `classes.json`, tab-indented via `serializeTabIndented`, with hash-based conflict detection. It uses the shared `src/content/` validator.
- **Endpoints**: `/api/classes`, `/api/save-class`, `/api/delete-class`.
- **Form**:
  - The id auto-slugs until the first save, then locks, and the duplicate-id check applies to new classes.
  - `name` and `description` are required, and the name must be unique.
  - `classType` is a radio with no default.
  - `maxHp`, `energy` and `handDraw` are integers ≥ 1 and are never clamped.
  - `initiativeBonus` is a signed integer, defaulting to 0.
  - `energyName` has placeholder text "Energy", and a blank value omits the key.
  - The default deck is a required `<select>` labelled "Name (id)", with no preselection. A missing deck shows the raw id and an error.
  - `smallImage`/`largeImage` are free text, and a blank value omits the key. The filename-safety check applies, with a served-image preview beside each field. The preview shows exactly what players see: when `classImageUrl` returns `null` or the load fails, that's the placeholder, at the field's size, with the note "not served: shows placeholder".
- **Delete guards (server-side)**:
  - `deleteCanonicalClass` imports `modeSpecs` and the added-enemy default from `modes.ts` and refuses with the referrers named ("used by mode coop (seat queen); change src/content/modes.ts first").
  - `deleteCanonicalDeck` gains a `classFile` option and refuses a deck that is some class's `defaultDeck` ("default deck of class(es): …; pick another default deck first").
  - 🗑 stays enabled, and the refusal shows in the status line.
- **Deck type removal**: the radio leaves `DeckBuilder`, and `deckType` leaves `DeckDraft`, `DeckDefinition`, `CanonicalDeckEntry` and `DECK_TYPES`. `loadCanonicalDecks` rejects a legacy `deckType` with the catalog's message. The deck row shows `· default for: Warden, Pyrotechnik` in place of the type.

### Battle panel ([Battle panel class presentation](issues/06-battle-panel-class-presentation.md))

The chosen design is prototype variant B, on branch `prototype/battle-panel-class`, commit `081bad9`: `variantB` in `src/client/battle-panel-prototype.ts`.

- **Medallion**: a round small-image medallion (about 60px) overhangs the panel's top-left corner. It shows the small image, or the small placeholder (see Class image placeholder). It must not collide with the header in the enemy row: the prototype overlaps it by 4px, so shrink the overhang or nudge the medallion. It's outside the drop and float rect, which is fine.
- **Title block**: the seat name in bold (with "(you)"), and the class name in gold italic on a second line.
- **HP row**: "HP x/y" and "Block n" above a full-width HP bar, which keeps the per-hit tween.
- **Energy**: the `energyName` (default "Energy") label followed by one pip per `maxEnergy`, filled to the current energy. The energy bar, its tween and its "x/y" text are removed. There's no overflow rule, since the roster tops out at 3 and about 8 pips fit.
- Statuses and the deck/discard footer are unchanged.
- The client resolves class name, `energyName` and small image by `classId` from bundled content.

### Enemy policy ([Enemy policy and class data](issues/07-enemy-policy-class-data.md))

- **No change** to `chooseEnemyIntent` (`src/rules/enemy-policy.ts`). The session's `playAiTurn` loop already plays everything affordable, so the turn-end discard costs it nothing. The policy never reads `classId` or class content.

### Glossary

- CONTEXT.md already carries the Class entry and the retirement of Deck type. When the build lands, drop the "(until Class lands)" clauses from **Added enemy** and **Deck selection**, and the "(Being charted…)" pointer from **Class**. Remove the **Deck type** entry and its mention in **Canonical deck**.

## Testing Decisions

- A good test drives a public seam and checks observable outcomes (validation errors, battle state and events, lobby state and refusals, the panel data handed to a fake stage), never private helpers.
- **Content validation** (`test/content.test.ts`): each class-field rule, unknown-field rejection, a missing or empty classes file, an unresolved `defaultDeck`, unresolved mode-spec and added-enemy class references, the legacy `deckType` migration error, and the shipped roster validating. `classPlaceholder` is covered too: initials for a one-word, two-word, three-word and one-letter name, and a tint that's stable for an id and always from the palette. The flattening function turns class + seat + deck into the expected `CombatantSpec`. Prior art: the existing deck validation cases.
- **Rules** (`test/rules.test.ts`, `test/battle.test.ts`), on flat specs:
  - only combatant 0 is dealt at creation;
  - each combatant draws its own `handDraw` at its turn start, including with a reshuffle;
  - the unplayed hand, including mid-turn draws, goes to discard at turn end;
  - `classId` passes through to the public view.
  - `HandDiscarded` carries the unplayed hand's `cardIds` and sits between the status-hook events and the next `TurnStarted`; there's no event for an empty hand, and none when the actor dies at turn end.
  - Tests that used `createBattle(mode)` move to flat specs or the session seam. Expected hand contents change to the draw/discard rhythm.
- **Enemy policy** (`test/enemy-policy.test.ts`): expectations are unchanged except for hand contents under the new rhythm, and the tests move off `createBattle(mode)`.
- **Room runtime and protocol** (`test/room-runtime.test.ts`, `test/protocol.test.ts`, `test/lobby-flow.test.ts`):
  - `select_class`/`set_ai_class` parsing and the `requireClass` refusal;
  - the deck reset on a class change, and the no-op on re-picking the current class;
  - ready clearing, persistence across `endBattle`, the reset on seat release, and added enemies starting as `baby_spider`;
  - battle start builds combatants from the chosen class and deck.
  - Prior art: the existing `select_deck`/`set_ai_deck` tests.
- **Art contract** (`test/art-catalog.test.ts`): `classImageUrl` returns `null` for an absent filename and for non-card-art or path-unsafe names, and returns a URL for a canonical art filename.
- **Card editor**: `class-draft` field errors, class store round-trip and conflict detection, both delete guards naming referrers, and the legacy `deckType` rejection in `loadCanonicalDecks`. Prior art: the deck-draft and canonical-deck-store tests.
- **Session view** (`test/session-view.test.ts`): `HandDiscarded` reaches every viewer, including spectators, with `cardIds` intact.
- **Battle view-model**: the panel data carries the class name, `energyName` (with the default) and the small image resolved by `classId`: `smallImageUrl: string | null` from `classImageUrl`, plus the `classPlaceholder` initials and tint. `HandDiscarded` logs as "HandDiscarded (N)". No Konva tests, per ADR 0005.
- Test fixtures (`test/content-fixture.ts`, `test/lobby-fixtures.ts`, `test/battle-view-fixtures.ts`) gain classes.

## Out of Scope

These come from the map:

- The class art pipeline: extending the art-family contract (ADR 0002) or adding a portrait contract, and producing real portraits. Until then, class image filenames outside the card-art naming pattern aren't served and show the placeholder.
- Using the initiative bonus to weight turn order.
- The turn-order tracker UI.
- Hiding pvp from the lobby. It's a separate follow-up, and pvp keeps a valid class mapping.
- Rebalancing deck sizes for the per-turn draw and discard. That's editor tuning.
- Class-specific AI behaviour. Enemy classes differ only through their decks.
- Live pile updates and card animation: moving your hand and the deck/discard counts as `CardsDrawn`/`HandDiscarded` play, rather than at commit, and animating cards to and from the piles.

## Further Notes

- The coop Pyre used to fall back to the Warden deck and now plays Pyrotechnik. The coop enemy is a 40/3 Spider Queen against two 40-HP heroes, and the Host raises difficulty by adding Baby Spiders.
- The shipped 6–7-card decks will cycle much faster under draw 4 with a discard every turn. That's accepted; see Out of Scope.
- Pips have no overflow rule. A class authored with energy above about 8 is a later layout concern.

## Build Tickets

Frontier first: 11 and 14 can start now. After 12, tickets 13, 15, 16, 17 and 18 can run in parallel, and 19 comes last.

- [11: Move battle creation onto flat specs](issues/11-flat-spec-battle-creation.md): blocked by none
- [12: Classes drive combatant stats](issues/12-classes-drive-combatant-stats.md): blocked by 11
- [13: Per-turn draw and turn-end discard](issues/13-per-turn-draw-and-turn-end-discard.md): blocked by 12
- [14: Class image placeholder helpers](issues/14-class-image-placeholder-helpers.md): blocked by none
- [15: Battle panel class presentation](issues/15-battle-panel-class-presentation.md): blocked by 12, 14
- [16: Lobby class selection](issues/16-lobby-class-selection.md): blocked by 12, 14
- [17: Retire Deck type](issues/17-retire-deck-type.md): blocked by 12
- [18: Editor class authoring](issues/18-editor-class-authoring.md): blocked by 12, 14
- [19: Editor delete guards for classes and decks](issues/19-editor-delete-guards.md): blocked by 17, 18
