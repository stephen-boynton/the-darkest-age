// Safe structured ownership signals: identity lifecycle and the Room
// lifecycle. Signals are observed at the public boundary (registry + runtime
// sink) and carry outcome metadata only — never credentials or display names.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtureCatalog } from './content-fixture.js';
import { RoomRuntime, type RoomSocket } from '../src/server/room-runtime.js';
import { PlayerSessionRegistry } from '../src/server/player-sessions.js';
import type { OwnershipSignal } from '../src/server/player-sessions.js';
import type { ServerMsg } from '../src/net/protocol.js';
import { BattleSession } from '../src/session/battle-session.js';
import type { BattleState, CardDefinition } from '../src/rules/types.js';
import { createRoom, joinRoom, lobbyRuntime, player, readyAndStart } from './lobby-fixtures.js';

const catalog = fixtureCatalog;
const WINDOW = 60_000;

class FakeSocket implements RoomSocket {
  readonly sent: ServerMsg[] = [];
  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMsg);
  }
  close(): void {}
  last(type: ServerMsg['t']): ServerMsg {
    const found = this.sent.filter(m => m.t === type);
    assert.ok(found.length > 0, `socket received no ${type} message`);
    return found.at(-1)!;
  }
}

class FakeClock {
  private timers = new Map<number, { at: number; fn: () => void }>();
  private elapsed = 0;
  setTimeout(fn: () => void, ms: number): number {
    const id = this.timers.size + 1;
    this.timers.set(id, { at: this.elapsed + ms, fn });
    return id;
  }
  now(): number {
    return this.elapsed;
  }
  advance(ms: number): void {
    this.elapsed += ms;
    for (const [id, timer] of [...this.timers]) {
      if (timer.at <= this.elapsed) {
        this.timers.delete(id);
        timer.fn();
      }
    }
  }
}

interface Harness {
  signals: OwnershipSignal[];
  runtime: RoomRuntime;
  establish(socket: FakeSocket, displayName?: string): { playerId: string; credential: string };
  advance(ms: number): void;
}

function harness(): Harness {
  const clock = new FakeClock();
  const signals: OwnershipSignal[] = [];
  const runtime = new RoomRuntime({
    catalog,
    clock,
    reconnectWindowMs: WINDOW,
    onSignal: signal => signals.push(signal)
  });
  const establish = (socket: FakeSocket, displayName?: string) => {
    runtime.handleMessage(socket, { t: 'session_establish', ...(displayName ? { displayName } : {}) });
    const reply = socket.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
    return { playerId: reply.playerId, credential: reply.credential };
  };
  return {
    signals,
    runtime,
    establish,
    advance: ms => clock.advance(ms)
  };
}

/** Asserts no signal ever leaks the credential or presentation data. */
function assertSignalsAreSafe(h: Harness, ...secrets: string[]): void {
  const serialized = JSON.stringify(h.signals);
  for (const secret of secrets) {
    assert.ok(!serialized.includes(secret), `signal leak: ${secret} appears in ${serialized}`);
  }
}

test('establishment, resume, socket replacement, disconnect, and expiry each emit one safe signal', () => {
  const h = harness();
  const first = new FakeSocket();
  const { playerId, credential } = h.establish(first, 'secret-name');
  assert.deepEqual(h.signals, [{ event: 'session_established', outcome: 'ok', playerId }]);

  h.runtime.disconnect(first);
  assert.ok(h.signals.some(s => s.event === 'session_disconnected' && s.outcome === 'ok' && s.playerId === playerId));

  const second = new FakeSocket();
  h.runtime.handleMessage(second, { t: 'session_resume', credential });
  assert.ok(h.signals.some(s => s.event === 'session_resumed' && s.outcome === 'ok' && s.playerId === playerId));

  // Socket replacement: a third socket rebinds the same session.
  const third = new FakeSocket();
  h.runtime.handleMessage(third, { t: 'session_resume', credential });
  assert.ok(h.signals.some(s => s.event === 'socket_replaced' && s.outcome === 'ok' && s.playerId === playerId));

  h.runtime.disconnect(third);
  h.advance(WINDOW);
  assert.ok(h.signals.some(s => s.event === 'session_expired' && s.outcome === 'ok' && s.playerId === playerId));

  // Signals carry the opaque playerId only — never the credential or displayName.
  assertSignalsAreSafe(h, credential, 'secret-name');
});

test('rejected credential use emits an outcome-only signal without the input', () => {
  const h = harness();
  const socket = new FakeSocket();
  h.runtime.handleMessage(socket, { t: 'session_resume', credential: 'unknown-credential-0123456789' });
  assert.equal((socket.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>).reason, 'invalid_credential');
  const rejected = h.signals.filter(s => s.event === 'rejected_credential');
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0]!.outcome, 'rejected');
  assert.equal(rejected[0]!.reason, 'invalid_credential');
  // The attempted credential never appears in the signal stream.
  assertSignalsAreSafe(h, 'unknown-credential-0123456789');
});

test('a malformed credential emits the invalid_shape refusal signal without the input', () => {
  const h = harness();
  const socket = new FakeSocket();
  h.runtime.handleMessage(socket, { t: 'session_resume', credential: 'short' });
  assert.equal((socket.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>).reason, 'invalid_message');
  assert.deepEqual(h.signals, [{ event: 'rejected_credential', outcome: 'rejected', reason: 'invalid_shape' }]);
});

test('the registry seam emits the same safe signals when used directly', () => {
  const signals: OwnershipSignal[] = [];
  const registry = new PlayerSessionRegistry({
    clock: new FakeClock(),
    onSignal: s => signals.push(s)
  });
  const session = registry.establish(new FakeSocket(), 'shown-name');
  registry.terminate(session.credential);
  assert.deepEqual(
    signals.map(s => s.event),
    ['session_established', 'session_terminated']
  );
  assert.ok(!JSON.stringify(signals).includes(session.credential));
  assert.ok(!JSON.stringify(signals).includes('shown-name'));
});

// --- Room lifecycle signals ---

/** A pvp battle one attack from over, so a test can win it in one intent. */
function oneHitFromVictory(): BattleSession {
  const attack = { id: 'attack', name: 'Attack', colour: 'red', actionCost: 1, synergyCost: 1, action: [{ kind: 'damage', amount: 6 }] } as CardDefinition;
  const combatant = (i: number, hp: number): BattleState['combatants'][number] => ({
    id: `c${i}`, name: `C${i}`, team: i, controller: 'human', classId: 'test', handDraw: 4, alive: true, hp, maxHp: 40, energy: 3, maxEnergy: 3, block: 0,
    deck: ['attack'], hand: ['attack'], discard: [], exhaust: [], statuses: {}, defended: false, defendedLastTurn: false
  });
  const state: BattleState = { phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState: 7, winnerTeam: null, synergySlots: [null, null], combatants: [combatant(0, 40), combatant(1, 3)] };
  return new BattleSession(state, new Map([['attack', attack]]));
}

/** The room signals, without the identity ones. */
function roomSignals(signals: OwnershipSignal[]): OwnershipSignal[] {
  return signals.filter(s => !s.event.startsWith('session_') && s.event !== 'socket_replaced' && s.event !== 'rejected_credential');
}

test('create, join, start, win, and leave emit the room lifecycle in order with safe fields', () => {
  const { runtime, signals } = lobbyRuntime({ sessionFor: () => oneHitFromVictory() });
  const ann = player(runtime, 'Ann-secret-name');
  const bo = player(runtime, 'Bo-secret-name');
  const roomId = createRoom(runtime, ann.socket, 'pvp');
  joinRoom(runtime, bo.socket, roomId);
  // Ready toggles and deck choices are not signalled.
  runtime.handleMessage(bo.socket, { t: 'select_deck', deckId: 'player_starter' });
  readyAndStart(runtime, ann.socket, bo.socket);
  runtime.handleMessage(ann.socket, { t: 'intent', seq: 1, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 } });
  runtime.handleMessage(ann.socket, { t: 'leave' });
  runtime.handleMessage(bo.socket, { t: 'leave' });
  assert.deepEqual(roomSignals(signals), [
    { event: 'room_created', outcome: 'ok', roomId, mode: 'pvp' },
    { event: 'seat_claimed', outcome: 'ok', roomId, playerId: ann.playerId, seat: 0 },
    { event: 'seat_claimed', outcome: 'ok', roomId, playerId: bo.playerId, seat: 1 },
    { event: 'battle_started', outcome: 'ok', roomId },
    { event: 'battle_ended', outcome: 'ok', roomId, result: 'won', winnerTeam: 0 },
    { event: 'seat_released', outcome: 'ok', roomId, playerId: ann.playerId, seat: 0, reason: 'leave' },
    { event: 'host_passed', outcome: 'ok', roomId, playerId: bo.playerId, seat: 1 },
    { event: 'seat_released', outcome: 'ok', roomId, playerId: bo.playerId, seat: 1, reason: 'leave' },
    { event: 'room_closed', outcome: 'ok', roomId }
  ]);
  const serialized = JSON.stringify(signals);
  for (const secret of [ann.credential, bo.credential, 'secret-name']) assert.ok(!serialized.includes(secret), `signal leak: ${secret}`);
});

test('a host leaving mid-battle signals the release, the abandon, then the host passing', () => {
  const { runtime, signals } = lobbyRuntime();
  const ann = player(runtime, 'Ann');
  const bo = player(runtime, 'Bo');
  const roomId = createRoom(runtime, ann.socket, 'pvp');
  joinRoom(runtime, bo.socket, roomId);
  readyAndStart(runtime, ann.socket, bo.socket);
  signals.length = 0;
  runtime.handleMessage(ann.socket, { t: 'leave' });
  assert.deepEqual(roomSignals(signals), [
    { event: 'seat_released', outcome: 'ok', roomId, playerId: ann.playerId, seat: 0, reason: 'leave' },
    { event: 'battle_ended', outcome: 'ok', roomId, result: 'abandoned' },
    { event: 'host_passed', outcome: 'ok', roomId, playerId: bo.playerId, seat: 1 }
  ]);
});

test('the last owner expiring mid-battle signals release, abandon, then close — with no host_passed', () => {
  const { runtime, clock, signals } = lobbyRuntime();
  const solo = player(runtime, 'Ann');
  const roomId = createRoom(runtime, solo.socket, 'pve');
  readyAndStart(runtime, solo.socket);
  runtime.disconnect(solo.socket);
  signals.length = 0;
  clock.advance(5 * 60 * 1000);
  assert.deepEqual(roomSignals(signals), [
    { event: 'seat_released', outcome: 'ok', roomId, playerId: solo.playerId, seat: 0, reason: 'expired' },
    { event: 'battle_ended', outcome: 'ok', roomId, result: 'abandoned' },
    { event: 'room_closed', outcome: 'ok', roomId }
  ]);
});

