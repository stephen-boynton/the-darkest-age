// The merged connection client over fake sockets: one connection carries the
// Player session and all lobby and battle traffic. Every collaborator
// (sockets, timers, storage, HTTP probe) is injected.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { ConnectionClient, CREDENTIAL_KEY, deriveServerUrl, type ConnectionEvent } from '../src/client/connection-client.js';
import type { ClientSocket } from '../src/client/socket-channel.js';
import type { HttpProbeResult } from '../src/client/connection-diagnostics.js';
import type { ServerMsg } from '../src/net/protocol.js';

class FakeSocket implements ClientSocket {
  onopen: ((ev?: unknown) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev?: unknown) => void) | null = null;
  readonly sent: Array<Record<string, unknown>> = [];
  closed = false;
  constructor(readonly url: string) {}
  send(data: string): void { this.sent.push(JSON.parse(data) as Record<string, unknown>); }
  close(): void { this.closed = true; }
  receive(message: ServerMsg): void { this.onmessage?.({ data: JSON.stringify(message) }); }
}

class FakeStorage {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null { return this.map.get(key) ?? null; }
  setItem(key: string, value: string): void { this.map.set(key, value); }
  removeItem(key: string): void { this.map.delete(key); }
}

class FakeClock {
  readonly timers: Array<{ delay: number; fn: () => void }> = [];
  schedule(fn: () => void, delay: number): void { this.timers.push({ delay, fn }); }
  fireAll(): void { for (const timer of this.timers.splice(0)) timer.fn(); }
}

const CREDENTIAL = 'cred-0000000000000000000000';

function harness(options: { storedCredential?: string; name?: string; probe?: () => Promise<HttpProbeResult> } = {}) {
  const sockets: FakeSocket[] = [];
  const events: ConnectionEvent[] = [];
  const storage = new FakeStorage();
  if (options.storedCredential) storage.setItem(CREDENTIAL_KEY, options.storedCredential);
  const clock = new FakeClock();
  let name = options.name ?? 'Ann';
  const client = new ConnectionClient({
    serverUrl: 'ws://fixture-host:8787',
    socketFactory: url => { const socket = new FakeSocket(url); sockets.push(socket); return socket; },
    clock,
    storage,
    displayName: () => name,
    onEvent: event => events.push(event),
    ...(options.probe ? { httpProbe: options.probe } : {})
  });
  return {
    client, sockets, events, storage, clock,
    rename(next: string) { name = next; },
    /** Connects and opens the first socket. */
    open(): FakeSocket {
      client.connect();
      const socket = sockets.at(-1)!;
      socket.onopen?.();
      return socket;
    },
    messages(): ServerMsg[] {
      return events.flatMap(event => (event.kind === 'message' ? [event.message] : []));
    }
  };
}

test('with no stored credential it establishes a session with the display name and stores the credential', () => {
  const h = harness();
  const socket = h.open();
  assert.deepEqual(socket.sent, [{ t: 'session_establish', displayName: 'Ann' }]);
  assert.equal(socket.url, 'ws://fixture-host:8787');
  socket.receive({ t: 'session_established', playerId: 'p1', credential: CREDENTIAL });
  assert.equal(h.storage.getItem(CREDENTIAL_KEY), CREDENTIAL);
});

test('with a stored credential (a reload in the same tab) it resumes instead', () => {
  const h = harness({ storedCredential: CREDENTIAL });
  const socket = h.open();
  assert.deepEqual(socket.sent, [{ t: 'session_resume', credential: CREDENTIAL }]);
});

test('lobby and battle messages route to the caller in order, and lobby messages go out as sent', () => {
  const h = harness();
  const socket = h.open();
  const roomList: ServerMsg = { t: 'room_list', rooms: [] };
  socket.receive({ t: 'session_established', playerId: 'p1', credential: CREDENTIAL });
  socket.receive(roomList);
  assert.deepEqual(h.messages().map(m => m.t), ['session_established', 'room_list']);
  assert.equal(h.client.send({ t: 'create_room', mode: 'pvp' }), true);
  assert.deepEqual(socket.sent.at(-1), { t: 'create_room', mode: 'pvp' });
});

test('intents carry monotonically increasing sequence numbers across reconnects', () => {
  const h = harness();
  const first = h.open();
  h.client.submitIntent({ kind: 'END_TURN' });
  first.onclose?.();
  h.clock.fireAll();
  const second = h.sockets.at(-1)!;
  second.onopen?.();
  h.client.submitIntent({ kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 });
  assert.deepEqual(first.sent.at(-1), { t: 'intent', seq: 1, intent: { kind: 'END_TURN' } });
  assert.deepEqual(second.sent.at(-1), { t: 'intent', seq: 2, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 } });
});

test('nothing is sent while there is no live socket', () => {
  const h = harness();
  const socket = h.open();
  socket.onclose?.();
  assert.equal(h.client.send({ t: 'leave' }), false);
  assert.equal(h.client.submitIntent({ kind: 'END_TURN' }), false);
});

test('a dropped connection is reported, then reconnects with capped backoff and resumes the session', () => {
  const h = harness();
  const socket = h.open();
  socket.receive({ t: 'session_established', playerId: 'p1', credential: CREDENTIAL });
  socket.onclose?.();
  assert.equal(h.events.at(-1)!.kind, 'dropped');
  assert.equal(h.clock.timers[0]!.delay, 500);
  h.clock.fireAll();
  const next = h.sockets.at(-1)!;
  next.onclose?.();
  assert.equal(h.clock.timers[0]!.delay, 1000, 'backoff doubles while the outage lasts');
  h.clock.fireAll();
  const third = h.sockets.at(-1)!;
  third.onopen?.();
  assert.deepEqual(third.sent, [{ t: 'session_resume', credential: CREDENTIAL }]);
});

for (const reason of ['session_expired', 'session_terminated', 'invalid_credential', 'no_session'] as const) {
  test(`an identity failure (${reason}) drops the stored credential and establishes a fresh session`, () => {
    const h = harness({ storedCredential: CREDENTIAL });
    const socket = h.open();
    socket.receive({ t: 'identity_error', reason, message: 'gone' });
    assert.equal(h.storage.getItem(CREDENTIAL_KEY), null);
    assert.deepEqual(socket.sent.at(-1), { t: 'session_establish', displayName: 'Ann' });
    // The caller still hears of the failure, to explain it.
    assert.equal(h.messages().at(-1)!.t, 'identity_error');
    socket.receive({ t: 'session_established', playerId: 'p2', credential: 'cred-1111111111111111111111' });
    assert.equal(h.storage.getItem(CREDENTIAL_KEY), 'cred-1111111111111111111111');
  });
}

test('a stored credential the server calls malformed is dropped for a fresh session', () => {
  const h = harness({ storedCredential: 'corrupted' });
  const socket = h.open();
  socket.receive({ t: 'identity_error', reason: 'invalid_message', message: 'invalid credential shape' });
  assert.equal(h.storage.getItem(CREDENTIAL_KEY), null);
  assert.deepEqual(socket.sent.at(-1), { t: 'session_establish', displayName: 'Ann' });
});

test('a malformed-message error with no stored credential does not loop re-establishing', () => {
  const h = harness();
  const socket = h.open();
  socket.receive({ t: 'identity_error', reason: 'invalid_message', message: 'bad' });
  assert.equal(socket.sent.length, 1);
});

test('a name change starts a fresh session on a new connection with the new name', () => {
  const h = harness();
  const first = h.open();
  first.receive({ t: 'session_established', playerId: 'p1', credential: CREDENTIAL });
  h.rename('Bo');
  h.client.renewSession();
  assert.equal(h.storage.getItem(CREDENTIAL_KEY), null);
  assert.equal(first.closed, true);
  const second = h.sockets.at(-1)!;
  second.onopen?.();
  assert.deepEqual(second.sent, [{ t: 'session_establish', displayName: 'Bo' }]);
  // The old socket's late close is not a dropped connection.
  first.onclose?.();
  assert.ok(!h.events.some(event => event.kind === 'dropped'));
  second.receive({ t: 'session_established', playerId: 'p2', credential: 'cred-2222222222222222222222' });
  assert.equal(h.storage.getItem(CREDENTIAL_KEY), 'cred-2222222222222222222222');
});

test('an unreachable server surfaces the classified endpoint diagnostic once', async () => {
  const h = harness({ probe: async () => ({ reachable: false, gameHealth: false }) });
  h.client.connect();
  h.sockets[0]!.onclose?.();
  await new Promise(resolve => setImmediate(resolve));
  const unreachable = h.events.filter(event => event.kind === 'unreachable');
  assert.equal(unreachable.length, 1);
  assert.match((unreachable[0] as Extract<ConnectionEvent, { kind: 'unreachable' }>).message, /Could not reach the game server at fixture-host:8787/);
  h.client.stop();
});

test('deriveServerUrl defaults to the page origin with a protocol-matched scheme, and honours ?server=', () => {
  assert.equal(deriveServerUrl('', 'http://192.168.1.10:5173'), 'ws://192.168.1.10:5173/ws');
  assert.equal(deriveServerUrl('', 'https://games.example.com'), 'wss://games.example.com/ws');
  assert.equal(deriveServerUrl('?server=ws%3A%2F%2Fhost%3A8787', 'http://other:1'), 'ws://host:8787');
});

test('the client never imports rules or session implementations: no local simulation', () => {
  // A value import of resolve(), BattleSession, or other rules behaviour would
  // mean simulating the battle in the browser. Type-only imports are fine.
  for (const file of ['src/client/connection-client.ts', 'src/client/lobby-flow.ts', 'src/client/lobby-view.ts', 'src/client/main.ts']) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const imports = source.split('\n').filter(line => /^import\s(?!type)/.test(line))
      .flatMap(line => [...line.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1]!));
    for (const target of imports) {
      assert.ok(!/\/(rules|session)\//.test(target), `${file} must not import ${target}`);
    }
  }
});
