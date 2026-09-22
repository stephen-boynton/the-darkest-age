// Ticket 02: room lifecycle and seat ownership — headless socket-like tests.
// External behavior only: what each seat's socket receives on the wire, plus
// injectable clock/seed/token providers for deterministic tests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RoomRuntime, type RoomSocket } from '../src/server/room-runtime.js';
import { loadContentCatalog } from '../src/content/catalog.js';
import type { ServerMsg } from '../src/net/protocol.js';

const catalog = loadContentCatalog();

class FakeClock {
  private next = 0;
  private timers = new Map<number, { at: number; fn: () => void }>();
  setTimeout(fn: () => void, ms: number): number {
    const id = ++this.next;
    this.timers.set(id, { at: ms, fn });
    return id;
  }
  now(): number {
    return 0;
  }
  advance(ms: number): void {
    for (const [id, timer] of [...this.timers]) {
      if (timer.at <= ms) {
        this.timers.delete(id);
        timer.fn();
      }
    }
  }
}

class FakeSocket implements RoomSocket {
  readonly sent: ServerMsg[] = [];
  closeCode: number | null = null;
  closed = false;
  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMsg);
  }
  close(code: number): void {
    this.closed = true;
    this.closeCode = code;
  }
  /** The server messages of types the test cares about. */
  of(type: ServerMsg['t']): ServerMsg[] {
    return this.sent.filter(m => m.t === type);
  }
  last(type: ServerMsg['t']): ServerMsg {
    const found = this.of(type);
    assert.ok(found.length > 0, `socket received no ${type} message`);
    return found.at(-1)!;
  }
}

/** Test double for the seed/token randomness: a stable counter. */
function deterministicRuntime(clock: FakeClock) {
  let counter = 0;
  const runtime = new RoomRuntime({
    catalog,
    clock,
    seed: () => 1000 + ++counter,
    token: () => `token-${++counter}-0000000000000000`
  });
  return { runtime, nextCounter: () => counter };
}

// Ticket 02: joins carry a session credential. These helpers keep the
// mapping from room token to the owning session's credential, so a rejoin
// socket presents the original owner's credential like a real client would.
const runtimeTokens = new WeakMap<RoomRuntime, Map<string, string>>();
const socketCredentials = new WeakMap<RoomRuntime, WeakMap<RoomSocket, string>>();

function socketCredential(runtime: RoomRuntime, socket: RoomSocket): string | undefined {
  return socketCredentials.get(runtime)?.get(socket);
}

function establish(runtime: RoomRuntime, socket: FakeSocket): string {
  const existing = socketCredential(runtime, socket);
  if (existing) return existing;
  runtime.handleMessage(socket, { t: 'session_establish' });
  const reply = socket.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  let perSocket = socketCredentials.get(runtime);
  if (!perSocket) { perSocket = new WeakMap(); socketCredentials.set(runtime, perSocket); }
  perSocket.set(socket, reply.credential);
  return reply.credential;
}

function join(runtime: RoomRuntime, socket: FakeSocket, roomId: string, mode: 'pve' | 'coop' | 'pvp', token?: string): void {
  let credential = socketCredential(runtime, socket);
  if (!credential) credential = establish(runtime, socket);
  const tokens = runtimeTokens.get(runtime) ?? (() => { const m = new Map<string, string>(); runtimeTokens.set(runtime, m); return m; })();
  // A fresh join mints its token bound to this session; a rejoin reuses the
  // token's owning credential.
  const useCredential = token ? (tokens.get(token) ?? credential) : credential;
  // A reconnecting client resumes the owning session (identity socket) before
  // the seat rejoin, so the session is active at the join gate.
  if (token) runtime.handleMessage(socket, { t: 'session_resume', credential: useCredential });
  runtime.handleMessage(socket, { t: 'join', roomId, mode, token, credential: useCredential });
  if (!token) {
    const joined = socket.of('joined').at(-1) as Extract<ServerMsg, { t: 'joined' }> | undefined;
    if (joined) tokens.set(joined.token, credential);
  }
}

/** Narrows a server message after asserting its discriminant. */
function assertType<T extends ServerMsg>(message: ServerMsg, t: T['t']): T {
  assert.equal(message.t, t);
  return message as T;
}

// --- Creation and immediate start ---

test('first pve join creates the room, assigns seat 0, and sends joined then an initial update', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const socket = new FakeSocket();
  join(runtime, socket, 'room-1', 'pve');

  const joined = assertType<Extract<ServerMsg, { t: 'joined' }>>(socket.last('joined'), 'joined');
  assert.deepEqual(joined, { t: 'joined', roomId: 'room-1', you: 0, token: 'token-3-0000000000000000' });
  const update = socket.last('update');
  assert.equal(update.t, 'update');
  assert.ok(Array.isArray(update.events) && update.events.length > 0, 'initial update carries opening events');
  assert.equal((update.view as { phase: string }).phase, 'MAIN');
  assert.equal(update.ackSeq, null);
});

test('subsequent joins reuse the existing room mode and battle, not the requested one', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const first = new FakeSocket();
  join(runtime, first, 'room-2', 'pve');
  const firstJoined = assertType<Extract<ServerMsg, { t: 'joined' }>>(first.last('joined'), 'joined');
  const updateBefore = assertType<Extract<ServerMsg, { t: 'update' }>>(first.last('update'), 'update');

  // A tokenless join to a started room is refused; the owner rejoins by token.
  const stranger = new FakeSocket();
  join(runtime, stranger, 'room-2', 'pvp');
  assert.ok(stranger.last('error').t === 'error');

  const again = new FakeSocket();
  join(runtime, again, 'room-2', 'pvp', firstJoined.token);
  const joined = assertType<Extract<ServerMsg, { t: 'joined' }>>(again.last('joined'), 'joined');
  assert.equal(joined.you, firstJoined.you, 'restored to the original seat');
  assert.equal(joined.token, firstJoined.token, 'room mode, not the requested mode, governs');
  const update = assertType<Extract<ServerMsg, { t: 'update' }>>(again.last('update'), 'update');
  assert.deepEqual(update.view, updateBefore.view, 'same battle, not a new one');
});

// --- Waiting behaviour for multi-human modes ---

test('coop joins send waiting until both human seats fill, then each seat gets its own initial update', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const a = new FakeSocket();
  const b = new FakeSocket();
  join(runtime, a, 'coop-room', 'coop');
  assert.equal(a.of('update').length, 0, 'no battle before seats fill');
  const waiting = assertType<Extract<ServerMsg, { t: 'waiting' }>>(a.last('waiting'), 'waiting');
  assert.deepEqual(waiting, { t: 'waiting', seatsFilled: 1, seatsNeeded: 2 });

  join(runtime, b, 'coop-room', 'coop');
  const updateA = a.last('update');
  const updateB = b.last('update');
  assert.ok(updateA.t === 'update' && updateB.t === 'update', 'battle started, both seats get updates');
  assertType<Extract<ServerMsg, { t: 'update' }>>(updateA, 'update');
  assertType<Extract<ServerMsg, { t: 'update' }>>(updateB, 'update');
  const viewA = updateA.view as { combatants: Array<{ hand: string[] | null }> };
  const viewB = updateB.view as { combatants: Array<{ hand: string[] | null }> };
  assert.ok(viewA.combatants[0]!.hand !== null, 'seat 0 sees own hand');
  assert.equal(viewB.combatants[0]!.hand, null, 'seat 1 does not see seat 0 hand');
});

test('pvp fills two seats then starts; seat assignment follows human spec order', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const a = new FakeSocket();
  const b = new FakeSocket();
  join(runtime, a, 'pvp-room', 'pvp');
  join(runtime, b, 'pvp-room', 'pvp');
  assert.deepEqual(assertType<Extract<ServerMsg, { t: 'joined' }>>(a.last('joined'), 'joined').you, 0);
  assert.deepEqual(assertType<Extract<ServerMsg, { t: 'joined' }>>(b.last('joined'), 'joined').you, 1);
  assert.equal(a.of('waiting').length, 1);
  assert.equal(b.of('waiting').length, 0, 'no waiting after the battle already started');
  assert.ok(a.last('update').t === 'update' && b.last('update').t === 'update');
});

// --- Full-room rejection ---

test('joining a full room sends error and does not alter room or battle state', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const a = new FakeSocket();
  const b = new FakeSocket();
  join(runtime, a, 'pvp-full', 'pvp');
  join(runtime, b, 'pvp-full', 'pvp');
  const stateBefore = a.last('update');

  const third = new FakeSocket();
  join(runtime, third, 'pvp-full', 'pvp');
  const error = assertType<Extract<ServerMsg, { t: 'error' }>>(third.last('error'), 'error');
  assert.ok(error.t === 'error' && error.message.length > 0);
  assert.equal(third.of('joined').length, 0);
  assert.deepEqual(third.of('update'), [], 'no snapshot to a rejected joiner');
  assert.deepEqual(a.of('update'), [stateBefore], 'existing seats unaffected');
});

// --- Reconnect tokens ---

test('a valid token restores the original seat with a complete no-event snapshot', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const first = new FakeSocket();
  join(runtime, first, 're-room', 'pve');
  const firstJoined = assertType<Extract<ServerMsg, { t: 'joined' }>>(first.last('joined'), 'joined');
  const { you, token } = firstJoined;

  runtime.disconnect(first);
  const reconnected = new FakeSocket();
  join(runtime, reconnected, 're-room', 'pve', token);
  assert.deepEqual(assertType<Extract<ServerMsg, { t: 'joined' }>>(reconnected.last('joined'), 'joined').you, you, 'restored to the original seat');
  const snapshot = assertType<Extract<ServerMsg, { t: 'update' }>>(reconnected.last('update'), 'update');
  assert.equal(snapshot.events.length, 0, 'reconnect snapshot replays no events');
  assert.equal((snapshot.view as { phase: string }).phase, 'MAIN');
});

test('an unknown or wrong token is rejected with an error', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  join(runtime, new FakeSocket(), 'tok-room', 'pve');

  const bad = new FakeSocket();
  join(runtime, bad, 'tok-room', 'pve', 'not-a-real-token');
  assert.ok(bad.last('error').t === 'error');
  assert.equal(bad.of('joined').length, 0);
});

test('reconnecting to a not-yet-full room restores the seat and re-sends waiting', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const a = new FakeSocket();
  join(runtime, a, 'wait-room', 'coop');
  const { token } = assertType<Extract<ServerMsg, { t: 'joined' }>>(a.last('joined'), 'joined');
  runtime.disconnect(a);

  const again = new FakeSocket();
  join(runtime, again, 'wait-room', 'coop', token);
  assert.deepEqual(assertType<Extract<ServerMsg, { t: 'joined' }>>(again.last('joined'), 'joined').you, 0);
  assert.deepEqual(assertType<Extract<ServerMsg, { t: 'waiting' }>>(again.last('waiting'), 'waiting'), { t: 'waiting', seatsFilled: 1, seatsNeeded: 2 });
  assert.equal(again.of('update').length, 0);
});

// --- Socket replacement ---

test('rebinding a seat closes the previous socket with code 4000', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const first = new FakeSocket();
  join(runtime, first, 'swap-room', 'pve');
  const { token } = assertType<Extract<ServerMsg, { t: 'joined' }>>(first.last('joined'), 'joined');

  const second = new FakeSocket();
  join(runtime, second, 'swap-room', 'pve', token);
  assert.equal(first.closeCode, 4000, 'stale socket closed with the replacement code');
  assert.ok(second.last('update').t === 'update', 'new socket receives its snapshot');
  assert.equal(second.closeCode, null);
});

// --- Malformed inbound messages ---

test('handleMessage rejects malformed input with error and mutates nothing', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const socket = new FakeSocket();
  runtime.handleMessage(socket, null);
  runtime.handleMessage(socket, { t: 'join', roomId: 'bad id!', mode: 'pve' });
  assert.equal(socket.of('error').length, 2);
  assert.equal(socket.of('joined').length, 0);
  // A valid join afterwards still works.
  const credential = establish(runtime, socket);
  runtime.handleMessage(socket, { t: 'join', roomId: 'good-id', mode: 'pve', credential });
  assert.equal(assertType<Extract<ServerMsg, { t: 'joined' }>>(socket.last('joined'), 'joined').you, 0);
});

test('a socket already seated in a room cannot re-join tokenlessly and break disposal', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const socket = new FakeSocket();
  join(runtime, socket, 'dup-room', 'coop');
  const joinedCount = socket.of('joined').length;
  join(runtime, socket, 'dup-room', 'coop');
  assert.equal(socket.of('joined').length, joinedCount, 'duplicate join changes nothing');

  const roomLeaver = new FakeSocket();
  join(runtime, roomLeaver, 'room-a', 'pve');
  const other = new FakeSocket();
  join(runtime, other, 'room-b', 'pve');
  runtime.disconnect(other);
  clock.advance(6 * 60 * 1000);
  const fresh = new FakeSocket();
  join(runtime, fresh, 'room-b', 'pve');
  assert.equal(assertType<Extract<ServerMsg, { t: 'joined' }>>(fresh.last('joined'), 'joined').you, 0,
    'abandoned room disposed despite the socket having moved on');
});

// --- Idle disposal ---

test('a room with no open sockets is disposed five minutes after its last socket closes', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const socket = new FakeSocket();
  join(runtime, socket, 'dead-room', 'pve');
  runtime.disconnect(socket);

  const late = new FakeSocket();
  clock.advance(4 * 60 * 1000);
  join(runtime, late, 'dead-room', 'pve', 'stale-token');
  assert.ok(late.last('error').t === 'error', 'room still exists before five minutes');
  assert.equal(late.closeCode, null);

  clock.advance(6 * 60 * 1000);
  const fresh = new FakeSocket();
  join(runtime, fresh, 'dead-room', 'pve');
  assert.deepEqual(assertType<Extract<ServerMsg, { t: 'joined' }>>(fresh.last('joined'), 'joined').you, 0, 'room was disposed, a new one is created');
});

test('a room that regained a socket is not disposed', () => {
  const clock = new FakeClock();
  const { runtime } = deterministicRuntime(clock);
  const a = new FakeSocket();
  join(runtime, a, 'alive-room', 'pve');
  const { token } = assertType<Extract<ServerMsg, { t: 'joined' }>>(a.last('joined'), 'joined');
  runtime.disconnect(a);

  clock.advance(2 * 60 * 1000);
  const reconnected = new FakeSocket();
  join(runtime, reconnected, 'alive-room', 'pve', token);
  clock.advance(10 * 60 * 1000);
  const still = assertType<Extract<ServerMsg, { t: 'joined' }>>(reconnected.last('joined'), 'joined');
  assert.equal(still.t, 'joined', 'room survived; reconnect still valid');
});
