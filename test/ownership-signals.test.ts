// Ticket 04: safe structured ownership signals and recovery semantics.
// Signals are observed at the public boundary (registry + runtime sink) and
// must carry outcome metadata only — never credentials, displayName, or
// another player's ownership details. Cleanup outcomes name their handoff
// points (Room-seat release, queue detachment) explicitly.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadContentCatalog } from '../src/content/catalog.js';
import { RoomRuntime, type RoomSocket } from '../src/server/room-runtime.js';
import { PlayerSessionRegistry } from '../src/server/player-sessions.js';
import type { OwnershipSignal } from '../src/server/player-sessions.js';
import type { ServerMsg } from '../src/net/protocol.js';

const catalog = loadContentCatalog();
const WINDOW = 60_000;
const DISPOSAL_MS = 5 * 60 * 1000;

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
  join(socket: FakeSocket, roomId: string, credential: string, token?: string): void;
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
    join: (socket, roomId, credential, token) =>
      runtime.handleMessage(socket, { t: 'join', roomId, mode: 'pve', credential, ...(token ? { token } : {}) }),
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

test('a disconnected session that expires releases its Room seats through named handoff points', () => {
  const h = harness();
  const socket = new FakeSocket();
  const { credential, playerId } = h.establish(socket);
  h.join(socket, 'room-sig', credential);
  h.runtime.disconnect(socket);
  h.advance(WINDOW);

  const ended = h.signals.find(s => s.event === 'session_expired');
  assert.ok(ended);
  // The cleanup outcome names both handoff points explicitly: Room-seat
  // release today, queue detachment when a queue exists.
  assert.deepEqual(ended.handoffs, ['room_seat_release', 'queue_detach']);

  const released = h.signals.find(s => s.event === 'room_seats_released');
  assert.ok(released);
  assert.equal(released.roomId, 'room-sig');
  assert.equal(released.seats, 1);
  assert.deepEqual(released.handoffs, ['room_seat_release', 'queue_detach']);
  assert.ok(!JSON.stringify(released).includes(playerId), 'other players must not learn who owned the seat');
  assertSignalsAreSafe(h, credential);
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

test('an ownership conflict signals the room only — never the token or the seat owner', () => {
  const h = harness();
  const alice = new FakeSocket();
  const { credential: aliceCred } = h.establish(alice);
  h.join(alice, 'room-conf', aliceCred);
  const token = (alice.last('joined') as Extract<ServerMsg, { t: 'joined' }>).token;

  const bob = new FakeSocket();
  const { credential: bobCred, playerId: bobId } = h.establish(bob);
  h.join(bob, 'room-conf', bobCred, token);
  assert.equal(
    (bob.last('error') as Extract<ServerMsg, { t: 'error' }>).message,
    'Room room-conf is not rejoinable with this token'
  );

  const conflicts = h.signals.filter(s => s.event === 'ownership_conflict');
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0]!.outcome, 'rejected');
  assert.equal(conflicts[0]!.roomId, 'room-conf');
  const serialized = JSON.stringify(conflicts);
  assert.ok(!serialized.includes(token), 'the reconnect token must never appear in signals');
  assert.ok(!serialized.includes(bobId), 'signals name no player identity for a rejected attempt');
  assertSignalsAreSafe(h, aliceCred, bobCred);
});

test('idle disposal terminates seated sessions and signals the process-local loss', () => {
  // A reconnect window longer than the disposal delay keeps the departed
  // session alive until the room disposal terminates it explicitly.
  const clock = new FakeClock();
  const signals: OwnershipSignal[] = [];
  const runtime = new RoomRuntime({
    catalog,
    clock,
    reconnectWindowMs: DISPOSAL_MS * 2,
    onSignal: s => signals.push(s)
  });
  const establish = (socket: FakeSocket) => {
    runtime.handleMessage(socket, { t: 'session_establish' });
    return socket.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  };
  const socketA = new FakeSocket();
  const socketB = new FakeSocket();
  const { credential: credA } = establish(socketA);
  const { credential: credB, playerId: playerB } = establish(socketB);
  const joinCoop = (socket: FakeSocket, credential: string) =>
    runtime.handleMessage(socket, { t: 'join', roomId: 'room-gone', mode: 'coop', credential });
  joinCoop(socketA, credA);
  joinCoop(socketB, credB);
  // A leaves; its socket is cleared but the room stays occupied by B, so no
  // disposal is armed and no session ends yet.
  runtime.disconnect(socketA);
  clock.advance(WINDOW);
  assert.ok(!signals.some(s => s.event === 'session_expired'));
  assert.ok(!signals.some(s => s.event === 'room_disposed'), 'an occupied room is not disposed');

  // B leaves and stays past disposal: the room is disposed and B's departed
  // session is terminated — process-local loss, no durable recovery.
  runtime.disconnect(socketB);
  clock.advance(DISPOSAL_MS);
  assert.ok(signals.some(s => s.event === 'session_terminated' && s.playerId === playerB));
  const disposed = signals.find(s => s.event === 'room_disposed');
  assert.ok(disposed);
  assert.equal(disposed.roomId, 'room-gone');
  assert.deepEqual(disposed.handoffs, ['room_seat_release']);

  const probe = new FakeSocket();
  runtime.handleMessage(probe, { t: 'session_resume', credential: credB });
  assert.equal((probe.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>).reason, 'session_terminated');
  const serialized = JSON.stringify(signals);
  assert.ok(!serialized.includes(credA) && !serialized.includes(credB));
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
  assert.ok(signals[1]!.handoffs?.includes('room_seat_release'));
  assert.ok(!JSON.stringify(signals).includes(session.credential));
  assert.ok(!JSON.stringify(signals).includes('shown-name'));
});
