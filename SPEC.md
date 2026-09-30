The Darkest Age: multiplayer TypeScript spec
Sep 21, 2026 · @Stephen Boynton
Scope
Port the Game Logic Reference rules to TypeScript, run them authoritatively on a Node.js WebSocket server, and render on an HTML canvas client. The four-layer structure and import direction are kept unchanged.
• In scope: 1 human vs AI, 2 humans co-op vs AI, 1v1 PvP; reconnect; turn timer; deterministic replay.
• Out of scope: matchmaking, accounts, persistence beyond process memory, deckbuilding, spectators (protocol reserves you: -1).
• Rule behaviour matches the reference unless listed under Rules extensions.
Layer mapping
Content and Rules are shared code; Session runs only on the server; Presentation runs only in the browser. Imports point downward only, enforced by a lint rule on src/ paths.
Reference layer
TS module
Runs on
Notes
Content
src/content/
Server + client
JSON in data/, loaded and validated once at startup
Rules
src/rules/
Server + client
Pure, headless, deterministic; no timers, I/O or Math.random
Session
src/session/
Server
Pure class; seat-aware validation, auto phases, AI turns, per-viewer views
(new) Net
src/net/protocol.ts
Server + client
Message types and runtime parser
(new) Transport
src/server/
Server
ws rooms, seats, reconnect, turn timer
Presentation
src/client/
Client
Canvas renderer, event animator, input, socket client
flowchart LR
I[Client input] -->|Intent over WS| R[Room]
R --> S[BattleSession]
S -->|resolve| RU[Rules]
RU --> C[Content]
S -->|events + view per seat| R
R -->|update msg| A[Client animator]
A --> CV[Canvas]
The client never calls resolve(). It imports Rules only for types and Content for card rendering. BattleController from the reference is replaced by Room (server) plus the client animator, with the WebSocket in place of EventBus.
Rules layer port and extensions
The reference types, phases, effects, conditions, combo system and enemy policy port one-to-one, with camelCase field names. Ten extensions are required for more than two combatants, for networking and for initiative.
Extension
Reason
Combatant.team: number
"Allies" and "enemy" need a definition beyond index 0 vs 1
Combatant.alive: boolean
ActorDied fires once, on the transition, not on every death check
BattleState.rngState: number
RNG state in the snapshot makes resolve(state, intent) pure and serialisable
Intent.targetIndex?: number
Multiple enemies need an explicit target; omitted = first living enemy
RulesConfig.comboScope: 'team' | 'any'
Whether an opponent's slot can pair with yours; default team
Battle ends when fewer than 2 teams live
Replaces "fewer than 2 combatants"; identical in 1v1
BattleEnded.winnerTeam
Co-op has a winning team, not one winner index
BlockGained.targetId
SHIELD_TEAM grants block to every living ally, including the source
CardsDrawn.cardIds: string[] | null + count
Allows redaction for other viewers
BattleState.initiative: InitiativeEntry[] + CombatantSpec.initiativeBonus
Turn order is re-rolled each round by initiative instead of following seat order (ADR 0008)
Implementation rules:
• resolve() deep-clones once at entry (structuredClone); executor, combo and condition helpers mutate that draft. No caller outside rules/ sees mutation.
• RNG is seeded mulberry32 with Fisher-Yates shuffle. It is used for the initial deck shuffle, discard reshuffles, Roll effects (one step per Roll, hit or miss) and initiative (one d20 per living combatant each round, plus tiebreak draws for tied groups only).
• Enemy targeting is livingEnemies(src); ally effects use livingAllies(src), which includes the source.
• Turn order is initiative, re-rolled every round (rollInitiative in src/rules/initiative.ts, ADR 0008). Each living combatant, in index order, rolls d20 + its initiativeBonus; they act in descending total, ties going to the higher bonus and then to a deterministic RNG tiebreak. The order is stored in BattleState.initiative as { combatantIndex, roll, bonus, total } entries, highest first. A public InitiativeRolled { turnNumber, order } event precedes the round's first TurnStarted.
• turnNumber counts rounds. The next actor is the next entry after the active combatant whose combatant is still alive; a combatant killed mid-round loses its remaining turn. When no entry is left the round wraps: turnNumber increments, expiringBlock is marked, slot expiry and fallbacks run, then the completion check, and only then the new roll, so combatants killed at the boundary are not rolled. The first entry then becomes active. A combatant can act last in one round and first in the next (a double turn).
• Staging a synergy card while already holding a slot replaces it and emits SynergyExpired for the old slot.
• CardPlayed is emitted for synergy plays too, with row: 'synergy' and destination: 'exhaust'.
• getValidActions lives in Rules so EnemyPolicy and BattleSession share it.
Game modes
Three modes are defined as static CombatantSpec[] tables; turn order is decided by initiative each round, not by array order. HP and energy values are placeholders for balancing.
Mode
Combatants (index: id, team, controller, deck)
HP
Energy/turn
pve
0: player, 0, human, player_starter · 1: enemy, 1, ai, enemy_starter
40 / 40
3 / 3
coop
0: warden, 0, human · 1: pyre, 0, human (both coop_skirmish) · 2: wight, 1, ai, enemy_starter
35 / 35 / 90
3 / 3 / 4
pvp
0: north, 0, human · 1: south, 1, human (both shared_skirmish)
40 / 40
3 / 3
• coop_skirmish is new: 2× Attack, Defend, Mend, 2× Ember, Fire Strike. Ember and Mend are new synergy cards so allies can combo.
• shared_skirmish contents are not given in the reference; a placeholder list is used until the real deck is supplied.
• With comboScope: 'team', synergy cards in pve and pvp can never fire, because a solo team member has no partner. See Open questions.
Session layer
BattleSession is the sole caller of resolve(). It is pure: no sockets, no timers. submitIntent(combatantIndex, intent) returns every event produced until a human must act again.
Construction:

1. Build combatants from specs; shuffle each deck with the seeded RNG, in spec order.
2. Roll round-1 initiative. Start at TURN_START, turnNumber 1, with activeIndex set to the initiative winner, which gets the opening draw.
3. Run advance(); store the result as openingEvents, beginning with [InitiativeRolled, TurnStarted].
   Validation order (first failure wins; state untouched; one IntentRejected returned):
   Reason
   Condition
   battle_over
   Battle has ended
   out_of_turn
   Caller is not the active combatant, is AI-controlled, or phase is not MAIN
   invalid_card_index
   Index not an integer inside hand bounds
   row_unavailable
   Card lacks the row, or synergy conditions are unmet
   insufficient_resource
   Row exists and conditions pass, but energy is short
   invalid_target
   targetIndex given and not a living enemy of the caller
   advance() loop, with a 10,000-step guard:
   • Battle over: stop.
   • Phase not MAIN: resolve(state, null).
   • MAIN and active combatant is human: stop.
   • MAIN and active combatant is AI: resolve(state, EnemyPolicy.chooseIntent(...)).
   The AI therefore plays inside the same submitIntent call that ended the human turn. The session records human intents only in intentLog; the AI is deterministic, so seed plus log replays the battle.
   EnemyPolicy
   EnemyPolicy.chooseIntent(state, cards, config) returns one intent per call, played the way the active combatant's AI profile says. The profile is a named setting carried on the combatant (aiProfile) in the battle state, so seed plus log replays AI behaviour with no other input. Profiles are a closed table of data in Rules, each entry holding a search kind, a node budget and scoring weights; an unknown profile id fails content validation and battle construction. An absent profile means planner. Mode-spec seats and added enemies may name a profile; classes never do.
   • rules: the fixed pass order: close a pairable combo, stage a synergy slot, play the first affordable action card at its first valid target, end turn. The weak baseline.
   • planner (the default): the turn planner. It considers every distinct way to play out the rest of its turn, through the shared valid actions and resolve only, and scores the state each plan leaves at its own end of turn: won beats not lost beats lost, then weighted enemy HP lost, own HP, enemies killed, allies lost or expected lost, block that will stand, statuses' remaining value, staged slots' expected value, and a penalty for unspent energy. It plays the first step of the best plan and re-plans on every call.
   • The planner plans on a belief state: every draw pile reshuffled from its card multiset and rngState replaced, by an AI-private RNG seeded from public state only, so it never knows anyone's upcoming draws. Its work is bounded by a node budget (resolve calls), never by time. See ADR 0006.
   Hidden information
   The server is authoritative and sends each seat a BattleView, never the raw BattleState. Lockstep (send seed + intents, simulate on every client) is rejected because the seed reveals every deck order.
   Field
   Own combatant
   Other combatants
   hand
   Card ids
   null, plus handCount
   deck
   deckCount only
   deckCount only
   discard, exhaust, statuses, HP, block, energy, defended flags
   Full
   Full
   synergySlots
   Full
   Full
   rngState
   Never sent
   Never sent
   Events are redacted per viewer by redactEvents(): CardsDrawn.cardIds becomes null unless the viewer drew. All other events are public. Client-side prediction is not implemented; the view is replaced only by server updates.
   Wire protocol
   JSON text frames over one WebSocket per client; maximum inbound payload 4 KB. The discriminant field is t.
   type ClientMsg =
   | { t: 'session_establish'; displayName?: string }
   | { t: 'session_resume'; credential: string }
   | { t: 'create_room'; mode: 'pve' | 'coop' | 'pvp' }
   | { t: 'join_room'; roomId: string }
   | { t: 'leave' }
   | { t: 'select_deck'; deckId: string }
   | { t: 'set_ai_deck'; seat: number; deckId: string }
   | { t: 'select_class'; classId: string }
   | { t: 'set_ai_class'; seat: number; classId: string }
   | { t: 'set_ready'; ready: boolean }
   | { t: 'start' }
   | { t: 'intent'; seq: number; intent: Intent };

type ServerMsg =
| { t: 'session_established'; playerId: string; credential: string }
| { t: 'session_resumed'; playerId: string }
| { t: 'identity_error'; reason: 'invalid_message' | 'invalid_credential' | 'session_expired' | 'session_terminated' | 'no_session'; message: string }
| { t: 'room_list'; rooms: { roomId; mode; status: 'lobby' | 'in_battle'; hostName; seatsFilled; seatsTotal }[] }
| { t: 'room_state'; roomId; mode; status: 'lobby' | 'in_battle'; hostSeat: number; you: number;
seats: { index; name; team; controller; occupant: { displayName; connected } | null; classId; deckId; ready }[];
lastResult: { kind: 'won'; winnerTeam: number } | { kind: 'abandoned' } | null }
| { t: 'update'; events: BattleEvent[]; view: BattleView;
validActions: ValidAction[]; ackSeq: number | null;
turnMsRemaining: number | null }
| { t: 'rejected'; seq: number; reason: RejectReason }
| { t: 'error'; message: string };
• Lobby messages carry no credential: the socket's bound, active Player session is the authority. Without one the server answers identity_error no_session.
• room_state is a full snapshot (never a delta), sent to every seated socket on every change. room_list is pushed to browsing sockets (session-bound, unseated) on becoming browsing and whenever any room is created, closes, or changes seats or status; there is no list request.
• Lobby refusals are error with a reason and change nothing.
• roomId matches ^[\w-]{1,32}$, and deckId and classId ^[\w-]{1,64}$. Every inbound message is checked by parseClientMsg(); failures return error and change nothing.
• seq is client-chosen and monotonic per connection. ackSeq echoes it only to the submitting seat.
• A rejected intent sends rejected to the submitter only; no broadcast.
• update always carries the full view for that seat, so a lost or reordered event batch never desyncs state.
• validActions is computed by the server; it is empty when it is not that seat's turn.
• turnMsRemaining is relative to send time, avoiding client clock skew.
Server
One Node.js process using the ws package on port 8787 (PORT env). Rooms live in memory, keyed by a server-generated opaque roomId. A player creates a room for a mode (locked for the room's life) and becomes its Host; others join from the room list.
sequenceDiagram
participant A as Client A
participant R as Room
participant S as BattleSession
participant B as Client B
A->>R: session_establish, create_room(mode)
R-->>A: room_state (A is Host)
B->>R: session_establish, join_room(roomId)
R-->>A: room_state
R-->>B: room_state
A->>R: set_ready, start (B readies too)
R->>S: new BattleSession(specs, seed, seat decks)
R-->>A: room_state (in_battle), update(opening events, view A)
R-->>B: room_state (in_battle), update(opening events, view B)
A->>R: intent(seq, PLAY_CARD)
R->>S: submitIntent(0, intent)
R-->>A: update(events, ackSeq)
R-->>B: update(redacted events)
Rooms and seats:
• A room is lobby or in_battle. Seats are human and AI combatant indices from the mode spec. A joiner takes the lowest empty human seat; a seat held for a disconnected owner counts as occupied. A full or in-battle room refuses joins with error. Creating or joining releases your current seat first.
• Each seat starts on its mode-spec deck. A human picks any canonical deck for their own seat (clearing their ready); the Host may set any AI seat's deck. A released seat's deck resets to the default.
• Start is Host-only and needs every human seat filled and ready. Every lobby message except leave is refused in battle.
• A socket close holds the seat for the Player session's reconnect grace period (5 minutes). A session_resume re-seats the new socket, closes any previous socket with code 4000, and sends room_state (plus a snapshot update with no events in battle). Expiry, or an explicit leave, releases the seat; a Host's release passes the role to the lowest-numbered seated human.
• A won battle returns the room to its lobby right after the final update: seats and decks kept, every ready cleared, lastResult won. Any human seat release in battle abandons it (lastResult abandoned). A room closes as soon as its last owned seat is released.
• The battle seed is drawn from crypto.randomInt at start. Seed and intentLog are retained for replay.
Turn timer:
• 60 seconds per human turn. The timer is keyed on turnNumber:activeIndex, so playing cards does not reset it, and a double turn across a round wrap still re-arms it because turnNumber differs.
• On expiry the server submits END_TURN for the active seat and broadcasts the result.
• AI turns have no timer; they resolve synchronously inside submitIntent.
Client
The client opens on a DOM lobby: a display-name chip (entered once, remembered in localStorage), a live room list with a New room button per mode, and the room lobby (seat strip, class gallery above a deck-override gallery, Ready and the Host's Start). The battle is a single full-window Konva <canvas> sized to devicePixelRatio, shown in place of the lobby while a battle runs. Built with Vite.

Multiplayer endpoint (LAN playtest): the WebSocket URL is derived from the served page origin by default — hostname, port, and `ws`/`wss` scheme match the page protocol — so a second device on the LAN can open the host's advertised URL directly. For split client/server development, an explicit override is available as a query parameter: `?server=ws://<server-host>:8787`. The override must point at the server's advertised WebSocket endpoint (`resolveEndpointConfig`, see the `TDA_WS_URL` contract in `src/server/endpoint-config.ts`); no source edit is ever required. The derived default assumes same-origin serving (the client served by the server process it connects to); split client/server development (e.g. the Vite dev server on a different port) uses the `?server=` override. The current server accepts the WebSocket handshake on any path, so the derivation is path-agnostic. The one connection client uses this derivation (`deriveServerUrl` in `src/client/connection-client.ts`).
Layout, top to bottom:

1. Turn header: "Round N — X's turn" and seconds remaining. A turn tracker column on the stage's left edge lists this round's initiative order as class medallions with totals, highest first: the active combatant ringed in gold, finished ones dimmed, dead ones greyed and struck, and each roll readable on hover ("Warden — d20 13 + 4 = 17"). Each InitiativeRolled adds a log line.
2. Enemy team panels: name, HP bar, block, energy, status chips (type, magnitude, duration), deck and discard counts.
3. Synergy strip: every staged slot with owner, card and colour, and expiresOnTurn.
4. Ally team panels, same format; the viewer's own panel is outlined.
5. Hand: up to 5 cards showing name, art-family colour band, Action and Synergy costs and effect summaries.
6. End turn button and a 6-line event log.
   Event animation:
   • Each update is queued as a batch. The animator steps through its events at fixed delays (for example DamageDealt 320 ms, ComboFired 700 ms, TurnStarted 450 ms) and spawns floating numbers on the affected panels.
   • The batch's view is committed only after its last event plays, so HP bars and floaters stay in sync.
   • Input is ignored while a batch is playing. A snapshot update with no events commits immediately.
   Input flow:
7. Tap a card to select it; it lifts and shows Action and Synergy buttons. Each is enabled from validActions.availableRows; disabled buttons show unavailableReasons.
8. Tap a row button. If the Action effect targets an enemy and more than one enemy lives, enter targeting mode; otherwise send immediately.
9. In targeting mode, tap a living enemy panel to send PLAY_CARD with targetIndex. Tap elsewhere to cancel.
10. Tap End turn to send END_TURN.
    Connection: one WebSocket carries the Player session, lobby, and battle. The session credential is stored in sessionStorage, so a reload in the same tab resumes and re-seats the player, and each tab is a separate player. Reconnect uses exponential backoff, capped at 8 s, behind a Reconnecting… overlay with endpoint diagnostics. An identity failure establishes a fresh session and returns to browsing with a notice.
    Battle end: the final board stays up behind a Konva banner (Victory, Defeat, or Battle abandoned — a player left) with Return to lobby; input stays locked. A Leave button in the turn header confirms, then leaves the battle, ending it for everyone.
    Determinism and testing
    Same seed plus same human intent log must produce byte-identical BattleState and event log. Rules and Session tests run headless under node:test via tsx, with no socket.
    Required tests:
    [ ] Replay: two sessions, same seed and intents, deep-equal final state and events.
    [ ] Initiative: same seed gives the same order every round; ties go to the higher bonus, then the RNG tiebreak; the dead are never rolled; InitiativeRolled precedes the round's first TurnStarted.
    [ ] Poison magnitude 3, duration 2: tick count and total damage match the reference's stated behaviour.
    [ ] Block absorbs before health: 6 damage into 5 block yields amount 1, blocked 5.
    [ ] Strength and frail modify attack and defend; results floor at 0.
    [ ] Status clamp at ±99.
    [ ] Combo: two allies stage same-colour cards; both combo effects fire, each with its own owner as source.
    [ ] Fizzle: a condition that turns false before pairing emits SynergyFizzled for both slots.
    [ ] Expiry: slot staged on turn T survives the other combatants' turns and expires at T+1.
    [ ] Each RejectReason returned for its condition, state untouched.
    [ ] Redaction: other seats receive CardsDrawn.cardIds === null and hand === null.
    [ ] EnemyPolicy rules profile: pass order close combo, open slot, action, end turn.
    [ ] Simultaneous death yields winnerIndex -1.
    A lint rule forbids Math.random, Date and timers inside src/rules/, src/session/ and src/sim/.
    Open questions
    The reference is ambiguous or silent on these points. Each has a provisional answer in this spec; confirm against the Godot implementation.
    Question
    Provisional answer
    In 1v1, can the enemy close the player's synergy slot? EnemyPolicy pass 1 says "ally" but only one other combatant exists.
    comboScope: 'team' forbids it. 'any' restores the literal reading, where the enemy firing your slot-A effect damages itself.
    If opponents cannot pair, synergy cards in pve and pvp never fire. Intended?
    Unresolved; blocks balancing of those modes.
    Does a newly applied strength or frail status modify cards played the same turn?
    Yes: modifiers apply from every status the owner holds, as soon as it is applied.
    Poison duration 2: 2 ticks or 3? "Exactly N ticks" and "persists two full turns after activation" conflict.
    2 ticks: poison ticks at each of the owner's turn starts, then counts down, so duration N gives N ticks. Poison applied on another combatant's turn never ticks until the owner's next turn start.
    Whose stats apply to a combo effect, and who is its target?
    Both cards' combo effects fire, each with its own owner as source: slot A's at the target chosen when staging it, then the pairing card's at the play's target. A single-target effect whose target is dead or absent hits its source's first living enemy.
    Does SHIELD_TEAM apply frail?
    No; only DEFEND applies frail.
    Is the deck shuffled at battle start?
    Yes, with the seeded RNG, in spec order.
    Is CardPlayed emitted for synergy plays?
    Yes, row: 'synergy', destination: 'exhaust'.
    What happens when a combatant stages a second slot while holding one?
    The old slot is replaced and SynergyExpired emitted.
    Contents of shared_skirmish
    Not given; placeholder deck used.
