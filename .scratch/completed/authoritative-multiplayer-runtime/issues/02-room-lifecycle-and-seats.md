# 02: Add room lifecycle and seat ownership

**What to build:** A room runtime that lets players open or rejoin a PvE, co-op, or PvP room and receive the correct lifecycle messages and authoritative initial state.

**Blocked by:** 01: Complete the authoritative Session contract

**Status:** done

- [x] A first join creates a room with a server-generated seed and the requested mode, while subsequent joins use the existing room mode and battle.
- [x] Human seats are assigned deterministically in human-combatant specification order.
- [x] PvE sends `joined` followed immediately by an initial `update`; co-op and PvP send `waiting` until all required human seats are present, then start the battle and send each seat its own initial update.
- [x] A join to a full room sends a clear `error` and does not alter room or battle state.
- [x] Each successful join receives a reconnect token; a valid token restores the original seat and sends a complete snapshot with no replayed events.
- [x] Rebinding a seat closes its previous socket with the defined replacement code, so the stale connection cannot submit intents.
- [x] A room with no open sockets is disposed five minutes after its last socket closes, using an injectable clock or timeout provider for deterministic tests.
- [x] Headless socket-like tests cover creation, waiting, seat assignment, full-room rejection, reconnect snapshots, socket replacement, and idle disposal.
