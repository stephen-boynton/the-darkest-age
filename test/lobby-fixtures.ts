// Shared fakes and helpers for driving the room runtime through its public
// seam (handleMessage / disconnect) the way a real client would: establish a
// session, then send lobby messages. Assertions read only what each socket
// receives on the wire and the signals the runtime emits.
import assert from 'node:assert/strict';
import { RoomRuntime, type RoomRuntimeOptions, type RoomSocket } from '../src/server/room-runtime.js';
import { fixtureCatalog } from './content-fixture.js';
import type { OwnershipSignal } from '../src/server/player-sessions.js';
import type { RoomListEntry, RoomStateMsg, ServerMsg } from '../src/net/protocol.js';
import type { BattleState, CardDefinition, Mode } from '../src/rules/types.js';
import { BattleSession } from '../src/session/battle-session.js';
import { combatantOrder } from './initiative-fixture.js';

export const catalog = fixtureCatalog;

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

/** A pvp battle one attack from over: combatant 1 has 3 hp and combatant 0 holds a lethal attack. */
export function oneHitFromVictory(): BattleSession {
  const attack = { id: 'attack', name: 'Attack', colour: 'red', actionCost: 1, synergyCost: 1, action: [{ kind: 'damage', amount: 6 }] } as CardDefinition;
  const combatant = (i: number, hp: number): BattleState['combatants'][number] => ({
    id: `c${i}`, name: `C${i}`, team: i, controller: 'human', classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true,
    hp, maxHp: 40, energy: 3, maxEnergy: 3, block: 0,
    deck: ['attack'], hand: ['attack'], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0
  });
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null,
    synergySlots: [null, null], combatants: [combatant(0, 40), combatant(1, 3)], initiative: combatantOrder(0, 1)
  };
  return new BattleSession(state, new Map([['attack', attack]]));
}

/** A pve battle the AI opens: it holds the initiative and one attack, and the human is one hit from defeat. */
export function aiOpensForTheWin(): BattleSession {
  const attack = { id: 'attack', name: 'Attack', colour: 'red', actionCost: 1, synergyCost: 1, action: [{ kind: 'damage', amount: 6 }] } as CardDefinition;
  const combatant = (i: number, hp: number, controller: 'human' | 'ai'): BattleState['combatants'][number] => ({
    id: `c${i}`, name: `C${i}`, team: i, controller, classId: 'test', handDraw: 4, initiativeBonus: 0, alive: true,
    hp, maxHp: 40, energy: 3, maxEnergy: 3, block: 0,
    deck: ['attack'], hand: ['attack'], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false, expiringBlock: 0
  });
  const state: BattleState = {
    phase: 'MAIN', turnNumber: 1, activeIndex: 1, rngState: 7, winnerTeam: null,
    synergySlots: [null, null], combatants: [combatant(0, 3, 'human'), combatant(1, 40, 'ai')], initiative: combatantOrder(1, 0)
  };
  return new BattleSession(state, new Map([['attack', attack]]));
}
