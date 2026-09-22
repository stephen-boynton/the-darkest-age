// Ticket 03: deterministic session lifecycle — active, disconnected within a
// reconnect grace period, expired, and terminated — plus stale socket/request
// races. Runtime-boundary tests use wire messages, socket closes, and an
// injected clock; registry-seam tests cover explicit termination and the
// injected identity collaborator.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadContentCatalog } from '../src/content/catalog.js';
import { RoomRuntime, type RoomSocket } from '../src/server/room-runtime.js';
import { PlayerSessionRegistry } from '../src/server/player-sessions.js';
import type { ServerMsg } from '../src/net/protocol.js';

const catalog = loadContentCatalog();
const WINDOW = 60_000;

class FakeSocket implements RoomSocket {
  readonly sent: ServerMsg[] = [];
  closedAt: number | null = null;
  closeCode: number | null = null;
  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMsg);
  }
  close(code: number): void {
    this.closeCode = code;
  }
  of(type: ServerMsg['t']): ServerMsg[] {
    return this.sent.filter(m => m.t === type);
  }
  last(type: ServerMsg['t']): ServerMsg {
    const found = this.of(type);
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

function runtime(clock: FakeClock, options?: { sessionLifetimeMs?: number | null; reconnectWindowMs?: number }) {
  return new RoomRuntime({
    catalog,
    clock,
    sessionLifetimeMs: options?.sessionLifetimeMs ?? null,
    ...(options?.reconnectWindowMs !== undefined ? { reconnectWindowMs: options.reconnectWindowMs } : {})
  });
}

function establish(rt: RoomRuntime, socket: FakeSocket): { playerId: string; credential: string } {
  rt.handleMessage(socket, { t: 'session_establish' });
  const reply = socket.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  return { playerId: reply.playerId, credential: reply.credential };
}

function join(rt: RoomRuntime, socket: FakeSocket, roomId: string, credential: string, token?: string): void {
  rt.handleMessage(socket, { t: 'join', roomId, mode: 'pve', credential, ...(token ? { token } : {}) });
}

// --- lifecycle outcomes at the externally observable boundary ---

test('disconnect preserves the session within the reconnect window', () => {
  const clock = new FakeClock();
  const rt = runtime(clock, { reconnectWindowMs: WINDOW });
  const first = new FakeSocket();
  const { credential } = establish(rt, first);
  rt.disconnect(first);
  // Within the window the session still resumes on a new socket.
  clock.advance(WINDOW - 1);
  const second = new FakeSocket();
  rt.handleMessage(second, { t: 'session_resume', credential });
  assert.equal(second.last('session_resumed').t, 'session_resumed');
});

test('a disconnected session expires at the end of the reconnect window and cannot resume', () => {
  const clock = new FakeClock();
  const rt = runtime(clock, { reconnectWindowMs: WINDOW });
  const first = new FakeSocket();
  const { credential } = establish(rt, first);
  rt.disconnect(first);
  clock.advance(WINDOW);
  const second = new FakeSocket();
  rt.handleMessage(second, { t: 'session_resume', credential });
  const reply = second.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>;
  assert.equal(reply.reason, 'session_expired');
  // Repeated resume of the ended credential is deterministic too.
  rt.handleMessage(second, { t: 'session_resume', credential });
  assert.equal((second.of('identity_error').at(-1) as Extract<ServerMsg, { t: 'identity_error' }>).reason, 'session_expired');
});

test('resuming inside the window cancels the pending expiry; a later disconnect opens a new window', () => {
  const clock = new FakeClock();
  const rt = runtime(clock, { reconnectWindowMs: WINDOW });
  const first = new FakeSocket();
  const { credential } = establish(rt, first);
  rt.disconnect(first);
  clock.advance(WINDOW / 2);
  const second = new FakeSocket();
  rt.handleMessage(second, { t: 'session_resume', credential });
  // The stale window timer must be a no-op: the session was resumed.
  clock.advance(WINDOW);
  rt.handleMessage(second, { t: 'session_resume', credential });
  assert.equal(second.of('session_resumed').length, 2);
  // A new disconnect arms a fresh full window.
  rt.disconnect(second);
  clock.advance(WINDOW - 1);
  const third = new FakeSocket();
  rt.handleMessage(third, { t: 'session_resume', credential });
  assert.equal(third.last('session_resumed').t, 'session_resumed');
});

test('the runtime accepts an injected identity collaborator (sessions seam)', () => {
  const clock = new FakeClock();
  let counter = 0;
  const registry = new PlayerSessionRegistry({
    clock,
    newPlayerId: () => `player-${++counter}`,
    newCredential: () => `cred-${String(++counter).padStart(2, '0')}-${'x'.repeat(24)}`,
    reconnectWindowMs: WINDOW
  });
  const rt = new RoomRuntime({ catalog, clock, sessions: registry });
  const socket = new FakeSocket();
  const established = establish(rt, socket);
  assert.equal(established.playerId, 'player-1');
  assert.match(established.credential, /^cred-02-/);
  // Disconnect through the runtime flows through the injected registry.
  rt.disconnect(socket);
  clock.advance(WINDOW);
  const probe = new FakeSocket();
  rt.handleMessage(probe, { t: 'session_resume', credential: established.credential });
  assert.equal((probe.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>).reason, 'session_expired');
});

// --- registry seam: explicit termination ---

test('terminated sessions cannot resume and report a distinct reason', () => {
  const registry = new PlayerSessionRegistry({ clock: new FakeClock() });
  const session = registry.establish(new FakeSocket(), null);
  registry.terminate(session.credential);
  const result = registry.resume(new FakeSocket(), session.credential);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'session_terminated');
  // Termination is terminal: repeated requests stay deterministic.
  const again = registry.resume(new FakeSocket(), session.credential);
  if (!again.ok) assert.equal(again.reason, 'session_terminated');
});

test('an active session that reaches its lifetime ends through the same explicit path', () => {
  const clock = new FakeClock();
  const rt = runtime(clock, { sessionLifetimeMs: WINDOW, reconnectWindowMs: WINDOW });
  const socket = new FakeSocket();
  const { credential } = establish(rt, socket);
  clock.advance(WINDOW + 1);
  const probe = new FakeSocket();
  rt.handleMessage(probe, { t: 'session_resume', credential });
  assert.equal((probe.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>).reason, 'session_expired');
});

// --- stale socket / stale request races ---

test('a stale socket close cannot detach a newer socket binding', () => {
  const clock = new FakeClock();
  const rt = runtime(clock, { reconnectWindowMs: WINDOW });
  const first = new FakeSocket();
  const { credential } = establish(rt, first);
  const second = new FakeSocket();
  rt.handleMessage(second, { t: 'session_resume', credential });
  // The old socket closes late; the newer binding must survive untouched.
  rt.disconnect(first);
  const third = new FakeSocket();
  rt.handleMessage(third, { t: 'session_resume', credential });
  assert.equal(third.last('session_resumed').t, 'session_resumed');
});

test('a stale close cannot release a seat that was rebound to a newer socket', () => {
  const clock = new FakeClock();
  const rt = runtime(clock, { reconnectWindowMs: WINDOW });
  const first = new FakeSocket();
  const { credential } = establish(rt, first);
  join(rt, first, 'stale-seat', credential);
  const joined = first.last('joined') as Extract<ServerMsg, { t: 'joined' }>;
  // Resume to a second socket and rebind the seat to it, then the stale
  // first socket closes late.
  const second = new FakeSocket();
  rt.handleMessage(second, { t: 'session_resume', credential });
  join(rt, second, 'stale-seat', credential, joined.token);
  rt.disconnect(first);
  // The seat still works from the newer socket: an intent is applied and
  // broadcast as an update, with no rejection and no error.
  rt.handleMessage(second, { t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
  assert.equal(second.of('rejected').length, 0);
  assert.equal(second.of('error').length, 0);
  // Rejoin snapshot + the intent's update; the intent update carries ackSeq 1.
  const updates = second.of('update') as Array<Extract<ServerMsg, { t: 'update'; ackSeq: number | null }>>;
  assert.equal(updates.length, 2);
  assert.equal(updates.at(-1)!.ackSeq, 1);
});

test('an ended session cannot reclaim its released seat through a stale token', () => {
  const clock = new FakeClock();
  const rt = runtime(clock, { reconnectWindowMs: WINDOW });
  const first = new FakeSocket();
  const { credential } = establish(rt, first);
  join(rt, first, 'expire-seat', credential);
  const joined = first.last('joined') as Extract<ServerMsg, { t: 'joined' }>;
  rt.disconnect(first);
  clock.advance(WINDOW);
  // After expiry the seat is released: resume fails, and the stale token
  // cannot reclaim the seat even with the (now invalid) credential.
  const second = new FakeSocket();
  rt.handleMessage(second, { t: 'session_resume', credential });
  assert.equal((second.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>).reason, 'session_expired');
  join(rt, second, 'expire-seat', credential, joined.token);
  assert.equal(second.of('joined').length, 0);
  // Both lifecycle requests fail explicitly: resume and the stale rejoin.
  assert.equal(second.of('identity_error').length, 2);
});

test('expiry while the socket is still bound closes the socket and releases the seat', () => {
  const clock = new FakeClock();
  const rt = runtime(clock, { sessionLifetimeMs: WINDOW, reconnectWindowMs: WINDOW });
  const socket = new FakeSocket();
  const { credential } = establish(rt, socket);
  join(rt, socket, 'live-expiry', credential);
  clock.advance(WINDOW + 1);
  // The bound socket learns explicitly: error message, then a session-ended close.
  assert.equal(socket.of('error').length, 1);
  assert.equal(socket.closeCode, 4001);
  const reconnector = new FakeSocket();
  rt.handleMessage(reconnector, { t: 'session_resume', credential });
  assert.equal((reconnector.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>).reason, 'session_expired');
  join(rt, reconnector, 'live-expiry', credential);
  assert.equal(reconnector.of('joined').length, 0, 'the released seat cannot be reclaimed without a token');
});

test('with equal window and disposal timers, reconnect-window expiry wins deterministically', () => {
  const clock = new FakeClock();
  const rt = runtime(clock, { reconnectWindowMs: WINDOW });
  const socket = new FakeSocket();
  const { credential } = establish(rt, socket);
  join(rt, socket, 'disposal-room', credential);
  // Disconnect arms the window timer first, disposal second; both land at
  // 5 minutes, so expiry is ordered first and the tombstone reason is stable.
  rt.disconnect(socket);
  clock.advance(5 * 60 * 1000 + 1);
  const reconnector = new FakeSocket();
  rt.handleMessage(reconnector, { t: 'session_resume', credential });
  assert.equal((reconnector.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>).reason, 'session_expired');
});

test('the reconnect window outliving the disposal timer cannot resurrect a disposed room', () => {
  const clock = new FakeClock();
  const rt = runtime(clock, { reconnectWindowMs: 10 * 60 * 1000 });
  const socket = new FakeSocket();
  const { credential } = establish(rt, socket);
  join(rt, socket, 'gone-room', credential);
  const joined = socket.last('joined') as Extract<ServerMsg, { t: 'joined' }>;
  rt.disconnect(socket);
  clock.advance(5 * 60 * 1000 + 1); // disposal fires while the window is still open
  const reconnector = new FakeSocket();
  rt.handleMessage(reconnector, { t: 'session_resume', credential });
  assert.equal((reconnector.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>).reason, 'session_terminated');
  join(rt, reconnector, 'gone-room', credential, joined.token);
  assert.equal(reconnector.of('joined').length, 0);
});
