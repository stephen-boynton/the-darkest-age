# 10: Class image placeholder

Type: grilling
Status: resolved
Blocked by:

## Question

What exactly does a class show when it has no image, or when its image isn't served? Under [Editor class authoring](05-editor-class-authoring.md), portrait filenames are never served until the out-of-scope art pipeline lands, so this placeholder is what every lobby class card and battle medallion shows throughout this effort.

- [Class content schema](01-class-content-schema.md) said only "like card art falling back to the card back". [Battle panel class presentation](06-battle-panel-class-presentation.md) prototyped a tinted circle with the class initials and deferred the real choice back to 01.
- Options include: the card-back named asset (ADR 0002 special role), a code-drawn initials medallion or card (no asset), or a new named placeholder asset. The large (lobby) and small (panel) cases can differ.
- How the client detects "not served": a failed image load, or a pure check such as `artUrlToFilename` returning nothing.
- Fold the answer into `.scratch/classes/spec.md` (the Lobby and Battle panel sections, and user story 21), then clear its "(pending 10)" markers.

## Answer

A code-drawn initials placeholder: no asset and not the card back. With every roster class imageless, the placeholder *is* each class's look, so it has to tell the classes apart.

- **Look**: `classPlaceholder({ id, name }) → { initials, tint }`, pure, in `src/content/`.
  - Initials come from `name`: the first letters of the first two words for a multi-word name ("SQ", "BS"), the first two letters for a one-word name ("Wa", "Py"), and the letter itself for a one-letter name.
  - Tint is a stable hash of the id into a fixed palette of about 8 muted tints. A shared tint is acceptable.
  - Small (battle medallion) is a tinted circle about 60px across with a dark stroke. Large (lobby card) is a tinted rounded rectangle with the initials centred.
- **Detecting "not served"** is both an up-front check and a load-error fallback. `classImageUrl(filename)` in `src/content/art.ts` returns `null` when there's no filename or `artUrlToFilename` rejects it, which means the placeholder shows with no request. If a well-formed URL fails to load, the renderer swaps to the placeholder once.
- **Editor preview**: shows what players see, including the placeholder and the note "not served: shows placeholder".
- Folded into [spec.md](../spec.md): a new Class image placeholder section, Lobby, Battle panel, Card editor, user story 21 and Testing Decisions (content, art contract, battle view-model). All "(pending 10)" markers are cleared and the spec is `ready-for-agent`.
