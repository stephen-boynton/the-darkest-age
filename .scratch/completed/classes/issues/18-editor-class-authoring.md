# 18: Editor class authoring

**What to build:** Content authors create and edit classes in the card editor, without touching JSON. See [Editor class authoring](05-editor-class-authoring.md).

- **Home list:** a "Classes (N)" section with "+ New Class" sits above Decks. Each row shows `name (id · classType · HP/energy/draw · default deck name)` and Edit.
- **Class editor view:** the form sits on the left and a live Svelte preview card on the right. It's driven by a third `EditorSession`, which saves via `/api/save-class` and Ctrl/Cmd+S. `/api/classes` loads the classes.
- **Draft and store:**
  - A class draft reports field-level errors; fields are never silently dropped or clamped.
  - A node-side canonical class store handles load and save against `classes.json`, tab-indented via `serializeTabIndented`, with hash-based conflict detection.
  - Both use the shared per-class validator from ticket 12.
- **Form:**
  - The id auto-slugs from the name until the first save, then locks. The duplicate-id check applies to new classes.
  - `name` and `description` are required, and the name must be unique.
  - `classType` is a radio with no default.
  - `maxHp`, `energy` and `handDraw` are integers ≥ 1 and are never clamped.
  - `initiativeBonus` is a signed integer, defaulting to 0.
  - `energyName` has placeholder text "Energy", and a blank value omits the key.
  - The default deck is a required select labelled "Name (id)", with no preselection. A missing deck shows the raw id and an error.
  - `smallImage`/`largeImage` are free text, and a blank value omits the key. The filename-safety check applies. Beside each field, a preview shows exactly what players see: when `classImageUrl` returns `null` or the load fails, that's the placeholder at the field's size, with the note "not served: shows placeholder".

Deleting classes and the deck delete guard are ticket 19.

**Blocked by:** 12 (Classes drive combatant stats), 14 (Class image placeholder helpers)

**Status:** ready-for-agent

- [ ] Class-draft tests: each field error (required name, description, type and default deck; integers ≥ 1; unique name; filename safety), never dropped or clamped values
- [ ] Class-store tests: load/save round-trip (tab-indented, blank optional fields omitted) and conflict detection
- [ ] The Classes section sits above Decks with "+ New Class", and rows show the listed summary
- [ ] The id auto-slugs until the first save, then locks
- [ ] The preview card updates live, and the image previews show the placeholder with the "not served" note for unserved names
- [ ] Ctrl/Cmd+S saves through `/api/save-class`, and a saved class validates in the game's content load
