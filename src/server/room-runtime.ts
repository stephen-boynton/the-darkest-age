import { randomInt } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { parseClientMsg, type ClientMsg } from '../net/protocol.js';
import { createBattleSession } from '../session/index.js';
import { BattleSession, redactEventsForViewer } from '../session/battle-session.js';
import { PlayerSessionRegistry, isValidCredentialShape, CLEANUP_HANDOFFS } from './player-sessions.js';
import type { PlayerSession, OwnershipSignal } from './player-sessions.js';
import type { BattleCatalog } from '../session/index.js';
import type { BattleFactory } from '../rules/battle.js';
import type { BattleEvent, CardDefinition, Intent, Mode } from '../rules/types.js';
import type { ServerMsg } from '../net/protocol.js';

/** Socket-like surface the room runtime needs; the ws adapter maps onto this. */
export interface RoomSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

/** Injectable clock/timeout provider so tests advance time deterministically. */
export interface Clock {
  setTimeout(fn: () => void, ms: number): unknown;
  /** Monotonic wall clock in milliseconds, for turnMsRemaining. */
  now(): number;
}

export interface RoomRuntimeOptions {
  /** Content catalog: mode combatant specs, decks, and card definitions. */
  catalog: BattleFactory & { cards: readonly CardDefinition[] };
  clock?: Clock;
  /** Server-generated battle seed; injectable for deterministic tests. */
  seed?: () => number;
  /** Reconnect token generator; injectable for deterministic tests. */
  token?: () => string;
  /** Test-only session factory; production sessions come from the content catalog. `deckIds` holds one deck id per combatant index. */
  sessionFor?: (mode: Mode, seed: number, catalog: BattleCatalog, deckIds: readonly string[]) => BattleSession;
  /** Session lifetime in milliseconds; sessions never expire when null. */
  sessionLifetimeMs?: number | null;
  /** Reconnect grace period for a disconnected session; registry default when unset. */
  reconnectWindowMs?: number;
  /** Test-only player-session registry; production uses the default. */
  sessions?: PlayerSessionRegistry;
  /** Safe structured ownership-signal sink; outcome metadata only (ticket 04). */
  onSignal?: (signal: OwnershipSignal) => void;
}

const REPLACEMENT_CLOSE_CODE = 4000;
/** Socket close code when the owning session expired or was terminated. */
const SESSION_ENDED_CLOSE_CODE = 4001;
const DISPOSAL_MS = 5 * 60 * 1000;
const MAX_INBOUND_BYTES = 4096;
const TURN_MS = 60 * 1000;

interface Connection {
  roomId: string;
  seat: number;
  /** Highest accepted sequence number on this connection. */
  lastSeq: number;
}

/** True when the given view/state rests on a living human's MAIN turn. */
function isHumanTurn(view: { phase: string; activeIndex: number; combatants: ReadonlyArray<{ alive: boolean; controller: string }> }): boolean {
  const active = view.combatants[view.activeIndex];
  return view.phase === 'MAIN' && !!active && active.alive && active.controller === 'human';
}

interface Room {
  id: string;
  mode: Mode;
  /** Human combatant indices in specification order; seat i is humanSeats[i]. */
  humanSeats: number[];
  tokens: (string | undefined)[];
  /** Seat i is owned by the player session with this playerId (ticket 02). */
  owners: (string | undefined)[];
  /** Seat i is owned by the session with this credential, for termination. */
  credentials: (string | undefined)[];
  sockets: (RoomSocket | undefined)[];
  session?: BattleSession;
  /** Timer guard: the `turnNumber:activeIndex` the armed timer belongs to. */
  timerKey?: string;
  /** Wall-clock deadline of the armed turn timer, for turnMsRemaining. */
  turnDeadline?: number;
}

/** One room-runtime module owning all room lifecycle and seat ownership. */
export class RoomRuntime {
  private readonly rooms = new Map<string, Room>();
  private readonly connections = new Map<RoomSocket, Connection>();
  private readonly clock: Clock;
  private readonly seed: () => number;
  private readonly token: () => string;
  private readonly catalog: RoomRuntimeOptions['catalog'];
  private readonly sessionFor: NonNullable<RoomRuntimeOptions['sessionFor']>;
  private readonly sessions: PlayerSessionRegistry;
  private readonly onSignal: (signal: OwnershipSignal) => void;
  private readonly cards: ReadonlyMap<string, CardDefinition>;

  constructor(options: RoomRuntimeOptions) {
    this.catalog = options.catalog;
    this.clock = options.clock ?? { setTimeout: (fn, ms) => setTimeout(fn, ms), now: () => performance.now() };
    this.seed = options.seed ?? (() => randomInt(0, 2 ** 31));
    this.token = options.token ?? (() => randomUUID());
    this.sessionFor = options.sessionFor ?? ((mode, seedValue, cat, deckIds) => createBattleSession(mode, seedValue, cat, this.cards, deckIds));
    this.onSignal = options.onSignal ?? (() => undefined);
    this.sessions = options.sessions ?? new PlayerSessionRegistry({
      clock: this.clock,
      newPlayerId: this.token,
      newCredential: this.token,
      sessionLifetimeMs: options.sessionLifetimeMs ?? null,
      // Explicit cleanup handoff (ticket 03): when a session ends by expiry
      // or termination, its owned Room state is released right here — seats
      // it owned cannot be reclaimed, and empty rooms arm idle disposal.
      onLifecycleEnd: session => this.releaseSessionSeats(session.playerId),
      onSignal: signal => this.onSignal(signal),
      ...(options.reconnectWindowMs !== undefined ? { reconnectWindowMs: options.reconnectWindowMs } : {})
    });
    this.cards = new Map(options.catalog.cards.map(card => [card.id, card]));
  }

  /**
   * Serialized mutation path: parses and validates an inbound message, then
   * routes it. Malformed input gets an `error` and mutates nothing.
   */
  handleMessage(socket: RoomSocket, input: unknown): void {
    // The 4 KB inbound cap (SPEC wire protocol): raw socket frames arrive as
    // strings; already-parsed objects are measured the same way.
    const size = typeof input === 'string' ? input.length : JSON.stringify(input ?? '').length;
    if (size > MAX_INBOUND_BYTES) {
      this.send(socket, { t: 'error', message: 'message too large' });
      return;
    }
    let parsed: ClientMsg;
    try {
      parsed = parseClientMsg(input);
    } catch {
      // Identity messages fail with an explicit identity error; other
      // malformed input keeps the existing generic room/battle error shape.
      const kind = typeof input === 'object' && input !== null ? (input as { t?: unknown }).t : null;
      if (kind === 'session_resume') {
        // A wire-malformed resume credential is rejected credential use at the
        // ownership seam (ticket 04): outcome only, the input never included.
        this.onSignal({ event: 'rejected_credential', outcome: 'rejected', reason: 'invalid_shape' });
        this.send(socket, { t: 'identity_error', reason: 'invalid_message', message: 'invalid client message' });
      } else if (kind === 'session_establish') {
        this.send(socket, { t: 'identity_error', reason: 'invalid_message', message: 'invalid client message' });
      } else {
        this.send(socket, { t: 'error', message: 'invalid client message' });
      }
      return;
    }
    if (parsed.t === 'session_establish') {
      this.handleSessionEstablish(socket, parsed);
      return;
    }
    if (parsed.t === 'session_resume') {
      this.handleSessionResume(socket, parsed);
      return;
    }
    if (parsed.t === 'join') this.handleJoin(socket, parsed);
    else this.handleIntent(socket, parsed);
  }

  /**
   * Serialized mutation path: handles a parsed join message. All room state
   * changes (creation, seat assignment, battle start, rebind) happen here.
   */
  handleJoin(socket: RoomSocket, join: { t: 'join'; roomId: string; mode: Mode; token?: string; credential?: string }): void {
    // Room entry is gated on session validation before any mutation: without
    // a validated session the socket cannot create, claim, or rebind a seat.
    const session = this.validateJoinCredential(socket, join.credential);
    if (!session) return;
    // A socket already seated in this room re-sending its join changes nothing.
    const existing = this.connections.get(socket);
    if (existing && existing.roomId === join.roomId) return;
    if (join.token) {
      this.rejoin(socket, join.roomId, join.token, session);
      return;
    }
    let room = this.rooms.get(join.roomId);
    if (room?.session) {
      // A started room only re-admits its own seats, via their reconnect token.
      this.send(socket, { t: 'error', message: `Room ${join.roomId} already started; rejoin with your token` });
      return;
    }
    if (!room) {
      room = this.createRoom(join.roomId, join.mode);
    }
    const seatIndex = room.sockets.findIndex(s => s === undefined);
    if (seatIndex === -1) {
      this.send(socket, { t: 'error', message: `Room ${join.roomId} is full` });
      return;
    }
    const seat = room.humanSeats[seatIndex]!;
    const token = this.token();
    room.sockets[seatIndex] = socket;
    room.tokens[seatIndex] = token;
    // Seat ownership binds to the validated session's playerId, not to the
    // socket or any client-claimed identity.
    room.owners[seatIndex] = session.playerId;
    room.credentials[seatIndex] = session.credential;
    this.track(socket, room.id, seat);
    this.send(socket, { t: 'joined', roomId: room.id, you: seat, token });
    if (room.session) {
      this.deliverSeat(socket, room, seat, []);
    } else {
      this.startIfFull(room);
    }
  }

  /**
   * Socket closed: hand off to the session registry, then clear the seat's
   * socket only. Ownership (owner, token, credential) survives so the same
   * player can reconnect within the session's reconnect grace period.
   */
  disconnect(socket: RoomSocket): void {
    this.sessions.disconnect(socket);
    const connection = this.connections.get(socket);
    if (!connection) return;
    this.connections.delete(socket);
    const room = this.rooms.get(connection.roomId);
    if (!room) return;
    const seatIndex = room.humanSeats.indexOf(connection.seat);
    if (room.sockets[seatIndex] === socket) {
      this.releaseSeat(room, seatIndex);
    }
  }

  // --- internals ---

  /**
   * Room-entry session gate: resolves the active session behind the join's
   * credential, or sends an explicit identity error and returns null so the
   * caller mutates nothing. Failures never reveal which seats or rooms exist.
   *
   * This is the single ownership boundary (ticket 04): Room entry and the
   * future lobby, queue, match-assignment, and battle handoffs must all pass
   * through session validation here — no competing player identity is
   * introduced anywhere else.
   */
  private validateJoinCredential(socket: RoomSocket, credential: string | undefined): PlayerSession | null {
    if (credential === undefined) {
      this.send(socket, { t: 'identity_error', reason: 'no_session', message: 'establish a session before joining' });
      return null;
    }
    if (!isValidCredentialShape(credential)) {
      // Shape refusal at the ownership seam also signals (ticket 04): the
      // malformed input itself is never included.
      this.onSignal({ event: 'rejected_credential', outcome: 'rejected', reason: 'invalid_shape' });
      this.send(socket, { t: 'identity_error', reason: 'invalid_message', message: 'invalid credential shape' });
      return null;
    }
    const session = this.sessions.resolve(credential);
    if (!session) {
      this.send(socket, { t: 'identity_error', reason: 'invalid_credential', message: 'unknown session credential' });
      return null;
    }
    // Only an active session may claim or rebind a seat: a disconnected
    // session must come back through the sanctioned resume path first, so
    // the registry socket binding and the seat binding cannot disagree.
    if (session.state !== 'active') {
      this.send(socket, { t: 'identity_error', reason: 'no_session', message: 'resume your session before joining' });
      return null;
    }
    return session;
  }

  /** Serialized mutation path: establishes (or idempotently re-returns) the socket's session. */
  private handleSessionEstablish(socket: RoomSocket, message: Extract<ClientMsg, { t: 'session_establish' }>): void {
    const session = this.sessions.establish(socket, message.displayName ?? null);
    this.sendSessionEstablished(socket, session);
  }

  /** Serialized mutation path: resumes a session by credential; failures are explicit identity errors. */
  private handleSessionResume(socket: RoomSocket, message: Extract<ClientMsg, { t: 'session_resume' }>): void {
    // Shape was validated by the protocol parser; re-check defensively so a
    // direct runtime caller cannot bypass the wire grammar.
    if (!isValidCredentialShape(message.credential)) {
      this.onSignal({ event: 'rejected_credential', outcome: 'rejected', reason: 'invalid_shape' });
      this.send(socket, { t: 'identity_error', reason: 'invalid_message', message: 'invalid credential shape' });
      return;
    }
    const result = this.sessions.resume(socket, message.credential);
    if (result.ok) {
      this.send(socket, { t: 'session_resumed', playerId: result.session.playerId });
    } else {
      this.send(socket, { t: 'identity_error', reason: result.reason, message: result.message });
    }
  }

  /** The established reply carries identifiers only — never presentation data. */
  private sendSessionEstablished(socket: RoomSocket, session: PlayerSession): void {
    this.send(socket, { t: 'session_established', playerId: session.playerId, credential: session.credential });
  }

  /**
   * Serialized mutation path: applies one seat's intent through the Session,
   * resolves any AI turns inside the same mutation, and broadcasts per-seat
   * updates. Rejections stay private; nothing leaks the seed or deck order.
   */
  private handleIntent(socket: RoomSocket, message: { t: 'intent'; seq: number; intent: Intent }): void {
    const connection = this.connections.get(socket);
    if (!connection) {
      this.send(socket, { t: 'error', message: 'you are not seated in a room' });
      return;
    }
    const room = this.rooms.get(connection.roomId);
    if (!room?.session) {
      this.send(socket, { t: 'error', message: 'the battle has not started' });
      return;
    }
    if (message.seq <= connection.lastSeq) {
      this.send(socket, { t: 'error', message: 'sequence number must increase' });
      return;
    }
    // The sequence number is consumed by this connection whether or not the
    // intent is accepted, so acknowledgements stay monotonic per connection.
    connection.lastSeq = message.seq;
    this.applyIntent(room, connection.seat, message.intent, { socket, seq: message.seq });
  }

  /**
   * The one authoritative mutation path, shared by client intents and the turn
   * timer: submit through the Session, resolve AI turns synchronously, then
   * broadcast the seat-specific updates.
   */
  private applyIntent(room: Room, seat: number, intent: Intent, reply?: { socket: RoomSocket; seq: number }): void {
    const session = room.session;
    if (!session) return;
    const result = session.submitIntent(seat, intent);
    if (result.rejection !== undefined) {
      // Rejections are private: the submitting socket only, nothing broadcast.
      if (reply) this.send(reply.socket, { t: 'rejected', seq: reply.seq, reason: result.rejection });
      return;
    }
    // AI turns are part of the same authoritative mutation: no timers, no
    // intermediate client-controlled state. Their events broadcast in the
    // same batch as the triggering intent's events.
    const aiResult = session.playAiTurn();
    const events = aiResult.events.length > 0 ? [...result.events, ...aiResult.events] : result.events;
    // Arm before broadcasting so turnMsRemaining reflects the fresh deadline.
    this.armTurnTimer(room);
    this.broadcast(room, events, reply ? { seat, seq: reply.seq } : undefined);
  }

  /** Sends every seated seat its own redacted view of one state change. */
  private broadcast(room: Room, rawEvents: readonly BattleEvent[], ack?: { seat: number; seq: number }): void {
    for (const [seatIndex, socket] of room.sockets.entries()) {
      if (!socket || !room.session) continue;
      const seat = room.humanSeats[seatIndex]!;
      const message = this.buildUpdate(room, seat, rawEvents, ack && ack.seat === seat ? ack.seq : null);
      this.send(socket, message);
    }
  }

  /** Builds one seat's update: redacted events, seat view, valid actions, timer. */
  private buildUpdate(room: Room, seat: number, rawEvents: readonly BattleEvent[], ackSeq: number | null): Extract<ServerMsg, { t: 'update' }> {
    const session = room.session!;
    const view = session.viewForSeat(seat);
    const activeHuman = isHumanTurn(view);
    return {
      t: 'update',
      events: redactEventsForViewer(rawEvents, seat),
      view,
      validActions: activeHuman && view.activeIndex === seat ? session.getValidActions(seat) : [],
      ackSeq,
      turnMsRemaining: activeHuman && room.turnDeadline !== undefined
        ? Math.max(0, room.turnDeadline - this.clock.now())
        : null
    };
  }

  /**
   * Arms the 60-second human-turn timer, keyed to `turnNumber:activeIndex` so
   * card plays do not reset it. A stale timer is a no-op via the key check.
   */
  private armTurnTimer(room: Room): void {
    const session = room.session;
    if (!session) return;
    const state = session.state;
    if (!isHumanTurn(state)) return;
    const key = `${state.turnNumber}:${state.activeIndex}`;
    if (room.timerKey === key) return;
    room.timerKey = key;
    room.turnDeadline = this.clock.now() + TURN_MS;
    this.clock.setTimeout(() => this.onTurnTimer(room.id, key), TURN_MS);
  }

  /** Timer expiry: submit END_TURN for the active seat through the same mutation path. */
  private onTurnTimer(roomId: string, key: string): void {
    const room = this.rooms.get(roomId);
    if (!room || room.timerKey !== key || !room.session) return;
    const state = room.session.state;
    // The key check serializes expiry against reconnects and later turns: a
    // timer left over from an old turn is a no-op here.
    if (!isHumanTurn(state) || `${state.turnNumber}:${state.activeIndex}` !== key) return;
    this.applyIntent(room, state.activeIndex, { kind: 'END_TURN' });
  }

  private createRoom(id: string, mode: Mode): Room {
    const humanSeats: number[] = [];
    const specs = this.catalog.modeSpecs[mode];
    for (let index = 0; index < specs.length; index++) {
      if (specs[index]!.controller === 'human') humanSeats.push(index);
    }
    const room: Room = {
      id,
      mode,
      humanSeats,
      tokens: new Array(humanSeats.length),
      owners: new Array<string | undefined>(humanSeats.length),
      credentials: new Array<string | undefined>(humanSeats.length),
      sockets: new Array<RoomSocket | undefined>(humanSeats.length)
    };
    this.rooms.set(id, room);
    return room;
  }

  private rejoin(socket: RoomSocket, roomId: string, token: string, session: PlayerSession): void {
    const room = this.rooms.get(roomId);
    const seatIndex = room ? room.tokens.indexOf(token) : -1;
    // The room reconnect token and the session credential must agree about
    // seat ownership: the seat's bound playerId must match this session.
    // A mismatch is the same generic refusal as an unknown token, so a
    // rejected attempt learns nothing about who owns the seat.
    if (!room || seatIndex === -1 || room.owners[seatIndex] !== session.playerId) {
      // Ownership conflict (ticket 04): a valid session tried a reconnect
      // token that does not bind to its playerId. Safe signal: outcomes only,
      // no token, credential, or the owning player's identity.
      this.onSignal({ event: 'ownership_conflict', outcome: 'rejected', roomId });
      this.send(socket, { t: 'error', message: `Room ${roomId} is not rejoinable with this token` });
      return;
    }
    const seat = room.humanSeats[seatIndex]!;
    room.credentials[seatIndex] = session.credential;
    const previous = room.sockets[seatIndex];
    if (previous && previous !== socket) {
      previous.close(REPLACEMENT_CLOSE_CODE, 'seat replaced');
      this.connections.delete(previous);
    }
    room.sockets[seatIndex] = socket;
    this.track(socket, roomId, seat);
    this.send(socket, { t: 'joined', roomId, you: seat, token });
    if (room.session) {
      this.deliverSeat(socket, room, seat, []);
    } else {
      // Restore mid-waiting: nothing new has happened while away, re-send waiting.
      this.sendWaiting(socket, seatIndex + 1, room.humanSeats.length);
    }
  }

  /** Creates the battle once every required human seat is filled and starts it. */
  private startIfFull(room: Room): void {
    const filled = room.sockets.filter(Boolean).length;
    if (filled < room.humanSeats.length) {
      for (const socket of room.sockets) {
        if (socket) this.sendWaiting(socket, filled, room.humanSeats.length);
      }
      return;
    }
    // Every combatant uses its mode-spec deck until the lobby lets seats choose.
    const deckIds = this.catalog.modeSpecs[room.mode].map(spec => spec.deck);
    room.session = this.sessionFor(room.mode, this.seed(), this.catalog, deckIds);
    for (const [index, socket] of room.sockets.entries()) {
      if (socket) {
        this.deliverSeat(socket, room, room.humanSeats[index]!, room.session.openingEvents);
      }
    }
    this.armTurnTimer(room);
  }

  /** Builds and sends one seat's update message (initial or reconnect snapshot). */
  private deliverSeat(socket: RoomSocket, room: Room, seat: number, events: readonly BattleEvent[]): void {
    if (!room.session) return;
    this.send(socket, this.buildUpdate(room, seat, events, null));
  }

  private sendWaiting(socket: RoomSocket, seatsFilled: number, seatsNeeded: number): void {
    this.send(socket, { t: 'waiting', seatsFilled, seatsNeeded });
  }

  private send(socket: RoomSocket, message: ServerMsg): void {
    socket.send(JSON.stringify(message));
  }

  private track(socket: RoomSocket, roomId: string, seat: number): void {
    const previous = this.connections.get(socket);
    if (previous) {
      this.connections.delete(socket);
      // The socket left its previous room: release that seat and arm idle
      // disposal so the abandoned room cannot leak.
      const oldRoom = this.rooms.get(previous.roomId);
      const oldSeatIndex = oldRoom ? oldRoom.humanSeats.indexOf(previous.seat) : -1;
      if (oldRoom && oldSeatIndex !== -1 && oldRoom.sockets[oldSeatIndex] === socket) {
        this.releaseSeat(oldRoom, oldSeatIndex);
      }
    }
    this.connections.set(socket, { roomId, seat, lastSeq: 0 });
  }

  /** Clears one seat's socket and arms idle disposal when the room empties. */
  private releaseSeat(room: Room, seatIndex: number): void {
    room.sockets[seatIndex] = undefined;
    if (room.sockets.every(s => s === undefined)) {
      this.clock.setTimeout(() => this.disposeIfIdle(room.id), DISPOSAL_MS);
    }
  }

  /**
   * Cleanup handoff for an ended (expired or terminated) session: every seat
   * it owns is fully released — socket, owner, token, and credential — so a
   * stale rejoin can never reclaim them. An emptied room arms idle disposal.
   */
  private releaseSessionSeats(playerId: string): void {
    for (const room of this.rooms.values()) {
      let released = 0;
      for (const [seatIndex, owner] of room.owners.entries()) {
        if (owner !== playerId) continue;
        const socket = room.sockets[seatIndex];
        if (socket) {
          this.send(socket, { t: 'error', message: 'your session has ended' });
          socket.close(SESSION_ENDED_CLOSE_CODE, 'session ended');
          this.connections.delete(socket);
        }
        room.sockets[seatIndex] = undefined;
        room.owners[seatIndex] = undefined;
        room.tokens[seatIndex] = undefined;
        room.credentials[seatIndex] = undefined;
        released += 1;
      }
      if (released > 0) {
        // Cleanup outcome (ticket 04): names the handoff points explicitly —
        // Room seats release now; queue detachment happens when a queue
        // exists. Not an implicit map deletion.
        this.onSignal({
          event: 'room_seats_released',
          outcome: 'ok',
          roomId: room.id,
          seats: released,
          handoffs: CLEANUP_HANDOFFS
        });
      }
      if (released > 0 && room.sockets.every(s => s === undefined)) {
        this.clock.setTimeout(() => this.disposeIfIdle(room.id), DISPOSAL_MS);
      }
    }
  }

  private disposeIfIdle(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room || room.sockets.some(Boolean)) return;
    // Process-local restart behavior (ticket 03): a disposed room is session
    // loss, not durable recovery. Every session still owning a seat here is
    // terminated explicitly, tombstoning it so resume reports the reason.
    for (const credential of room.credentials) {
      if (credential !== undefined) this.sessions.terminate(credential);
    }
    this.rooms.delete(roomId);
    // Observable restart semantics (ticket 04): a disposed room is
    // process-local loss. No durability or cross-process recovery is implied.
    this.onSignal({ event: 'room_disposed', outcome: 'ok', roomId, handoffs: ['room_seat_release'] });
  }
}
