# Room lobby lifecycle

Type: grilling
Status: resolved

## Question

How does a Room behave on the server before, between, and after battles, now that it no longer starts the moment its seats fill?

Settle:
- Which states a room moves through (lobby, in battle, back to lobby), and what the room list shows. Are in-battle or full rooms listed? What details (mode, host, seats filled)?
- A disconnect during the lobby: is the seat held for the reconnect grace window, and what happens to its ready state and deck selection?
- When ready resets: on a deck change, a join or leave, a host change, or a rematch.
- How the host passes, and what happens when the last human leaves (idle disposal already exists).
- Whether the current URL direct-join (`?room=&mode=`) survives as a dev shortcut or is removed.

## Answer

Resolved 2026-09-26 (grilling). Guiding rule from the human: keep it as simple as possible for playtesting; keep existing logic where it exists, otherwise end the battle when any player leaves. Several points were already acted out by the approved throwaway prototype (`prototype/lobby-look`, `model.ts`) and are confirmed here.

- **States**: a Room is `lobby` or `in_battle`. Server-generated opaque room ids; no custom room names. The room list shows every room (in-battle and full ones dimmed), per "Lobby and deck selector look".
- **Battle end → lobby**: on `BattleEnded` the server returns the room to `lobby` immediately, keeping seats and deck selections and clearing every seat's ready. The client keeps the final board until the player clicks "Return to lobby", then shows the result strip.
- **Seats**: a joiner takes the lowest empty human seat; no shifting. A disconnected seat still counts as occupied (fixes today's bug where `handleJoin` fills the first socket-less seat and overwrites a held owner).
- **Disconnect vs leave**: disconnect keeps the existing behaviour in lobby and battle alike: the seat is held for the reconnect grace window (5 min); expiry releases it. An explicit Leave (or joining/creating another room) releases the seat at once.
- **Any seat release mid-battle abandons the battle**, in every mode: leave or grace expiry ends the battle with no winner, and the remaining players return to the lobby with result strip "Battle abandoned — a player left". The battle screen gets a Leave button that sends the same `leave` message the lobby uses.
- **Host**: readies like everyone else; Start needs every human seat filled and ready. When the host's seat is released (leave or grace expiry), the host passes to the lowest-numbered seated human.
- **Ready** clears on: that seat changing its deck; every seat on return from battle. Joins, leaves, host changes and host AI-deck overrides do not touch ready.
- **Closing**: when the last owned seat is released the room closes immediately and leaves the list; the idle-disposal timer retires.
- **URL direct-join** (`?room=&mode=`) is removed; `README.md` and `docs/lan-playtest.md` are updated to the lobby flow.
- Out of scope: AI takeover of an abandoned seat; forfeit wins.
