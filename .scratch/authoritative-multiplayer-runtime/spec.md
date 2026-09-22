# Authoritative Multiplayer Runtime

Status: ready-for-agent

## Problem Statement

The deterministic battle engine, canonical content, and shared art seams are complete, but a human still cannot actually play The Darkest Age against another person or against the AI over the network. There is no way to join a room, receive a battle view that hides other players' hands, submit an intent from the browser, survive a dropped connection, or see a finished battle rendered and animated on the canvas. The existing server entry and client bootstrap are deliberately minimal placeholder seams that leave this gap open.

## Solution

Complete the authoritative runtime so a player can open the client with a room and mode in the URL, join a `pve`, `coop`, or `pvp` room over WebSocket, and play the battle entirely from server-driven updates: seat-specific views with hidden information redacted, valid actions computed for the active seat, private rejections, 60-second human turn timers, synchronous AI turns, reconnect via seat tokens, and an animated canvas presentation that commits each authoritative view only after its event batch finishes playing. The server stays authoritative; the client never simulates the battle or calls `resolve()`.

## User Stories

1. As a player, I want to open the client with `?room=<id>&mode=<pve|coop|pvp>` and join that room, so that I can start a battle without installing anything or creating an account.
2. As a player, I want the server to create the battle only when the mode's required human seats are filled, so that co-op and PvP battles never start half-formed.
3. As a solo player in a `pve` room, I want to receive `joined` and then the initial `update` immediately, so that my battle begins as soon as I join.
4. As a co-op or PvP player, I want a `waiting` message telling me how many seats are still open, so that I know why the battle has not started.
5. As a player joining a full room, I want a clear `error` message and no state change, so that I understand I cannot join that room.
6. As a player, I want my seat assigned deterministically in human-combatant spec order, so that seat ownership is predictable and stable.
7. As a player, I want to play cards and end my turn by sending intents over the WebSocket, so that the server, not my browser, decides the outcome.
8. As the acting player, I want an `update` with events, my complete view, my valid actions, and my `ackSeq`, so that I can see exactly what my intent did.
9. As a non-acting player, I want the same battle update without an `ackSeq`, so that I stay synchronized without being told about intents I did not submit.
10. As a player, I want invalid, out-of-turn, malformed, duplicated, or non-monotonic intents rejected privately, so that mistakes never mutate the battle or leak other players' information.
11. As a player, I want my own hand and draw events visible only to me, so that opponents cannot learn my cards from the wire.
12. As an opponent, I want other players' hands shown as counts and `CardsDrawn.cardIds: null`, so that public information stays synchronized while private information stays hidden.
13. As a player, I want never to see the battle seed or deck order in any message, so that deck shuffling cannot be predicted client-side.
14. As a disconnected player, I want to rejoin with my seat token and be restored to my seat with a fresh snapshot, so that a network drop does not cost me the battle.
15. As a player reconnecting, I want my old socket replaced (closed with the defined code), so that a stale connection cannot submit intents in my name.
16. As a player, I want a reconnect snapshot with no replayed events that commits immediately, so that my board is correct instantly without a fake animation.
17. As a room owner of an abandoned room, I want the room disposed five minutes after its last socket closes, so that the server does not accumulate dead rooms.
18. As a player taking too long, I want my turn to auto-`END_TURN` after 60 seconds, so that one AFK player cannot stall the battle forever.
19. As a player, I want the 60-second timer keyed to the turn, not reset by playing cards, so that the timer reflects the whole turn.
20. As a player watching an AI turn, I want AI turns resolved synchronously with no timer, so that pacing feels immediate when it is not my turn.
21. As a player, I want the turn timer remaining time sent relative to send time, so that my countdown is accurate despite clock skew.
22. As a developer, I want every inbound message parsed and validated by the runtime (room-id pattern, sequence numbers, 4 KB limit), so that malformed traffic changes nothing.
23. As a player, I want to see the turn header (turn number, active combatant, seconds remaining), so that I always know whose turn it is and how long it lasts.
24. As a player, I want enemy panels showing name, HP, block, energy, statuses, and deck/discard counts, so that I can plan against the opposing team.
25. As a co-op player, I want ally panels in the same format with my own panel outlined, so that I can coordinate combos with my partner.
26. As a player, I want the synergy strip showing every staged slot's owner, card, colour, and expiry turn, so that I can plan combos.
27. As a player, I want my hand rendered with card names, art, action and synergy costs, and effect summaries, so that I can decide what to play.
28. As a player, I want card art served through the existing asset-serving boundary, so that presentation matches the canonical content.
29. As a player, I want cards I cannot play to show disabled rows with the reason, so that I understand why an action is unavailable.
30. As a player, I want targeting mode when an action can hit multiple living enemies, so that I choose my target deliberately.
31. As a player, I want to cancel targeting by tapping elsewhere, so that I am never stuck in targeting mode.
32. As a player, I want an end-turn control, so that I can pass my turn without playing everything.
33. As a player, I want a recent event log, so that I can reconstruct what just happened.
34. As a player, I want floating damage/effect numbers on affected panels during animations, so that combat feedback is legible.
35. As a player, I want events to animate in order and the view to commit only after the last event, so that HP bars and floaters stay in sync.
36. As a player, I want input ignored while an event batch is animating, so that I cannot submit intents against a stale view.
37. As a player, I want the client to reconnect automatically with capped exponential backoff, so that brief network interruptions self-heal.
38. As a developer, I want the room runtime to be the only transport code that touches sockets, with Session remaining pure and Rules untouched, so that layer boundaries hold.
39. As a developer, I want `pnpm verify` to cover the runtime end to end, so that the runtime cannot regress silently.
40. As a developer, I want deterministic replay to survive the full Session → Room flow, so that a seed plus the human intent log still reproduces the battle byte-for-byte.

## Implementation Decisions

- **Layering is unchanged.** `Content → Rules → Session → Transport/Server → Client`. `src/session/battle-session.ts` is already the sole caller of `resolve()` and stays pure (no sockets, no timers). Transport code in `src/server/` calls `BattleSession.submitIntent()` and translates results into protocol messages; it never duplicates card validation, enemy-policy decisions, or Rules logic. The client consumes Net types and the card-art presentation seam only; it never imports or calls `resolve()` (import-direction rules in `ARCHITECTURE.md`, ADR 0001–0004 respected).
- **Per-seat views are an allow-list projection.** Add view generation to Session (or a Session-adjacent pure module) that projects `BattleState` into a `BattleView` per viewer: own combatant gets full hand ids; others get `hand: null` plus `handCount`; `deck` is `deckCount`-only everywhere; `discard`, `exhaust`, statuses, HP, block, energy, defended flags, and `synergySlots` are public; `rngState` is never sent. The projection is an allow-list, not a shallow copy, so adding a private field later cannot leak by accident.
- **Event redaction already exists and is reused.** `redactEventsForViewer` preserves `CardsDrawn.count` and nulls `cardIds` for non-drawers; the Room applies it per recipient. Replay logs keep raw events.
- **Room runtime is one module with a socket-like interface.** Room creation on first join, mode selection, human-seat assignment in spec order, `waiting`/full-room behavior, `joined` tokens, socket replacement (close old socket with code 4000), no-event reconnect snapshots, and idle disposal (five minutes after the last socket closes) all live behind one room-runtime module in `src/server/`. The real `ws` server entry stays a thin adapter that feeds sockets and messages into that module. The room's seed comes from `crypto.randomInt`; seed and `intentLog` are retained for replay.
- **Single serialized mutation path for rooms.** All room operations (joins, intents, timers, disconnects, reconnects) funnel through one mutation path to prevent timer/reconnect races from producing duplicate submissions or updates.
- **Timers are injectable, not hard-coded.** The turn timer (60 seconds per human turn, keyed on `turnNumber:activeIndex`, not reset by playing cards; expiry submits `END_TURN` through `submitIntent` and broadcasts the result exactly like a human submission) is driven by an injected clock/timeout provider, so tests can advance time deterministically and the production entry binds real timers. AI turns have no timer and resolve synchronously inside `submitIntent` via `playAiTurn`.
- **Protocol hardening extends the existing parser.** `parseClientMsg` keeps the `^[\w-]{1,32}$` room-id pattern and mode whitelist; the runtime enforces monotonic per-connection `seq`, per-message acknowledgement (`ackSeq` only to the submitting seat), and the 4 KB inbound payload limit at the socket adapter. Failures return `error` and mutate nothing.
- **Session orchestration completion.** Finish the remaining orchestration gaps around the existing seam: guaranteed phase advancement with a hard guard against loops, AI execution boundaries, battle-over handling, valid-action refresh for the active seat after every state change, and human-intent logging that keeps `replay()` meaningful.
- **Client transport is a small module.** WebSocket connection management, seat-token persistence in `sessionStorage` per room, message handling into the animator, intent submission, and exponential reconnect backoff capped at 10 s. Room, mode, and server URL come from query parameters.
- **Presentation follows the SPEC layout.** Full-window canvas at devicePixelRatio, redrawn per animation frame: turn header, enemy panels, synergy strip, ally panels (own outlined), hand, end-turn control, event log. Hand interactions: select card → row buttons enabled from `validActions.availableRows` with `unavailableReasons` on disabled buttons → targeting mode when an action targets enemies and more than one lives → tap enemy panel or cancel. Event log and floating combat numbers spawn from event playback.
- **Event animator is a pure module with defined boundaries.** It queues update batches, steps events at fixed per-type delays, commits the batch's view after its final event, ignores input while animating, and commits empty-event (reconnect snapshot) updates immediately. It never simulates the battle.
- **Protocol message shapes are already defined in `src/net/protocol.ts` and stay as specified** (`joined`, `waiting`, `update`, `rejected`, `error`; `turnMsRemaining` relative to send time; `validActions` empty when it is not that seat's turn). Where runtime needs forced the existing loose typing to tighten, types come from Rules/Session rather than re-declared shapes.

## Testing Decisions

- **Good tests here test external behavior only:** what a seat receives on the wire, what the animator commits, what a headless Session returns for a given state and intent — never internal call counts or private fields. State mutation is checked via returned views/snapshots, not object identity.
- **Session seam (existing, headless).** Session orchestration, per-seat view projection, redaction, valid-action refresh, battle-over handling, and replay determinism are tested by constructing sessions and submitting intents directly. Prior art: `test/session-view.test.ts`, `test/replay.test.ts`, `test/turn-flow.test.ts`, `test/coop-battle.test.ts`.
- **Protocol seam (existing, pure).** `parseClientMsg` cases for every malformed shape, oversized frames, bad room ids, and unknown discriminants. Prior art: rules-level pure tests under `test/`.
- **Room runtime seam (the one new seam).** The room runtime exposes a socket-like interface; tests inject in-memory socket pairs plus an injectable clock, then drive join, seat assignment, waiting/full, intent → broadcast, private rejections, reconnect/token rebinding, socket replacement, timer expiry, and disposal behavior headlessly. The real `ws` binding is untested wiring in the server entry.
- **Animator seam (pure module).** Batches queued with a fake per-event delay source; assertions cover commit timing (after last event, immediately for empty batches), ordering, and input-locking state. Prior art: `test/card-view.test.ts` (headless DOM-free presentation logic).
- **End-to-end integration (one test, existing `pnpm verify` workflow).** Drive pve and a two-seat mode through the room runtime with in-memory sockets: join → initial updates → intent → broadcast → reconnect → timer expiry, asserting each seat's message sequence and view redaction. This test joins the existing verify workflow; no separate runtime test command is created.

## Out of Scope

- Matchmaking, accounts, authentication beyond in-memory reconnect tokens, lobbies, persistent profiles, or spectator mode (the protocol may reserve seat `-1` but delivers no spectator experience).
- Persistence beyond process memory, clustering, horizontal scaling, or durable replay storage.
- Deckbuilding or content-authoring changes (completed content/editor milestone); no new rules, card effects, combo behavior, AI heuristics, or balance changes beyond exposing the existing Rules/Session contract.
- Client-side prediction, lockstep simulation, or exposing the battle seed/deck order to clients.
- Visual redesign beyond the SPEC layout, responsive/mobile layouts, audio, VFX beyond the specified event animation, and production deployment infrastructure.
- Changes to the canonical content/art layout or bypassing the ADR 0001–0004 asset-serving and bundle boundaries.

## Further Notes

- `update` always carries a complete seat-specific view, so lost or reordered batches never permanently desynchronize; the animator's delayed commit is purely presentational.
- A reconnect snapshot contains no replayed events and commits immediately; all other updates wait for their event batch to finish.
- `shared_skirmish` placeholder content is accepted input; balancing is not a prerequisite.
- Timer-vs-reconnect races are mitigated by the single serialized room mutation path and `turnNumber:activeIndex` timer keys; tests must cover the reconnect-during-timer case.
- `pnpm verify` must pass, including content/art/editor integration checks and bundle-boundary restrictions; import-direction lint rules still apply to all new modules.
