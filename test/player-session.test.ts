// Ticket 01: establish and resume a server-owned player session.
// External behavior only: protocol messages on the wire and observable
// lifecycle outcomes. No private-map inspection, matching room-runtime
// test prior art.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadContentCatalog } from '../src/content/catalog.js';
import { RoomRuntime, type RoomSocket } from '../src/server/room-runtime.js';
import { PlayerSessionRegistry } from '../src/server/player-sessions.js';
import { parseClientMsg } from '../src/net/protocol.js';
import type { ServerMsg } from '../src/net/protocol.js';

const catalog = loadContentCatalog();

class FakeSocket implements RoomSocket {
  readonly sent: ServerMsg[] = [];
  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMsg);
  }
  close(code: number): void {
    this.closedAt = code;
  }
  closedAt: number | null = null;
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

function runtime(clock: FakeClock, options?: { sessionLifetimeMs?: number }) {
  return new RoomRuntime({
    catalog,
    clock,
    sessionLifetimeMs: options?.sessionLifetimeMs ?? null
  });
}

// --- protocol boundary ---

test('establish returns a server-issued opaque playerId and separate credential', () => {
  const rt = runtime(new FakeClock());
  const socket = new FakeSocket();
  rt.handleMessage(socket, { t: 'session_establish' });
  const reply = socket.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  assert.ok(reply.playerId.length > 0);
  assert.ok(reply.credential.length > 0);
  assert.notEqual(reply.playerId, reply.credential);
  // Opaque: neither identifier leaks room, seat, or mode details.
  assert.doesNotMatch(reply.playerId, /pve|coop|pvp|room|seat/i);
  assert.doesNotMatch(reply.credential, /pve|coop|pvp|room|seat/i);
});

test('client presentation data is accepted as non-authoritative metadata only', () => {
  const rt = runtime(new FakeClock());
  const a = new FakeSocket();
  const b = new FakeSocket();
  rt.handleMessage(a, { t: 'session_establish', displayName: 'Alice' });
  rt.handleMessage(b, { t: 'session_establish', displayName: 'Alice' });
  const ea = a.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  const eb = b.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  // Same presentation data must not collapse into one identity: ownership is
  // server-issued only, never derived from client-provided data.
  assert.notEqual(ea.playerId, eb.playerId);
  assert.notEqual(ea.credential, eb.credential);
  // The established response carries identifiers, not presentation data.
  assert.equal(Object.keys(ea).sort().join(','), 'credential,playerId,t');
});

test('resume with a valid credential returns the same identity without a second one', () => {
  const rt = runtime(new FakeClock());
  const first = new FakeSocket();
  rt.handleMessage(first, { t: 'session_establish' });
  const established = first.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  const second = new FakeSocket();
  rt.handleMessage(second, { t: 'session_resume', credential: established.credential });
  const resumed = second.last('session_resumed') as Extract<ServerMsg, { t: 'session_resumed' }>;
  assert.equal(resumed.playerId, established.playerId);
  // No second identity or credential was minted: resume never issues a
  // session_established reply on the resuming socket.
  assert.equal(second.of('session_established').length, 0);
});

test('repeated resume of the same credential is idempotent', () => {
  const rt = runtime(new FakeClock());
  const first = new FakeSocket();
  rt.handleMessage(first, { t: 'session_establish' });
  const { credential, playerId } = first.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  const s2 = new FakeSocket();
  rt.handleMessage(s2, { t: 'session_resume', credential });
  rt.handleMessage(s2, { t: 'session_resume', credential });
  const resumed = s2.of('session_resumed');
  assert.equal(resumed.length, 2);
  for (const m of resumed) assert.equal((m as Extract<ServerMsg, { t: 'session_resumed' }>).playerId, playerId);
});

test('repeated establish on the same connection is idempotent (lost-response retry)', () => {
  const rt = runtime(new FakeClock());
  const socket = new FakeSocket();
  rt.handleMessage(socket, { t: 'session_establish' });
  rt.handleMessage(socket, { t: 'session_establish' });
  const replies = socket.of('session_established') as Array<Extract<ServerMsg, { t: 'session_established' }>>;
  assert.equal(replies.length, 2);
  assert.equal(replies[0]!.playerId, replies[1]!.playerId);
  assert.equal(replies[0]!.credential, replies[1]!.credential);
});

test('resume with an unknown credential fails explicitly without revealing another player', () => {
  const rt = runtime(new FakeClock());
  const holder = new FakeSocket();
  rt.handleMessage(holder, { t: 'session_establish' });
  const established = holder.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  const stranger = new FakeSocket();
  stranger.send = (data: string) => stranger.sent.push(JSON.parse(data) as ServerMsg);
  const before = holder.sent.length;
  rt.handleMessage(stranger, { t: 'session_resume', credential: 'aaaaaaaabbbbbbbbccccccccdddddddd' });
  const reply = stranger.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>;
  assert.equal(reply.reason, 'invalid_credential');
  // Failure must not leak another player's identifiers or state.
  assert.equal(JSON.stringify(reply).includes(established.playerId), false);
  assert.equal(JSON.stringify(reply).includes(established.credential), false);
  // No mutation: the holder's session state did not change.
  assert.equal(holder.sent.length, before);
});

test('resume with an invalid credential shape is rejected at the protocol boundary', () => {
  assert.throws(() => parseClientMsg({ t: 'session_resume', credential: 'short' }));
  assert.throws(() => parseClientMsg({ t: 'session_resume', credential: 42 }));
  assert.throws(() => parseClientMsg({ t: 'session_resume', credential: '../../etc/passwd' }));
  assert.throws(() => parseClientMsg({ t: 'session_resume' }));
  // Unknown fields are rejected where the message grammar is allow-listed.
  assert.throws(() => parseClientMsg({ t: 'session_resume', credential: 'aaaaaaaaaaaaaaaa', playerId: 'x' }));
  assert.throws(() => parseClientMsg({ t: 'session_establish', displayName: 'ok', admin: true }));
  assert.throws(() => parseClientMsg({ t: 'session_establish', displayName: 7 }));
  assert.throws(() => parseClientMsg({ t: 'session_establish', displayName: 'x'.repeat(33) }));
});

test('malformed identity messages produce explicit errors without creating sessions', () => {
  const rt = runtime(new FakeClock());
  // Identity-shaped messages fail with an explicit identity error.
  for (const bad of [
    { t: 'session_establish', extra: true },
    { t: 'session_resume', credential: 'nope' },
    { t: 'session_resume', credential: 12345 }
  ]) {
    const socket = new FakeSocket();
    rt.handleMessage(socket, bad);
    const reply = socket.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>;
    assert.equal(reply.reason, 'invalid_message');
    assert.equal(socket.of('session_established').length, 0);
    assert.equal(socket.of('session_resumed').length, 0);
  }
  // Non-identity junk keeps the existing generic error shape.
  for (const bad of [null, 'hello', 42]) {
    const socket = new FakeSocket();
    rt.handleMessage(socket, bad);
    const reply = socket.last('error') as Extract<ServerMsg, { t: 'error' }>;
    assert.match(reply.message, /invalid client message/);
    assert.equal(socket.of('session_established').length, 0);
  }
});

test('messages exceeding the payload limit are rejected without creating a session', () => {
  const rt = runtime(new FakeClock());
  const socket = new FakeSocket();
  const oversized = JSON.stringify({ t: 'session_establish', displayName: 'x'.repeat(5000) });
  assert.ok(oversized.length > 4096);
  rt.handleMessage(socket, oversized);
  const reply = socket.last('error') as Extract<ServerMsg, { t: 'error' }>;
  assert.match(reply.message, /too large/);
  assert.equal(socket.of('session_established').length, 0);
  // Retry with a well-formed message still works: no poisoned state.
  rt.handleMessage(socket, { t: 'session_establish' });
  assert.equal(socket.of('session_established').length, 1);
});

// --- lifecycle: disconnect, expiry ---

test('a disconnected session stays resumeable and rebinds the new socket', () => {
  const clock = new FakeClock();
  const rt = runtime(clock);
  const first = new FakeSocket();
  rt.handleMessage(first, { t: 'session_establish' });
  const { playerId, credential } = first.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  rt.disconnect(first);
  const second = new FakeSocket();
  rt.handleMessage(second, { t: 'session_resume', credential });
  const resumed = second.last('session_resumed') as Extract<ServerMsg, { t: 'session_resumed' }>;
  assert.equal(resumed.playerId, playerId);
  // Socket replacement, not duplication: the resumed session is the same one.
  assert.equal(second.of('session_established').length, 0);
});

test('an expired credential yields a distinct identity error and cannot be reused', () => {
  const clock = new FakeClock();
  const lifetime = 60_000;
  const rt = runtime(clock, { sessionLifetimeMs: lifetime });
  const socket = new FakeSocket();
  rt.handleMessage(socket, { t: 'session_establish' });
  const { credential } = socket.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
  clock.advance(lifetime + 1);
  const reconnector = new FakeSocket();
  rt.handleMessage(reconnector, { t: 'session_resume', credential });
  const reply = reconnector.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>;
  assert.equal(reply.reason, 'session_expired');
  // Expired credentials cannot be resurrected by another resume either.
  rt.handleMessage(reconnector, { t: 'session_resume', credential });
  const again = reconnector.of('identity_error').at(-1) as Extract<ServerMsg, { t: 'identity_error' }>;
  assert.equal(again.reason, 'session_expired');
});

test('expiry is scoped per session and leaves other sessions untouched', () => {
  const clock = new FakeClock();
  const lifetime = 60_000;
  const rt = runtime(clock, { sessionLifetimeMs: lifetime });
  const early = new FakeSocket();
  rt.handleMessage(early, { t: 'session_establish' });
  clock.advance(lifetime / 2);
  const late = new FakeSocket();
  rt.handleMessage(late, { t: 'session_establish' });
  const earlyCred = (early.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>).credential;
  const lateCred = (late.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>).credential;
  clock.advance(lifetime / 2 + 1);
  const probe = new FakeSocket();
  rt.handleMessage(probe, { t: 'session_resume', credential: earlyCred });
  assert.equal((probe.last('identity_error') as Extract<ServerMsg, { t: 'identity_error' }>).reason, 'session_expired');
  rt.handleMessage(probe, { t: 'session_resume', credential: lateCred });
  assert.equal(probe.of('session_resumed').length, 1);
});

// --- registry seam: establish/resume without a runtime ---

test('registry establishes one session per connection and resumes it elsewhere', () => {
  const clock = new FakeClock();
  let counter = 0;
  const registry = new PlayerSessionRegistry({
    clock,
    newPlayerId: () => `player-${++counter}`,
    newCredential: () => `cred-${counter}-v${++counter}`,
    sessionLifetimeMs: 60_000
  });
  const a = new FakeSocket();
  const established = registry.establish(a, null);
  assert.equal(established.playerId, 'player-1');
  const retried = registry.establish(a, null);
  assert.equal(retried.playerId, 'player-1');
  assert.equal(retried.credential, established.credential);
  const b = new FakeSocket();
  const resumed = registry.resume(b, established.credential);
  assert.ok(resumed.ok);
  assert.equal(resumed.session.playerId, 'player-1');
  const stranger = registry.resume(new FakeSocket(), 'cred-unknown-v000');
  assert.equal(stranger.ok, false);
  if (!stranger.ok) assert.equal(stranger.reason, 'invalid_credential');
});

// --- identity does not disturb the existing room flow ---

test('establishing a session does not seat the socket in any room', () => {
  const rt = runtime(new FakeClock());
  const socket = new FakeSocket();
  rt.handleMessage(socket, { t: 'session_establish' });
  rt.handleMessage(socket, { t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
  const reply = socket.last('error') as Extract<ServerMsg, { t: 'error' }>;
  assert.match(reply.message, /not seated/);
});
