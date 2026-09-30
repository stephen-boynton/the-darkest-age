# 05: Editor class authoring

Type: grilling
Status: resolved
Blocked by: 01

## Question

How does the card editor (`src/card-editor/`) author classes?

- A class draft form and store, following the `card-draft` / `deck-draft` and `canonical-deck-store` patterns, with validation errors rather than dropped fields.
- A default-deck picker, and placeholder-backed small and large image fields.
- How the editor surfaces the two deletion guards settled in Class content schema: it refuses to delete a class that a mode spec or the added-enemy default names, and a deck that is some class's `defaultDeck`.
- Removing the `deckType` field from the deck form and store (Deck type is retired).
- An optional energy-name field (blank means "Energy") and a signed initiative-bonus field.

## Answer

Resolved by grilling on 2026-09-27.

**Placement.** A third home-list section, "Classes (N)" with "+ New Class", sits **above** Decks: classes are now the entry point. Each row shows the name, `(id · classType · HP/energy/draw · default deck name)`, then Edit and 🗑. Edit opens a class editor view with the form on the left and a preview card on the right, driven by a third `EditorSession` (`/api/save-class`; Ctrl/Cmd+S saves). New dev-middleware endpoints are `/api/classes`, `/api/save-class` and `/api/delete-class`, backed by a node-side `canonical-class-store.ts` (load, save and delete against `src/content/data/classes.json`, tab-indented via `serializeTabIndented`, with hash-based conflict detection like decks).

**Deletion guards.** These are server-side refusals, following the existing card guard (`deleteCanonicalCard`):
- `deleteCanonicalClass` imports `modeSpecs` and the added-enemy default from `src/content/modes.ts`. It refuses to delete a referenced class and names the referrers, e.g. *Class "spider_queen" is used by mode coop (seat queen); change src/content/modes.ts first*.
- `deleteCanonicalDeck` gains a `classFile` option. It refuses to delete a deck that is some class's `defaultDeck`, e.g. *Deck "x" is the default deck of class(es): warden, pyrotechnik; pick another default deck first*.
- The 🗑 button stays enabled, and the refusal shows in the status line.

**Class ids lock after the first save.** The id auto-slugs from the name until the first save (like decks), then becomes read-only, because mode specs reference class ids in code. To fork a class, create a new one. The duplicate-id check applies to new classes.

**Default-deck picker.** A `<select>` of every canonical deck, labelled "Name (id)". A new draft starts blank with the validation error "Default deck is required". It has no preselection and no "+ New deck" shortcut. An existing class whose deck has disappeared shows the raw id and a "Default deck "x" doesn't exist" error.

**Image fields.** `smallImage` and `largeImage` are free-text filenames, and a blank field omits the key. The only check is filename safety: no path separators, `..` or `:`, and it must end in `.png`. A preview beside each field shows whatever the art server actually serves.

*Correction to [Class content schema](01-class-content-schema.md):* "path safety" means this filename check, **not** `artUrlToFilename`. `artUrlToFilename` also requires the card-art naming pattern (`parseArtFilename`), so a portrait name like `spider_queen_large.png` is never served and always shows the placeholder. That's accepted until the out-of-scope art pipeline adds a portrait contract.

**Deck type removal.**
- The radio leaves `DeckBuilder`, and `deckType` leaves `DeckDraft`, `DeckDefinition` and `CanonicalDeckEntry`, along with `DECK_TYPES` and the deck store's validation.
- `loadCanonicalDecks` rejects a legacy `deckType` with the catalog's migration message, as it does for the legacy bare card list.
- The deck row replaces `· player ·` with `· default for: Warden, Pyrotechnik` when classes use the deck, which shows the deck guard before anyone clicks 🗑.

**Validation location.** A per-class validator is extracted into `src/content/` and used by `validateContent`. The editor's class store imports it, the same way `api.ts` imports `src/content/art.js`, so there's one copy of the rules. `class-draft.ts` stays editor-side for field-level UI errors (validation errors, never dropped fields).

**Form fields.**
- `maxHp`, `energy` and `handDraw` are integer inputs ≥ 1. Non-integers or blanks show field errors and are never clamped.
- `initiativeBonus` is a signed integer input, defaulting to `0` on a new draft.
- `energyName` is a text input with the placeholder text "Energy". A blank or whitespace-only value omits the key.
- `classType` is a player/enemy/both radio with **no default** on a new draft, so it shows a validation error until picked.
- `name` and `description` are required, and the name must be unique ignoring case and surrounding whitespace.

**Preview card.** A small Svelte card shows the large image (or the placeholder), name, class type, and stats: HP, "{energyName or Energy} N", draw, and a signed initiative such as "+2" or "−1". The small image appears as a thumbnail. It shares no code with the game's lobby class card.
