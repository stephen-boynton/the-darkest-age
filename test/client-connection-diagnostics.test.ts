/**
 * Client diagnostics integration (LAN playtest ticket 05): the connection
 * client surfaces a classified failure when the transport cannot be
 * established, sends nothing before the transport opens, and so a retry after
 * correcting the address cannot duplicate an identity or a seat.
 *
 * Socket-like fakes and deterministic fixtures only — no sleeping, no real
 * network, no credentials or LAN addresses beyond fixture strings.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConnectionClient, CREDENTIAL_KEY, type ConnectionEvent } from '../src/client/connection-client.js';
import type { ClientSocket } from '../src/client/socket-channel.js';
import type { ConnectionFailureKind, HttpProbeResult } from '../src/client/connection-diagnostics.js';

class FakeSocket implements ClientSocket {
  onopen: ((ev?: unknown) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev?: unknown) => void) | null = null;
  readonly sent: string[] = [];
  send(data: string): void { this.sent.push(data); }
  close(): void {}
}

function harness(probeResult: HttpProbeResult) {
  const sockets: FakeSocket[] = [];
  const events: ConnectionEvent[] = [];
  const storage = new Map<string, string>();
  const client = new ConnectionClient({
    serverUrl: 'ws://fixture-host:8787',
    socketFactory: () => { const s = new FakeSocket(); sockets.push(s); return s; },
    clock: { schedule: () => undefined },
    storage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v), removeItem: k => void storage.delete(k) },
    displayName: () => 'Ann',
    httpProbe: async () => probeResult,
    onEvent: event => events.push(event)
  });
  const unreachable = async (): Promise<ConnectionFailureKind> => {
    client.connect();
    sockets[0]!.onclose?.();
    await new Promise(resolve => setImmediate(resolve));
    const failure = events.find((e): e is Extract<ConnectionEvent, { kind: 'unreachable' }> => e.kind === 'unreachable');
    assert.ok(failure, 'a classified failure was reported');
    assert.match(failure.message, /fixture-host:8787/);
    return failure.failure;
  };
  return { client, sockets, events, storage, unreachable };
}

test('socket closes before opening and the server is unreachable', async () => {
  const h = harness({ reachable: false, gameHealth: false });
  assert.equal(await h.unreachable(), 'server-unavailable');
  // Nothing was sent: the session handshake only goes out once the socket opens.
  assert.deepEqual(h.sockets[0]!.sent, []);
  assert.equal(h.storage.get(CREDENTIAL_KEY), undefined);
});

test('HTTP answers but is not the game server', async () => {
  assert.equal(await harness({ reachable: true, gameHealth: false }).unreachable(), 'http-page-unavailable');
});

test('game page up but WebSocket handshake fails', async () => {
  assert.equal(await harness({ reachable: true, gameHealth: true }).unreachable(), 'ws-endpoint-unavailable');
});

test('a retry after correcting the address establishes exactly once', async () => {
  const failed = harness({ reachable: false, gameHealth: false });
  await failed.unreachable();
  const fixed = harness({ reachable: true, gameHealth: true });
  fixed.client.connect();
  fixed.sockets[0]!.onopen?.();
  assert.deepEqual(fixed.sockets[0]!.sent.map(data => JSON.parse(data) as unknown), [{ t: 'session_establish', displayName: 'Ann' }]);
  // The failed attempt sent nothing, so no second identity could be minted.
  assert.deepEqual(failed.sockets[0]!.sent, []);
});
