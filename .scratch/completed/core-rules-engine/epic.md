# Epic: Core Rules Engine

**Status:** `draft`

**Goal:** A headless, pure, deterministic battle rules engine that can construct any game mode, resolve full battles from seed + intent logs, and produce byte-identical `BattleState` and event sequences.

## Problem / Opportunity

Every layer of The Darkest Age — Session, Server, Client — depends on Rules. Session calls `resolve()` to advance the battle. The server hosts Session. The client renders state produced by Rules. Without a solid, tested, deterministic Rules layer, everything built on top is unstable. The SPEC.md defines extensive behavior (phases, effects, conditions, resource costs, target selection, status ticking) that must be codified faithfully before any networking or rendering work begins. This epic captures that foundational work.

## Scope

- **Content layer:** Card data JSON, loading, validation, static definitions (`src/content/`)
- **Rules types and structures:** Combatant, BattleState, BattleEvent, Intent, and all extensions required for multi-combatant battles (`Combatant.team`, `Combatant.alive`, `BattleState.rngState`, `Intent.targetIndex`, `BattleEnded.winnerTeam`, etc.)
- **Core resolution:** `resolve()` function, phase machine (TURN_START, MAIN, TURN_END), effect execution, condition evaluation, target selection helpers, energy cost enforcement
- **Game mode specs:** Static `CombatantSpec[]` tables for `pve`, `coop`, and `pvp`; deck definitions including `coop_skirmish` and `shared_skirmish`; seeded deck shuffling in spec order
- **Determinism and replay:** Seeded mulberry32 RNG, `structuredClone` immutability at `resolve()` entry, intent log capture, replay test harness
- **Status system:** Poison ticking, block absorption, strength/frail modifiers, status clamping at ±99
- **Discard and exhaust:** Card flow, exhausted cards, discard pile management
- **Validation:** `getValidActions` for human-turn constraint checking (energy, rows, targets, synergy conditions)

## Out of Scope

- Synergy combo system (staging, pairing, expiry, fizzle, `comboScope`) — see [Combat Systems epic](../combat-systems/epic.md)
- EnemyPolicy AI opponent behavior — see [Combat Systems epic](../combat-systems/epic.md)
- Session layer, seat management, auto-phase advancement
- WebSocket server, room management, reconnect logic
- Client canvas renderer, event animation, input handling
- Wire protocol, message framing, payload limits
- Turn timer, client-side prediction, snapshot updates

## Success Criteria

- [ ] `resolve(state, intent)` is pure — no side effects, no `Math.random`, no timers
- [ ] Same seed + same intent log → byte-identical final `BattleState` and event sequence
- [ ] All game modes (`pve`, `coop`, `pvp`) can be constructed from specs and resolved deterministically
- [ ] `getValidActions` returns correct `AvailableAction[]` for any human combatant at `MAIN` phase
- [ ] Status effects behave per SPEC: poison ticks with correct magnitude and duration, block absorbs before HP, strength/frail modify attack/defend and floor at 0, status clamped at ±99
- [ ] Deterministic replay test passes: two sessions with identical seed and intents produce deep-equal final states
- [ ] Lint rule forbids `Math.random`, `Date`, and timers inside `src/rules/`
- [ ] Content JSON validates at startup and fails fast on schema mismatch

## Sub-features / Phases

| # | Name | Description | Size |
|---|------|-------------|------|
| 1 | Content Layer | Card data JSON, loading, validation, static definitions | small |
| 2 | Rules Types & Structures | Combatant, BattleState, BattleEvent, Intent with multi-combatant extensions | medium |
| 3 | Core Resolution | `resolve()`, phase machine, effects, conditions, target selection, energy enforcement | large |
| 4 | Game Mode Specs | `pve`, `coop`, `pvp` combatant tables; deck definitions; seeded shuffling | small |
| 5 | Determinism & Replay | mulberry32 RNG, structuredClone immutability, replay test harness | medium |
| 6 | Validation & Edge Cases | `getValidActions`, status ticking, block absorption, simultaneous death | medium |

## Dependencies

**Upstream:** None — this is the first epic.

**Downstream:** 
- [Combat Systems epic](../combat-systems/epic.md) extends the rules engine with combos and AI
- Session layer (submits intents, manages phase loop)
- Server layer (hosts Session in rooms)
- Client layer (renders state produced by Rules)

## Risks and Assumptions

- **Assumption:** The reference's stated rule behavior (e.g., poison duration, block absorption order, modifier flooring) is correct and can be implemented without consulting the Godot source. The SPEC lists open questions with provisional answers; some may need `to-questionnaire` validation against the Godot implementation.
- **Risk:** `shared_skirmish` deck contents are not specified. A placeholder will be used, which may need replacement later.
- **Risk:** `comboScope` implications on `getValidActions` — in team modes, synergy rows may be unavailable due to lack of partner, which affects validation logic. This epic must not prematurely bake in combo behavior.

## Further Notes

- The SPEC requires a lint rule on `src/rules/` imports. This should be enforced from the start.
- Content JSON should live in `src/content/data/` and be loaded once at startup.
- The `resolve()` implementation should deep-clone once at entry and mutate only the draft. No caller outside `src/rules/` should observe mutation.
- Turn number increment logic: wraps when `activeIndex` returns to an index ≤ previous value.
