# ADR 0001: Canonical content layout

Date: 2026-09-22
Status: Accepted

## Context

The card editor was built against an older, editor-owned layout:

- Cards as per-file JSON under `data/cards/{id}.json`
- Decks as per-file JSON under `data/decks/{id}.json`
- Art under `art/base_cards/cut/`
- An editor-specific `CardDefinition` shape (`cost` / `effect_type` / `effect_params` / `synergy: CardMode`)

The game itself already has a different canonical layout:

- `src/content/data/cards.json` — a single validated card catalog (id, name, colour, actionCost, synergyCost, action effects, synergy) consumed by `src/content/catalog.ts` via `validateContent`
- `src/content/data/decks.json` — a single deck catalog (`{ deckId: cardId[] }`)
- `src/art/` — checked-in card art named `{Family}_Card_{tier}_{emblem_text_panel|text_panel}.png`

Two layouts means every editor save would need a manual copy + format conversion before the game could load it. Ticket 01 (canonical card round trip) requires saving from the editor straight into the representation the content catalog consumes.

## Decision

1. **Canonical card representation** is the entry shape of `src/content/data/cards.json`, exactly what `validateContent` validates: `id`, `name`, `colour`, `actionCost`, `synergyCost`, optional `exhaust`, `action` (list of `{ kind, amount, duration? }` effects), `synergy` (`{ effect, expiresAfterTurn }`), plus `art_family` / `art_tier` metadata so art survives the round trip.
2. **The card editor reads and writes `src/content/data/cards.json` directly.** There is no editor-owned parallel card store and no conversion step between editor save and catalog load.
3. **Art** canonical location is `src/art/`. The editor keeps serving `/art/base_cards/cut/…` URLs (its components and existing references use that prefix); the dev server maps those URLs onto `src/art/` — a read-only, purely presentational alias.
4. **Decks** use the canonical layout too (ticket 02): the editor reads and writes `src/content/data/decks.json` (`{ deckId: cardId[] }`) directly, validating every entry against the canonical card catalog — empty decks and unknown card references are rejected with actionable errors. Save/delete operate on the canonical file; the legacy `data/decks/` per-file layout is gone and no code writes to it. The canonical deck contract stores only the id → card id list; the editor's display name, deck type, and description are editor draft state and are not persisted canonically.

   **Amended 2026-09-26** (lobby-and-deck-selection, "Canonical deck metadata"): canonical decks now persist player-facing metadata. Each entry is `{ deckId: { name, description, deckType, cards } }`. All fields are required, names are unique, and `deckType` is a descriptive playtest label (`player | enemy | both`) that never restricts selection. The editor uses these canonical keys directly; name, type and description are no longer editor-only draft state.
5. **The editor's draft conversion and validation seams adapt to the canonical contract.** Editor features the canonical contract cannot express (conditions, combo effects, AoE effect types, statuses outside poison/strength/frail, colours outside red/blue/green) are rejected with actionable, field-mapped validation errors — never silently dropped or converted.

   **Amended 2026-09-27** (synergy-conditions-and-combos): staging conditions and combo effects are now expressible in the canonical contract. The `synergy` block is `{ conditions?, fallback?, effect, expiresAfterTurn }`: `conditions` lists staging conditions (`selfHpBelow { threshold }`, a fraction of max HP in (0, 1], and `didNotDefendLastTurn`), `fallback` lists the card's non-synergy powers, and `effect` is the combo effect. `damageAll` joins the effect kinds, and a card has `action` or `synergy`, never both. The editor saves Synergy mode's primary effect as `fallback`, its combo effect as `synergy.effect` (`attack_all` as `damageAll`), and `self_hp_below` / `did_not_defend_last_turn` as the two condition kinds. This decision's rejection now applies only to what remains unsupported: the other condition types (`target_hp_below`, `self_has_status`, `ally_has_synergy_staged`), `debuff_all`, combo effects or conditions on Action cards, and the statuses and colours above.

## Consequences

- A card saved in the editor is loaded by the validated content catalog on the next game start with no migration (covered by `test/card-editor-canonical-round-trip.test.ts`).
- Cards in the shipped catalog that use canonical-only kinds the editor cannot yet represent (e.g. `draw`) load with that mode disabled rather than being corrupted.
- `data/` and `art/base_cards/cut/` are legacy names only; `data/` has been removed now that ticket 02 (decks) has migrated. No code should write to them.
