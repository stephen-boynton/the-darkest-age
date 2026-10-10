# ADR 0009: Player-experience settings live in one JSON file, and Rules receive them through `RulesConfig`

Status: Accepted

## Context

The values that set how the game feels (how long a turn lasts, how long each battle event is held on screen, how hard the planner AI searches, the size of the initiative die) were module consts or inline literals in three layers, so tuning one meant editing code. The card editor already edits canonical JSON under `src/content/data/` (ADR 0001), and Rules are deliberately free of JSON and content imports (ADR 0006, ADR 0008).

## Decision

1. **One canonical file, `src/content/data/settings.json`.** It holds `turnMs`, `eventMs`, `dieRolledMs`, `aiThinkMs`, `initiativeDie`, `vulnerablePercentPerStack` and `planner` (`nodeBudget` plus the eight scoring weights). Every field is required, except `vulnerablePercentPerStack` (see the amendment below). `validateSettings` (`src/content/settings.ts`) is the one copy of the rules: ranges, integers, the allowed die sizes, and unknown fields rejected at every level. The server, the client, the balance CLI and the card editor's store all use it, and an invalid file fails at startup. `DEFAULT_SETTINGS` equals today's behaviour, so a missing file or an untouched file changes nothing.
   **Amended 2026-10-10** (damage-types-and-vulnerable): `vulnerablePercentPerStack` (an integer from 1 to 100, the percentage of a hit each Vulnerable stack adds) joins the file and `RulesConfig`. It is the one optional field: when absent it defaults to 25, so settings files saved before it existed keep validating. A file the card editor saves always writes it.
2. **Rules get values through `RulesConfig`, never from JSON.** `RulesConfig` gains `initiativeDie` and `aiProfiles` (overrides of entries in the closed `AI_PROFILES` table by id). `rulesConfigFor(settings)` builds it. `createBattleFromSpecs`, `resolve` (the round-wrap initiative roll), `chooseEnemyIntent` and `aiProfileOf` read it; absent fields fall back to the built-in defaults, so Rules still run with no config.
3. **Server and client read the file directly.** `RoomRuntime` takes `settings` (turn length, and the rules config handed to every session it creates). The client imports the same file for its event holds and the AI think pause. Those client values are presentation only, so a server and client built from different files can disagree harmlessly; the turn clock the client shows is still the server's `turnMsRemaining`. A saved change takes effect on the next server restart and client reload.
4. **`aiThinkMs` is client-side.** The server's `playAiTurn` stays synchronous and deterministic. The client adds the think time to the hold of a `TurnStarted` event for an AI seat (`battleEventMs`), so the player sees whose turn it is before the AI's first play.
5. **The card editor edits it.** A Settings page saves through `POST /api/save-settings` with the same hash-conflict check as cards, decks and classes (`canonical-settings-store.ts`).

## Consequences

- `nodeBudget`, the weights and `initiativeDie` change AI and initiative outcomes. Replays rebuild from the initial state plus intents (ADR 0006), so a battle recorded under one set of settings replays differently under another. Live sessions are unaffected; don't keep recorded battles across settings edits. The shipped file equals the defaults, so existing replays and balance runs are byte-identical.
- `eventMs` has a floor of 500 ms because the battle stage's feedback tweens (up to 500 ms) must finish inside the shortest event hold.
- Presentation constants (layout, colours, tween durations) and protocol limits stay in code: they are not player-experience settings and rarely change.

## Considered Options

- **Send the client's pacing over the wire:** guarantees agreement, but adds a field to `session_established`/`session_resumed` (and every test that pins them) for values that only the client uses. Rejected.
- **Rules import `settings.json`:** simpler, but breaks the JSON-free Rules layer and makes the initiative die and AI weights invisible in `replay`'s inputs. Rejected in favour of `RulesConfig`.
- **Hot reload:** out of scope. The server reads the file once at startup, like the content catalog.
- **A schema library (Zod, Ajv):** the repo has none and every other validator is hand-rolled in the same style. Rejected.
