// Shared fakes and helpers for driving the room runtime through its public
// seam (handleMessage / disconnect) the way a real client would: establish a
// session, then send lobby messages. Assertions read only what each socket
// receives on the wire and the signals the runtime emits.
import assert from 'node:assert/strict';
import { RoomRuntime, type RoomRuntimeOptions, type RoomSocket } from '../src/server/room-runtime.js';
import { loadContentCatalog } from '../src/content/catalog.js';
import type { OwnershipSignal } from '../src/server/player-sessions.js';
import type { RoomListEntry, RoomStateMsg, ServerMsg } from '../src/net/protocol.js';
import type { Mode } from '../src/rules/types.js';

export const catalog = loadContentCatalog();

/** Deterministic timers: `advance` fires every timer due by the new time. */
export class FakeClock {
  private next = 0;
  private elapsed = 0;
  private readonly timers = new Map<number, { at: number; fn: () => void }>();
  setTimeout(fn: () => void, ms: number): number {
    const id = ++this.next;
    this.timers.set(id, { at: this.elapsed + ms, fn });
    return id;
  }
  now(): number {
    return this.elapsed;
  }
  advance(ms: number): void {
    this.elapsed += ms;
    // Snapshot: timers armed while running do not fire in the same advance.
    for (const [id, timer] of [...this.timers]) {
      if (timer.at <= this.elapsed) {
        this.timers.delete(id);
        timer.fn();
      }
    }
  }
}

export class FakeSocket implements RoomSocket {
  readonly sent: ServerMsg[] = [];
  closeCode: number | null = null;
  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMsg);
  }
  close(code?: number): void {
    this.closeCode = code ?? null;
  }
  of<T extends ServerMsg['t']>(type: T): Extract<ServerMsg, { t: T }>[] {
    return this.sent.filter((m): m is Extract<ServerMsg, { t: T }> => m.t === type);
  }
  last<T extends ServerMsg['t']>(type: T): Extract<ServerMsg, { t: T }> {
    const found = this.of(type);
    assert.ok(found.length > 0, `socket received no ${type} message`);
    return found.at(-1)!;
  }
  /** The latest room snapshot this socket received. */
  get room(): RoomStateMsg {
    return this.last('room_state');
  }
  /** The latest room list this socket received. */
  get rooms(): RoomListEntry[] {
    return this.last('room_list').rooms;
  }
  clear(): void {
    this.sent.length = 0;
  }
}

export interface LobbyHarness {
  runtime: RoomRuntime;
  clock: FakeClock;
  signals: OwnershipSignal[];
}

/** A runtime with a fake clock, counter-based ids and seeds, and a signal collector. */
export function lobbyRuntime(options: Partial<RoomRuntimeOptions> = {}): LobbyHarness {
  const clock = new FakeClock();
  const signals: OwnershipSignal[] = [];
  let counter = 0;
  const runtime = new RoomRuntime({
    catalog,
    clock,
    seed: () => 4242,
    token: () => `token-${++counter}-0000000000000000`,
    roomId: () => `room-${++counter}`,
    onSignal: signal => signals.push(signal),
    ...options
  });
  return { runtime, clock, signals };
}

/** A new socket with an established session; returns the socket and its credential. */
export function player(runtime: RoomRuntime, displayName?: string): { socket: FakeSocket; credential: string; playerId: string } {
  const socket = new FakeSocket();
  runtime.handleMessage(socket, displayName === undefined ? { t: 'session_establish' } : { t: 'session_establish', displayName });
  const reply = socket.last('session_established');
  return { socket, credential: reply.credential, playerId: reply.playerId };
}

/** Creates a room for the mode and returns its id. */
export function createRoom(runtime: RoomRuntime, socket: FakeSocket, mode: Mode): string {
  runtime.handleMessage(socket, { t: 'create_room', mode });
  return socket.room.roomId;
}

export function joinRoom(runtime: RoomRuntime, socket: FakeSocket, roomId: string): void {
  runtime.handleMessage(socket, { t: 'join_room', roomId });
}

/** Readies every given socket, then the first (the host) starts the battle. */
export function readyAndStart(runtime: RoomRuntime, host: FakeSocket, ...others: FakeSocket[]): void {
  for (const socket of [host, ...others]) runtime.handleMessage(socket, { t: 'set_ready', ready: true });
  runtime.handleMessage(host, { t: 'start' });
}

/** The last error message text a socket received. */
export function lastError(socket: FakeSocket): string {
  return socket.last('error').message;
}
