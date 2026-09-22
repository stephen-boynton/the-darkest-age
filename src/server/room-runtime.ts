import { randomInt } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { parseClientMsg, type ClientMsg } from '../net/protocol.js';
import { createBattleSession } from '../session/index.js';
import { BattleSession } from '../session/battle-session.js';
import type { BattleFactory } from '../rules/battle.js';
import type { BattleEvent, CardDefinition, Mode } from '../rules/types.js';
import type { ServerMsg } from '../net/protocol.js';

/** Socket-like surface the room runtime needs; the ws adapter maps onto this. */
export interface RoomSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

/** Injectable clock/timeout provider so tests advance time deterministically. */
export interface Clock {
  setTimeout(fn: () => void, ms: number): unknown;
}

export interface RoomRuntimeOptions {
  /** Content catalog: mode combatant specs, decks, and card definitions. */
  catalog: BattleFactory & { cards: readonly CardDefinition[] };
  clock?: Clock;
  /** Server-generated battle seed; injectable for deterministic tests. */
  seed?: () => number;
  /** Reconnect token generator; injectable for deterministic tests. */
  token?: () => string;
}

const REPLACEMENT_CLOSE_CODE = 4000;
const DISPOSAL_MS = 5 * 60 * 1000;

interface Connection {
  roomId: string;
  seat: number;
}

interface Room {
  id: string;
  mode: Mode;
  /** Human combatant indices in specification order; seat i is humanSeats[i]. */
  humanSeats: number[];
  tokens: (string | undefined)[];
  sockets: (RoomSocket | undefined)[];
  session?: BattleSession;
}

/** One room-runtime module owning all room lifecycle and seat ownership. */
export class RoomRuntime {
  private readonly rooms = new Map<string, Room>();
  private readonly connections = new Map<RoomSocket, Connection>();
  private readonly clock: Clock;
  private readonly seed: () => number;
  private readonly token: () => string;
  private readonly catalog: RoomRuntimeOptions['catalog'];
  private readonly cards: ReadonlyMap<string, CardDefinition>;

  constructor(options: RoomRuntimeOptions) {
    this.catalog = options.catalog;
    this.clock = options.clock ?? { setTimeout: (fn, ms) => setTimeout(fn, ms) };
    this.seed = options.seed ?? (() => randomInt(0, 2 ** 31));
    this.token = options.token ?? (() => randomUUID());
    this.cards = new Map(options.catalog.cards.map(card => [card.id, card]));
  }

  /**
   * Serialized mutation path: parses and validates an inbound message, then
   * routes it. Malformed input gets an `error` and mutates nothing.
   */
  handleMessage(socket: RoomSocket, input: unknown): void {
    let parsed: ClientMsg;
    try {
      parsed = parseClientMsg(input);
    } catch {
      this.send(socket, { t: 'error', message: 'invalid client message' });
      return;
    }
    if (parsed.t === 'join') this.handleJoin(socket, parsed);
    else this.send(socket, { t: 'error', message: 'intent routing is not wired yet' });
  }

  /**
   * Serialized mutation path: handles a parsed join message. All room state
   * changes (creation, seat assignment, battle start, rebind) happen here.
   */
  handleJoin(socket: RoomSocket, join: { t: 'join'; roomId: string; mode: Mode; token?: string }): void {
    // A socket already seated in this room re-sending its join changes nothing.
    const existing = this.connections.get(socket);
    if (existing && existing.roomId === join.roomId) return;
    if (join.token) {
      this.rejoin(socket, join.roomId, join.token);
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
    this.track(socket, room.id, seat);
    this.send(socket, { t: 'joined', roomId: room.id, you: seat, token });
    if (room.session) {
      this.deliverSeat(socket, room, seat, []);
    } else {
      this.startIfFull(room);
    }
  }

  /** Socket closed: clear its seat and arm idle disposal if the room is empty. */
  disconnect(socket: RoomSocket): void {
    const connection = this.connections.get(socket);
    if (!connection) return;
    this.connections.delete(socket);
    const room = this.rooms.get(connection.roomId);
    if (!room) return;
    const seatIndex = room.humanSeats.indexOf(connection.seat);
    if (room.sockets[seatIndex] === socket) {
      room.sockets[seatIndex] = undefined;
    }
    if (room.sockets.every(s => s === undefined)) {
      this.clock.setTimeout(() => this.disposeIfIdle(room.id), DISPOSAL_MS);
    }
  }

  // --- internals ---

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
      sockets: new Array<RoomSocket | undefined>(humanSeats.length)
    };
    this.rooms.set(id, room);
    return room;
  }

  private rejoin(socket: RoomSocket, roomId: string, token: string): void {
    const room = this.rooms.get(roomId);
    const seatIndex = room ? room.tokens.indexOf(token) : -1;
    if (!room || seatIndex === -1) {
      this.send(socket, { t: 'error', message: `Room ${roomId} is not rejoinable with this token` });
      return;
    }
    const seat = room.humanSeats[seatIndex]!;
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
    room.session = createBattleSession(room.mode, this.seed(), this.catalog, this.cards);
    for (const [index, socket] of room.sockets.entries()) {
      if (socket) {
        this.deliverSeat(socket, room, room.humanSeats[index]!, room.session.openingEvents);
      }
    }
  }

  /** Builds and sends one seat's update message (initial or reconnect snapshot). */
  private deliverSeat(socket: RoomSocket, room: Room, seat: number, events: readonly BattleEvent[]): void {
    const session = room.session;
    if (!session) return;
    const view = session.viewForSeat(seat);
    const validActions = view.activeIndex === seat && view.phase === 'MAIN'
      ? session.getValidActions(seat)
      : [];
    this.send(socket, {
      t: 'update',
      events: [...events],
      view,
      validActions,
      ackSeq: null,
      turnMsRemaining: null
    });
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
        oldRoom.sockets[oldSeatIndex] = undefined;
        if (oldRoom.sockets.every(s => s === undefined)) {
          this.clock.setTimeout(() => this.disposeIfIdle(oldRoom.id), DISPOSAL_MS);
        }
      }
    }
    this.connections.set(socket, { roomId, seat });
  }

  private disposeIfIdle(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room || room.sockets.some(Boolean)) return;
    this.rooms.delete(roomId);
  }
}
