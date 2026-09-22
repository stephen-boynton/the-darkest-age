// Ticket 01: browser-side player session client. Retains the opaque session
// credential for the current client lifetime only, continues after successful
// establishment/resume, and returns to identity setup after an identity or
// session failure.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PlayerSessionClient, type PlayerSessionState } from '../src/client/player-session-client.js';
import type { ClientSocket } from '../src/client/battle-client.js';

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

interface Harness {
  sockets: FakeSocket[];
  states: PlayerSessionState[];
  client: PlayerSessionClient;
  /** Resolves when the client's latest state passes the predicate. */
  waitFor(predicate: (state: PlayerSessionState) => boolean): Promise<void>;
}

function harness(): Harness {
  const sockets: FakeSocket[] = [];
  const states: PlayerSessionState[] = [];
  let pending: ((state: PlayerSessionState) => void) | null = null;
  const client = new PlayerSessionClient({
    serverUrl: 'ws://localhost:8787',
    socketFactory: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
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
  return { sockets, states, client, waitFor };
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
