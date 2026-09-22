// Ticket 01, rewired in design-sweep ticket 02 onto the shared SocketChannel.
// Scoped to what's unique to PlayerSessionClient — handshake selection
// (session_establish vs session_resume) and routing server messages into
// PlayerSessionState. Parse-failure handling and close-before-heard failure
// classification are common channel plumbing, covered once in
// test/socket-channel.test.ts. Same FakeSocket/FakeClock/waitFor harness
// pattern as test/battle-client.test.ts and test/socket-channel.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PlayerSessionClient, type PlayerSessionState } from '../src/client/player-session-client.js';
import type { ClientSocket } from '../src/client/socket-channel.js';

class FakeSocket implements ClientSocket {
  onopen: ((ev?: unknown) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev?: unknown) => void) | null = null;
  readonly sent: string[] = [];
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
  closed = false;
}

class FakeClock {
  readonly timers: Array<{ delay: number; fn: () => void }> = [];
  schedule(fn: () => void, delay: number): void {
    const entry = { delay, fn: () => { this.timers.splice(this.timers.indexOf(entry), 1); fn(); } };
    this.timers.push(entry);
  }
}

interface Harness {
  sockets: FakeSocket[];
  states: PlayerSessionState[];
  client: PlayerSessionClient;
  clock: FakeClock;
  /** Resolves when the client's latest state passes the predicate. */
  waitFor(predicate: (state: PlayerSessionState) => boolean): Promise<void>;
  /** Drains the pending reconnect timer deterministically and opens the resulting socket. */
  reconnect(): FakeSocket;
}

function harness(): Harness {
  const sockets: FakeSocket[] = [];
  const states: PlayerSessionState[] = [];
  const clock = new FakeClock();
  let pending: ((state: PlayerSessionState) => void) | null = null;
  const client = new PlayerSessionClient({
    serverUrl: 'ws://localhost:8787',
    socketFactory: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    clock,
    onStateChange: state => {
      states.push(state);
      pending?.(state);
    }
  });
  const waitFor = (predicate: (state: PlayerSessionState) => boolean) =>
    new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`timed out waiting; states: ${JSON.stringify(states)}`)), 1000);
      pending = state => {
        if (!predicate(state)) return;
        pending = null;
        clearTimeout(timeout);
        resolve();
      };
      if (states.length > 0) pending(states.at(-1)!);
    });
  return {
    sockets,
    states,
    client,
    clock,
    waitFor,
    reconnect(): FakeSocket {
      for (const timer of [...clock.timers]) timer.fn();
      const socket = sockets[sockets.length - 1]!;
      socket.onopen?.();
      return socket;
    }
  };
}

test('establish sends session_establish and retains the credential in memory', async () => {
  const h = harness();
  h.client.establish();
  assert.equal(h.sockets.length, 1);
  h.sockets[0]!.onopen?.();
  assert.deepEqual(JSON.parse(h.sockets[0]!.sent[0]!), { t: 'session_establish' });
  h.sockets[0]!.onmessage?.({ data: JSON.stringify({ t: 'session_established', playerId: 'player-1', credential: 'cred-1' }) });
  await h.waitFor(s => s.status === 'established');
  assert.equal(h.client.currentPlayerId(), 'player-1');
  // Retained for the current client lifetime (memory, not storage).
  assert.equal(h.client.hasCredential(), true);
});

test('a returning client with a retained credential resumes instead of re-establishing', async () => {
  const h = harness();
  h.client.establish();
  h.sockets[0]!.onopen?.();
  h.sockets[0]!.onmessage?.({ data: JSON.stringify({ t: 'session_established', playerId: 'player-1', credential: 'cred-1' }) });
  await h.waitFor(s => s.status === 'established');

  // Connection drops (same client lifetime): the next connect resumes.
  h.sockets[0]!.onclose?.();
  h.client.connect();
  h.sockets[1]!.onopen?.();
  assert.deepEqual(JSON.parse(h.sockets[1]!.sent[0]!), { t: 'session_resume', credential: 'cred-1' });
  h.sockets[1]!.onmessage?.({ data: JSON.stringify({ t: 'session_resumed', playerId: 'player-1' }) });
  await h.waitFor(s => s.status === 'established' && s.playerId === 'player-1');
  // Resume did not mint a second identity.
  assert.equal(h.client.currentPlayerId(), 'player-1');
});

test('an identity or session failure returns the client to identity setup', async () => {
  const h = harness();
  h.client.establish();
  h.sockets[0]!.onopen?.();
  h.sockets[0]!.onmessage?.({ data: JSON.stringify({ t: 'session_established', playerId: 'player-1', credential: 'cred-1' }) });
  await h.waitFor(s => s.status === 'established');

  h.sockets[0]!.onclose?.();
  h.client.connect();
  h.sockets[1]!.onopen?.();
  h.sockets[1]!.onmessage?.({ data: JSON.stringify({ t: 'identity_error', reason: 'session_expired', message: 'session expired' }) });
  await h.waitFor(s => s.status === 'identity-error');
  assert.equal((h.states.at(-1) as Extract<PlayerSessionState, { status: 'identity-error' }>).reason, 'session_expired');
  // The dead credential is dropped: the client is back to identity setup.
  assert.equal(h.client.hasCredential(), false);
  // A fresh establish after failure starts over cleanly.
  h.client.establish();
  h.sockets[2]!.onopen?.();
  assert.deepEqual(JSON.parse(h.sockets[2]!.sent[0]!), { t: 'session_establish' });
});

test('a first-connect identity failure also lands in identity setup without a credential', async () => {
  const h = harness();
  h.client.establish();
  h.sockets[0]!.onopen?.();
  h.sockets[0]!.onmessage?.({ data: JSON.stringify({ t: 'identity_error', reason: 'invalid_message', message: 'invalid' }) });
  await h.waitFor(s => s.status === 'identity-error');
  assert.equal(h.client.hasCredential(), false);
});

test('an identity failure caused by termination also presents the establishment recovery path', async () => {
  const h = harness();
  h.client.establish();
  h.sockets[0]!.onopen?.();
  h.sockets[0]!.onmessage?.({ data: JSON.stringify({ t: 'identity_error', reason: 'session_terminated', message: 'session terminated' }) });
  await h.waitFor(s => s.status === 'identity-error');
  const failed = h.states.at(-1) as Extract<PlayerSessionState, { status: 'identity-error' }>;
  assert.equal(failed.reason, 'session_terminated');
  assert.equal(failed.recovery, 'establish');
  assert.equal(h.client.hasCredential(), false);
});

test('an unexpected server message during setup does not establish a session', async () => {
  const h = harness();
  h.client.establish();
  h.sockets[0]!.onopen?.();
  h.sockets[0]!.onmessage?.({ data: JSON.stringify({ t: 'error', message: 'message too large' }) });
  await h.waitFor(s => s.status === 'identity-error');
  assert.equal(h.client.hasCredential(), false);
});

// --- reconnect (design-sweep ticket 02: previously untested since the
// behavior didn't exist — a session-socket close used to report
// connection-failed and stop) ---

test('a socket close before establishment schedules capped backoff and retries session_establish', async () => {
  const h = harness();
  h.client.establish();
  h.sockets[0]!.onopen?.();
  assert.deepEqual(JSON.parse(h.sockets[0]!.sent[0]!), { t: 'session_establish' });

  h.sockets[0]!.onclose?.();
  assert.deepEqual(h.clock.timers.map(t => t.delay), [500]);
  const retry = h.reconnect();
  // Same handshake re-sent on the reconnect open: still no credential yet.
  assert.deepEqual(JSON.parse(retry.sent[0]!), { t: 'session_establish' });
  retry.onmessage?.({ data: JSON.stringify({ t: 'session_established', playerId: 'player-1', credential: 'cred-1' }) });
  await h.waitFor(s => s.status === 'established');
  assert.equal(h.client.currentPlayerId(), 'player-1');
});

test('a socket close after establishment retries with session_resume and recovers within the backoff window', async () => {
  const h = harness();
  h.client.establish();
  h.sockets[0]!.onopen?.();
  h.sockets[0]!.onmessage?.({ data: JSON.stringify({ t: 'session_established', playerId: 'player-1', credential: 'cred-1' }) });
  await h.waitFor(s => s.status === 'established');

  h.sockets[0]!.onclose?.();
  assert.deepEqual(h.clock.timers.map(t => t.delay), [500]);
  const retry = h.reconnect();
  // The retained credential drives a resume, not a fresh establish.
  assert.deepEqual(JSON.parse(retry.sent[0]!), { t: 'session_resume', credential: 'cred-1' });
  retry.onmessage?.({ data: JSON.stringify({ t: 'session_resumed', playerId: 'player-1' }) });
  await h.waitFor(s => s.status === 'established' && s.playerId === 'player-1');
  assert.equal(h.client.currentPlayerId(), 'player-1');
});

test('repeated closes back off exponentially, capped at the same ceiling as BattleClient', () => {
  const h = harness();
  h.client.establish();
  h.sockets[0]!.onopen?.();
  h.sockets[0]!.onclose?.();
  assert.deepEqual(h.clock.timers.map(t => t.delay), [500]);

  h.reconnect();
  h.sockets[1]!.onclose?.();
  assert.deepEqual(h.clock.timers.map(t => t.delay), [1000]);

  h.reconnect();
  h.sockets[2]!.onclose?.();
  assert.deepEqual(h.clock.timers.map(t => t.delay), [2000]);

  for (let i = 0; i < 5; i++) { h.reconnect(); h.sockets[h.sockets.length - 1]!.onclose?.(); }
  assert.ok(Math.max(...h.clock.timers.map(t => t.delay)) <= 8000);
});
