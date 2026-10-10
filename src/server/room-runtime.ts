import { randomInt, randomUUID } from 'node:crypto';
import { parseClientMsg, type ClientMsg, type LastResult, type LobbyMsg, type RoomListEntry, type RoomStateMsg, type RoomStatus, type ServerMsg } from '../net/protocol.js';
import { createBattleSessionFromSpecs } from '../session/index.js';
import { ADDED_ENEMY_TEAM, MODE_OPENINGS, type ModeSeat } from '../content/modes.js';
import { combatantSpecFor } from '../content/classes.js';
import { BattleSession, redactEventsForViewer } from '../session/battle-session.js';
import { PlayerSessionRegistry, isValidCredentialShape } from './player-sessions.js';
import type { PlayerSession, OwnershipSignal, SeatReleaseReason } from './player-sessions.js';
import type { BattleCatalog } from '../session/index.js';
import { DEFAULT_SETTINGS, rulesConfigFor, type Settings } from '../content/settings.js';
import type { BattleEvent, CardDefinition, CombatantSpec, Intent, Mode, RulesConfig } from '../rules/types.js';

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
  /** Content catalog: mode seats, classes, decks, card definitions, and the added-enemy class. */
  catalog: BattleCatalog & { addedEnemyClass: string; addedEnemyAiProfile?: string };
  clock?: Clock;
  /** Player-experience settings: the turn length and the rules config (initiative die, AI profiles, Vulnerable percentage). Defaults when unset. */
  settings?: Settings;
  /** Server-generated battle seed; injectable for deterministic tests. */
  seed?: () => number;
  /** Opaque playerId and credential generator; injectable for deterministic tests. */
  token?: () => string;
  /** Opaque room id generator (must match the wire room grammar); injectable for deterministic tests. */
  roomId?: () => string;
  /**
   * Test-only session factory; production sessions come from the content catalog. `specs` holds one combatant per seat,
   * each with its chosen deck, and `config` is the rules config the battle plays under: the settings' rules plus the
   * room mode's round-1 opening.
   */
  sessionFor?: (specs: readonly CombatantSpec[], seed: number, catalog: BattleCatalog, config: RulesConfig) => BattleSession;
  /** Session lifetime in milliseconds; sessions never expire when null. */
  sessionLifetimeMs?: number | null;
  /** Reconnect grace period for a disconnected session; registry default when unset. */
  reconnectWindowMs?: number;
  /** Test-only player-session registry; production uses the default. */
  sessions?: PlayerSessionRegistry;
  /** Safe structured ownership-signal sink; outcome metadata only. */
  onSignal?: (signal: OwnershipSignal) => void;
}

const REPLACEMENT_CLOSE_CODE = 4000;
/** Socket close code when the owning session expired or was terminated. */
const SESSION_ENDED_CLOSE_CODE = 4001;
const MAX_INBOUND_BYTES = 4096;
/** Shown for an occupant whose session carried no display name. */
const FALLBACK_DISPLAY_NAME = 'Player';
/** The battle stage draws at most four enemy panels, so the enemy team stops there. */
const MAX_ENEMY_TEAM_SIZE = 4;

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

/** One combatant index of a room. Human seats may be owned; AI seats never are. */
interface Seat {
  /** Who sits here; its `classId` is the class the seat resets to on release. */
  spec: ModeSeat;
  /** An enemy the Host added in the lobby, which the Host may remove again. */
  added: boolean;
  /** The class this seat plays as. */
  classId: string;
  /** The deck this seat brings: the class's default deck unless overridden. */
  deckId: string;
  ready: boolean;
  /** The Player session holding this seat, connected or not. */
  owner?: { playerId: string; displayName: string };
  /** The owner's live socket; absent while the owner is disconnected. */
  socket?: RoomSocket;
}

interface Room {
  id: string;
  mode: Mode;
  status: RoomStatus;
  /** The Host's combatant index: always an owned human seat. */
  hostSeat: number;
  seats: Seat[];
  lastResult: LastResult | null;
  /** Battles started in this room, so a rematch never matches an old battle's timer. */
  battles: number;
  /** Enemies ever added in this room, so each added enemy gets a fresh id and name. */
  enemiesAdded: number;
  session?: BattleSession;
  /** Timer guard: the `battle:turnNumber:activeIndex` the armed timer belongs to. */
  timerKey?: string;
  /** Wall-clock deadline of the armed turn timer, for turnMsRemaining. */
  turnDeadline?: number;
}

/** A room refusal: the sender gets `{t: 'error', message}` and nothing changes. */
class Refusal extends Error {}

/**
 * One room-runtime module owning the Room lobby lifecycle, seat ownership,
 * and battle routing. Every mutation runs synchronously inside
 * `handleMessage`, `disconnect`, a session-end handoff, or a timer, so state
 * changes are serialized.
 */
export class RoomRuntime {
  private readonly rooms = new Map<string, Room>();
  /** Seated sockets: which room and combatant index each one plays. */
  private readonly connections = new Map<RoomSocket, Connection>();
  /** Sockets that established or resumed a session; the unseated ones are browsing. */
  private readonly sessionSockets = new Set<RoomSocket>();
  private readonly clock: Clock;
  private readonly seed: () => number;
  private readonly newRoomId: () => string;
  private readonly catalog: RoomRuntimeOptions['catalog'];
  private readonly sessionFor: NonNullable<RoomRuntimeOptions['sessionFor']>;
  private readonly sessions: PlayerSessionRegistry;
  private readonly onSignal: (signal: OwnershipSignal) => void;
  private readonly cards: ReadonlyMap<string, CardDefinition>;
  private readonly turnMs: number;
  private readonly rulesConfig: RulesConfig;

  constructor(options: RoomRuntimeOptions) {
    this.catalog = options.catalog;
    const settings = options.settings ?? DEFAULT_SETTINGS;
    this.turnMs = settings.turnMs;
    this.rulesConfig = rulesConfigFor(settings);
    this.clock = options.clock ?? { setTimeout: (fn, ms) => setTimeout(fn, ms), now: () => performance.now() };
    this.seed = options.seed ?? (() => randomInt(0, 2 ** 31));
    const token = options.token ?? (() => randomUUID());
    this.newRoomId = options.roomId ?? (() => randomUUID().replaceAll('-', ''));
    this.sessionFor = options.sessionFor ?? ((specs, seedValue, cat, config) => createBattleSessionFromSpecs(specs, seedValue, cat, this.cards, config));
    this.onSignal = options.onSignal ?? (() => undefined);
    this.sessions = options.sessions ?? new PlayerSessionRegistry({
      clock: this.clock,
      newPlayerId: token,
      newCredential: token,
      sessionLifetimeMs: options.sessionLifetimeMs ?? null,
      // The explicit cleanup handoff: a session ending by expiry or
      // termination releases the seat it owned, right here.
      onLifecycleEnd: (session, reason) => this.releaseSessionSeat(session.playerId, reason),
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
      // malformed input keeps the generic room/battle error shape.
      const kind = typeof input === 'object' && input !== null ? (input as { t?: unknown }).t : null;
      if (kind === 'session_resume') {
        // A wire-malformed resume credential is rejected credential use at the
        // ownership seam: outcome only, the input never included.
        this.onSignal({ event: 'rejected_credential', outcome: 'rejected', reason: 'invalid_shape' });
        this.send(socket, { t: 'identity_error', reason: 'invalid_message', message: 'invalid client message' });
      } else if (kind === 'session_establish') {
        this.send(socket, { t: 'identity_error', reason: 'invalid_message', message: 'invalid client message' });
      } else {
        this.send(socket, { t: 'error', message: 'invalid client message' });
      }
      return;
    }
    switch (parsed.t) {
      case 'session_establish': this.handleSessionEstablish(socket, parsed); return;
      case 'session_resume': this.handleSessionResume(socket, parsed); return;
      case 'intent': this.handleIntent(socket, parsed); return;
      default: this.handleLobby(socket, parsed);
    }
  }

  /**
   * Socket closed: hand off to the session registry, then detach the socket
   * from its seat. Ownership survives, so the seat stays held for the
   * session's reconnect grace period; expiry releases it through
   * `onLifecycleEnd`.
   */
  disconnect(socket: RoomSocket): void {
    this.sessions.disconnect(socket);
    this.sessionSockets.delete(socket);
    const connection = this.connections.get(socket);
    if (!connection) return;
    this.connections.delete(socket);
    const room = this.rooms.get(connection.roomId);
    const seat = room?.seats[connection.seat];
    if (!room || seat?.socket !== socket) return;
    delete seat.socket;
    this.sendRoomState(room);
  }

  // --- identity ---

  /** Serialized mutation path: establishes (or idempotently re-returns) the socket's session. */
  private handleSessionEstablish(socket: RoomSocket, message: Extract<ClientMsg, { t: 'session_establish' }>): void {
    const session = this.sessions.establish(socket, message.displayName ?? null);
    // The established reply carries identifiers only — never presentation data.
    this.send(socket, { t: 'session_established', playerId: session.playerId, credential: session.credential });
    this.afterIdentity(socket, session);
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
    if (!result.ok) {
      this.send(socket, { t: 'identity_error', reason: result.reason, message: result.message });
      return;
    }
    this.send(socket, { t: 'session_resumed', playerId: result.session.playerId });
    this.afterIdentity(socket, result.session);
  }

  /**
   * A socket now carries a session: re-seat it where that player owns a seat
   * (a resume after a drop or reload), or it is browsing and gets the list.
   */
  private afterIdentity(socket: RoomSocket, session: PlayerSession): void {
    this.sessionSockets.add(socket);
    const owned = this.findSeat(session.playerId);
    if (!owned) {
      if (!this.connections.has(socket)) this.sendRoomList(socket);
      return;
    }
    const { room, index } = owned;
    const seat = room.seats[index]!;
    const previous = seat.socket;
    if (previous !== socket) {
      if (previous) {
        previous.close(REPLACEMENT_CLOSE_CODE, 'seat replaced');
        this.connections.delete(previous);
      }
      seat.socket = socket;
      this.connections.set(socket, { roomId: room.id, seat: index, lastSeq: 0 });
    }
    this.sendRoomState(room);
    if (room.session) this.send(socket, this.buildUpdate(room, index, [], null));
  }

  // --- lobby ---

  /**
   * Serialized mutation path for every lobby message. The session gate runs
   * first; each handler throws a Refusal before mutating anything, so a
   * refused message changes no state.
   */
  private handleLobby(socket: RoomSocket, message: LobbyMsg): void {
    // The single ownership boundary: the socket's bound, active Player
    // session. Lobby messages never carry an identity of their own.
    const session = this.sessions.sessionFor(socket);
    if (!session) {
      this.send(socket, { t: 'identity_error', reason: 'no_session', message: 'establish or resume a session first' });
      return;
    }
    try {
      switch (message.t) {
        case 'create_room': this.createRoom(socket, session, message.mode); break;
        case 'join_room': this.joinRoom(socket, session, message.roomId); break;
        case 'leave': this.leave(session); break;
        case 'select_deck': this.selectDeck(session, message.deckId); break;
        case 'set_ai_deck': this.setAiDeck(session, message.seat, message.deckId); break;
        case 'select_class': this.selectClass(session, message.classId); break;
        case 'set_ai_class': this.setAiClass(session, message.seat, message.classId); break;
        case 'add_enemy': this.addEnemy(session); break;
        case 'remove_enemy': this.removeEnemy(session, message.seat); break;
        case 'set_ready': this.setReady(session, message.ready); break;
        case 'start': this.start(session); break;
      }
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      this.send(socket, { t: 'error', message: error.message });
    }
  }

  private createRoom(socket: RoomSocket, session: PlayerSession, mode: Mode): void {
    this.requireNotInBattle(session);
    this.leaveCurrentRoom(session);
    const specs = this.catalog.modeSpecs[mode];
    const room: Room = {
      id: this.newRoomId(),
      mode,
      status: 'lobby',
      hostSeat: specs.findIndex(spec => spec.controller === 'human'),
      seats: specs.map(spec => ({ spec, added: false, ...this.classLoadout(spec.classId), ready: false })),
      lastResult: null,
      battles: 0,
      enemiesAdded: 0
    };
    this.rooms.set(room.id, room);
    this.onSignal({ event: 'room_created', outcome: 'ok', roomId: room.id, mode });
    this.claimSeat(room, room.hostSeat, socket, session);
  }

  private joinRoom(socket: RoomSocket, session: PlayerSession, roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) throw new Refusal('that room no longer exists');
    const current = this.findSeat(session.playerId);
    if (current?.room === room) {
      this.sendRoomState(room);
      return;
    }
    this.requireNotInBattle(session);
    if (room.status === 'in_battle') throw new Refusal('that room is in battle');
    // The lowest empty human seat; a seat held for a disconnected owner is occupied.
    const index = room.seats.findIndex(seat => seat.spec.controller === 'human' && !seat.owner);
    if (index === -1) throw new Refusal('that room is full');
    this.leaveCurrentRoom(session);
    this.claimSeat(room, index, socket, session);
  }

  /** The released socket is browsing again, so the release's list broadcast reaches it. */
  private leave(session: PlayerSession): void {
    const current = this.findSeat(session.playerId);
    if (!current) throw new Refusal('you are not seated in a room');
    this.releaseSeat(current.room, current.index, 'leave');
  }

  private selectDeck(session: PlayerSession, deckId: string): void {
    const { room, index } = this.lobbySeat(session);
    this.requireDeck(deckId);
    const seat = room.seats[index]!;
    seat.deckId = deckId;
    // A changed deck must be confirmed again before the battle can start.
    seat.ready = false;
    this.sendRoomState(room);
  }

  private setAiDeck(session: PlayerSession, seatIndex: number, deckId: string): void {
    const { room } = this.hostSeat(session);
    const seat = room.seats[seatIndex];
    if (!seat || seat.spec.controller !== 'ai') throw new Refusal('only an AI seat can be given a deck this way');
    this.requireDeck(deckId);
    // Overrides persist for the room's life and clear nobody's ready.
    seat.deckId = deckId;
    this.sendRoomState(room);
  }

  /** Re-picking the current class changes nothing, so a deck override and ready survive a stray click. */
  private selectClass(session: PlayerSession, classId: string): void {
    const { room, index } = this.lobbySeat(session);
    this.requireClass(classId);
    const seat = room.seats[index]!;
    if (seat.classId === classId) return;
    Object.assign(seat, this.classLoadout(classId));
    // A changed class must be confirmed again before the battle can start.
    seat.ready = false;
    this.sendRoomState(room);
  }

  private setAiClass(session: PlayerSession, seatIndex: number, classId: string): void {
    const { room } = this.hostSeat(session);
    const seat = room.seats[seatIndex];
    if (!seat || seat.spec.controller !== 'ai') throw new Refusal('only an AI seat can be given a class this way');
    this.requireClass(classId);
    if (seat.classId === classId) return;
    // Like a deck override: persists for the room's life and clears nobody's ready.
    Object.assign(seat, this.classLoadout(classId));
    this.sendRoomState(room);
  }

  /**
   * The Host adds an AI enemy seat, for playtesting fights against more foes.
   * It plays the added-enemy class with that class's default deck.
   */
  private addEnemy(session: PlayerSession): void {
    const { room } = this.hostSeat(session);
    if (room.seats.filter(seat => seat.spec.team === ADDED_ENEMY_TEAM).length >= MAX_ENEMY_TEAM_SIZE) {
      throw new Refusal(`the enemy team is full (${MAX_ENEMY_TEAM_SIZE} at most)`);
    }
    room.enemiesAdded += 1;
    const spec: ModeSeat = {
      id: `added-enemy-${room.enemiesAdded}`,
      name: `Enemy ${room.enemiesAdded + 1}`,
      team: ADDED_ENEMY_TEAM,
      controller: 'ai',
      classId: this.catalog.addedEnemyClass,
      ...(this.catalog.addedEnemyAiProfile === undefined ? {} : { aiProfile: this.catalog.addedEnemyAiProfile })
    };
    // AI seats sit after every human seat, so human seat indices never move.
    room.seats.push({ spec, added: true, ...this.classLoadout(spec.classId), ready: false });
    this.sendRoomState(room);
  }

  /** The Host removes an enemy it added; the mode's own seats stay. */
  private removeEnemy(session: PlayerSession, seatIndex: number): void {
    const { room } = this.hostSeat(session);
    if (!room.seats[seatIndex]?.added) throw new Refusal('only an added enemy can be removed');
    room.seats.splice(seatIndex, 1);
    this.sendRoomState(room);
  }

  private setReady(session: PlayerSession, ready: boolean): void {
    const { room, index } = this.lobbySeat(session);
    room.seats[index]!.ready = ready;
    this.sendRoomState(room);
  }

  private start(session: PlayerSession): void {
    const { room } = this.hostSeat(session);
    const humans = room.seats.filter(seat => seat.spec.controller === 'human');
    if (!humans.every(seat => seat.owner && seat.ready)) throw new Refusal('every human seat must be filled and ready');
    const specs = room.seats.map(seat => combatantSpecFor(seat.spec, seat.classId, this.catalog.classes.get(seat.classId)!, seat.deckId));
    room.session = this.sessionFor(specs, this.seed(), this.catalog, { ...this.rulesConfig, opening: MODE_OPENINGS[room.mode] });
    room.status = 'in_battle';
    room.lastResult = null;
    room.battles += 1;
    this.onSignal({ event: 'battle_started', outcome: 'ok', roomId: room.id });
    this.sendRoomState(room);
    // An AI seat that opens round 1 (pvp has none; a pve or coop room opens on the players) goes first: its turns resolve before anyone's first update, as after an intent.
    const opening = [...room.session.openingEvents, ...room.session.playAiTurn().events];
    // Arm before sending so turnMsRemaining reflects the fresh deadline.
    this.armTurnTimer(room);
    for (const [index, seat] of room.seats.entries()) {
      if (seat.socket) this.send(seat.socket, this.buildUpdate(room, index, opening, null));
    }
    // The AI turns that open the battle can decide it before any human acts.
    const winnerTeam = room.session.state.winnerTeam;
    if (winnerTeam !== null) this.endBattle(room, { kind: 'won', winnerTeam });
    else this.broadcastRoomList();
  }

  /** Only `leave` may take a player out of a battle: switching rooms is refused. */
  private requireNotInBattle(session: PlayerSession): void {
    if (this.findSeat(session.playerId)?.room.status === 'in_battle') throw new Refusal('the room is in battle');
  }

  /** The sender's seat in a room that is still in its lobby, or a Refusal. */
  private lobbySeat(session: PlayerSession): { room: Room; index: number } {
    const current = this.findSeat(session.playerId);
    if (!current) throw new Refusal('you are not seated in a room');
    if (current.room.status !== 'lobby') throw new Refusal('the room is in battle');
    return current;
  }

  /** The sender's lobby seat, which must be the Host's, or a Refusal. */
  private hostSeat(session: PlayerSession): { room: Room; index: number } {
    const current = this.lobbySeat(session);
    if (current.room.hostSeat !== current.index) throw new Refusal('only the host can do that');
    return current;
  }

  /** A class and its default deck, as a seat takes them. */
  private classLoadout(classId: string): { classId: string; deckId: string } {
    return { classId, deckId: this.catalog.classes.get(classId)!.defaultDeck };
  }

  private requireClass(classId: string): void {
    if (!this.catalog.classes.has(classId)) throw new Refusal(`unknown class: ${classId}`);
  }

  private requireDeck(deckId: string): void {
    if (!this.catalog.decks.has(deckId)) throw new Refusal(`unknown deck: ${deckId}`);
  }

  /** Seats a session's socket in a room and tells everyone who needs to know. */
  private claimSeat(room: Room, index: number, socket: RoomSocket, session: PlayerSession): void {
    const seat = room.seats[index]!;
    seat.owner = { playerId: session.playerId, displayName: session.displayName ?? FALLBACK_DISPLAY_NAME };
    seat.socket = socket;
    this.connections.set(socket, { roomId: room.id, seat: index, lastSeq: 0 });
    this.onSignal({ event: 'seat_claimed', outcome: 'ok', roomId: room.id, playerId: session.playerId, seat: index });
    this.sendRoomState(room);
    this.broadcastRoomList();
  }

  /**
   * Creating or joining another room releases the player's current seat
   * first. The list broadcast waits for the new seat's claim, so the moving
   * socket is never sent a list as if it were browsing.
   */
  private leaveCurrentRoom(session: PlayerSession): void {
    const current = this.findSeat(session.playerId);
    if (current) this.releaseSeat(current.room, current.index, 'leave', false);
  }

  /**
   * The one seat-release path (leave, expiry, termination). The seat resets
   * to its mode-spec class and that class's default deck. Mid-battle, any release abandons the battle.
   * The last owned seat closes the room; otherwise a departing Host passes
   * the role to the lowest-numbered seated human.
   */
  private releaseSeat(room: Room, index: number, reason: SeatReleaseReason, broadcastList = true): void {
    const seat = room.seats[index]!;
    const playerId = seat.owner?.playerId;
    if (seat.socket) this.connections.delete(seat.socket);
    delete seat.owner;
    delete seat.socket;
    seat.ready = false;
    Object.assign(seat, this.classLoadout(seat.spec.classId));
    this.onSignal({ event: 'seat_released', outcome: 'ok', roomId: room.id, ...(playerId ? { playerId } : {}), seat: index, reason });
    if (room.status === 'in_battle') this.endBattle(room, { kind: 'abandoned' }, false);
    const nextHost = room.seats.findIndex(s => s.owner);
    if (nextHost === -1) {
      this.rooms.delete(room.id);
      this.onSignal({ event: 'room_closed', outcome: 'ok', roomId: room.id });
    } else {
      if (room.hostSeat === index) {
        room.hostSeat = nextHost;
        this.onSignal({ event: 'host_passed', outcome: 'ok', roomId: room.id, playerId: room.seats[nextHost]!.owner!.playerId, seat: nextHost });
      }
      this.sendRoomState(room);
    }
    if (broadcastList) this.broadcastRoomList();
  }

  /**
   * Cleanup handoff for an ended (expired or terminated) session: its seat is
   * released, and a socket still bound to it is told and closed.
   */
  private releaseSessionSeat(playerId: string, reason: SeatReleaseReason): void {
    const owned = this.findSeat(playerId);
    if (!owned) return;
    const socket = owned.room.seats[owned.index]!.socket;
    this.releaseSeat(owned.room, owned.index, reason);
    if (socket) {
      this.sessionSockets.delete(socket);
      socket.close(SESSION_ENDED_CLOSE_CODE, 'session ended');
    }
  }

  /**
   * Returns the room to its lobby: seats, classes and decks stay, every ready clears,
   * and `lastResult` records the outcome. `announce` sends the fresh
   * snapshot; a release announces its own once host and close are settled.
   */
  private endBattle(room: Room, result: LastResult, announce = true): void {
    delete room.session;
    delete room.timerKey;
    delete room.turnDeadline;
    room.status = 'lobby';
    room.lastResult = result;
    for (const seat of room.seats) seat.ready = false;
    this.onSignal({ event: 'battle_ended', outcome: 'ok', roomId: room.id, result: result.kind, ...(result.kind === 'won' ? { winnerTeam: result.winnerTeam } : {}) });
    if (announce) {
      this.sendRoomState(room);
      this.broadcastRoomList();
    }
  }

  private findSeat(playerId: string): { room: Room; index: number } | null {
    for (const room of this.rooms.values()) {
      const index = room.seats.findIndex(seat => seat.owner?.playerId === playerId);
      if (index !== -1) return { room, index };
    }
    return null;
  }

  // --- snapshots ---

  /** Sends every connected seat its own full room snapshot. */
  private sendRoomState(room: Room): void {
    const seats = room.seats.map((seat, index) => ({
      index,
      name: seat.spec.name,
      team: seat.spec.team,
      controller: seat.spec.controller,
      occupant: seat.owner ? { displayName: seat.owner.displayName, connected: seat.socket !== undefined } : null,
      classId: seat.classId,
      deckId: seat.deckId,
      ready: seat.ready,
      added: seat.added
    }));
    for (const [index, seat] of room.seats.entries()) {
      if (!seat.socket) continue;
      const message: RoomStateMsg = { t: 'room_state', roomId: room.id, mode: room.mode, status: room.status, hostSeat: room.hostSeat, you: index, seats, lastResult: room.lastResult };
      this.send(seat.socket, message);
    }
  }

  private roomList(): RoomListEntry[] {
    return [...this.rooms.values()].map(room => {
      const humans = room.seats.filter(seat => seat.spec.controller === 'human');
      return {
        roomId: room.id,
        mode: room.mode,
        status: room.status,
        hostName: room.seats[room.hostSeat]?.owner?.displayName ?? FALLBACK_DISPLAY_NAME,
        seatsFilled: humans.filter(seat => seat.owner).length,
        seatsTotal: humans.length
      };
    });
  }

  private sendRoomList(socket: RoomSocket): void {
    this.send(socket, { t: 'room_list', rooms: this.roomList() });
  }

  /** Every browsing socket (session-bound, unseated) gets the fresh list. */
  private broadcastRoomList(): void {
    const browsing = [...this.sessionSockets].filter(socket => !this.connections.has(socket) && this.sessions.sessionFor(socket));
    if (browsing.length === 0) return;
    const message: ServerMsg = { t: 'room_list', rooms: this.roomList() };
    for (const socket of browsing) this.send(socket, message);
  }

  // --- battle ---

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
   * broadcast the seat-specific updates. A battle that ended returns the room
   * to its lobby right after its final update.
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
    const winnerTeam = session.state.winnerTeam;
    if (winnerTeam !== null) this.endBattle(room, { kind: 'won', winnerTeam });
  }

  /** Sends every connected seat its own redacted view of one state change. */
  private broadcast(room: Room, rawEvents: readonly BattleEvent[], ack?: { seat: number; seq: number }): void {
    for (const [index, seat] of room.seats.entries()) {
      if (!seat.socket || !room.session) continue;
      this.send(seat.socket, this.buildUpdate(room, index, rawEvents, ack && ack.seat === index ? ack.seq : null));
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
   * Arms the 60-second human-turn timer, keyed to the battle and
   * `turnNumber:activeIndex` so card plays do not reset it. A stale timer is
   * a no-op via the key check.
   */
  private armTurnTimer(room: Room): void {
    const session = room.session;
    if (!session) return;
    const state = session.state;
    if (!isHumanTurn(state)) return;
    const key = `${room.battles}:${state.turnNumber}:${state.activeIndex}`;
    if (room.timerKey === key) return;
    room.timerKey = key;
    room.turnDeadline = this.clock.now() + this.turnMs;
    this.clock.setTimeout(() => this.onTurnTimer(room, key), this.turnMs);
  }

  /** Timer expiry: submit END_TURN for the active seat through the same mutation path. */
  private onTurnTimer(room: Room, key: string): void {
    // The key check serializes expiry against reconnects, later turns, and
    // ended battles: a timer left over from any of those is a no-op here.
    if (room.timerKey !== key || !room.session) return;
    const state = room.session.state;
    if (!isHumanTurn(state) || `${room.battles}:${state.turnNumber}:${state.activeIndex}` !== key) return;
    this.applyIntent(room, state.activeIndex, { kind: 'END_TURN' });
  }

  private send(socket: RoomSocket, message: ServerMsg): void {
    socket.send(JSON.stringify(message));
  }
}
