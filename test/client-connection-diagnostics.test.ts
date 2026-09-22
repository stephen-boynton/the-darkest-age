/**
 * Client diagnostics integration (LAN playtest ticket 05): both the player
 * session client and the battle client surface a classified connection
 * failure when the transport cannot be established, send no room or battle
 * mutations before transport readiness, and leave session/room state
 * untouched so a retry after correcting the address cannot duplicate seats.
 *
 * Socket-like fakes and deterministic fixtures only — no sleeping, no real
 * network, no credentials or LAN addresses beyond fixture strings.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PlayerSessionClient, type PlayerSessionState } from '../src/client/player-session-client.js';
import { BattleClient, TOKEN_KEY_PREFIX, type BattleClientState, type BattleClientOptions, type ClientSocket, type TokenStorage } from '../src/client/battle-client.js';
import type { HttpProbeResult } from '../src/client/connection-diagnostics.js';

class FakeSocket implements ClientSocket {
  onopen: ((ev?: unknown) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev?: unknown) => void) | null = null;
  readonly sent: string[] = [];
  closed = false;
  send(data: string): void { this.sent.push(data); }
  close(): void { this.closed = true; }
}

class FakeStorage implements TokenStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null { return this.map.get(key) ?? null; }
  setItem(key: string, value: string): void { this.map.set(key, value); }
}

const probe = (result: HttpProbeResult) => async (): Promise<HttpProbeResult> => result;

// --- PlayerSessionClient ---

interface SessionHarness {
  sockets: FakeSocket[];
  states: PlayerSessionState[];
  client: PlayerSessionClient;
  waitFor(predicate: (state: PlayerSessionState) => boolean): Promise<void>;
}

function sessionHarness(probeResult: Promise<HttpProbeResult>): SessionHarness {
  const sockets: FakeSocket[] = [];
  const states: PlayerSessionState[] = [];
  let pending: ((state: PlayerSessionState) => void) | null = null;
  const client = new PlayerSessionClient({
    serverUrl: 'ws://fixture-host:8787',
    socketFactory: () => { const s = new FakeSocket(); sockets.push(s); return s; },
    httpProbe: () => probeResult,
    onStateChange: state => { states.push(state); pending?.(state); }
  });
  const waitFor = (p: (state: PlayerSessionState) => boolean) =>
    new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`timed out; states: ${JSON.stringify(states)}`)), 1000);
      pending = state => { if (!p(state)) return; pending = null; clearTimeout(timeout); resolve(); };
      if (states.length > 0) pending(states.at(-1)!);
    });
  return { sockets, states, client, waitFor };
}

test('session client: socket closes before opening and the server is unreachable', async () => {
  const h = sessionHarness(Promise.resolve({ reachable: false, gameHealth: false }));
  h.client.establish();
  h.sockets[0]!.onclose?.();
  await h.waitFor(s => s.status === 'connection-failed');
  const failed = h.states.at(-1) as Extract<PlayerSessionState, { status: 'connection-failed' }>;
  assert.equal(failed.kind, 'server-unavailable');
  assert.match(failed.message, /fixture-host:8787/);
  // No mutation was sent: session_establish only fires after onopen.
  assert.deepEqual(h.sockets[0]!.sent, []);
  // Session state untouched: no credential was ever minted or held.
  assert.equal(h.client.hasCredential(), false);
  assert.equal(h.client.currentPlayerId(), null);
});

test('session client: HTTP answers but is not the game server', async () => {
  const h = sessionHarness(Promise.resolve({ reachable: true, gameHealth: false }));
  h.client.establish();
  h.sockets[0]!.onclose?.();
  await h.waitFor(s => s.status === 'connection-failed');
  assert.equal((h.states.at(-1) as Extract<PlayerSessionState, { status: 'connection-failed' }>).kind, 'http-page-unavailable');
});

test('session client: game page up but WebSocket handshake fails', async () => {
  const h = sessionHarness(Promise.resolve({ reachable: true, gameHealth: true }));
  h.client.establish();
  h.sockets[0]!.onclose?.();
  await h.waitFor(s => s.status === 'connection-failed');
  assert.equal((h.states.at(-1) as Extract<PlayerSessionState, { status: 'connection-failed' }>).kind, 'ws-endpoint-unavailable');
});

test('session client: retry after correcting the address does not duplicate identity', async () => {
  // First attempt: unreachable server, nothing sent, nothing minted.
  const h = sessionHarness(Promise.resolve({ reachable: false, gameHealth: false }));
  h.client.establish();
  h.sockets[0]!.onclose?.();
  await h.waitFor(s => s.status === 'connection-failed');

  // The address is corrected (probe now reaches a real game server).
  const states2: PlayerSessionState[] = [];
  const sockets: FakeSocket[] = [];
  const client2 = new PlayerSessionClient({
    serverUrl: 'ws://fixture-host:8787',
    socketFactory: () => { const s = new FakeSocket(); sockets.push(s); return s; },
    httpProbe: probe({ reachable: true, gameHealth: true }),
    onStateChange: s => states2.push(s)
  });
  client2.establish();
  sockets[0]!.onopen?.();
  assert.deepEqual(JSON.parse(sockets[0]!.sent[0]!), { t: 'session_establish' });
  sockets[0]!.onmessage?.({ data: JSON.stringify({ t: 'session_established', playerId: 'player-1', credential: 'cred-1' }) });
  assert.equal(client2.currentPlayerId(), 'player-1');
  // Exactly one establishment request ever left the client pair: the
  // failed attempt sent nothing, so no second identity could be minted.
  assert.deepEqual(h.sockets[0]!.sent, []);
});

test('session client: server-side identity rejection lands in identity setup, not connection diagnostics', async () => {
  const h = sessionHarness(Promise.resolve({ reachable: true, gameHealth: true }));
  h.client.establish();
  h.sockets[0]!.onopen?.();
  h.sockets[0]!.onmessage?.({ data: JSON.stringify({ t: 'identity_error', reason: 'session_terminated', message: 'session terminated' }) });
  await h.waitFor(s => s.status === 'identity-error');
  const failed = h.states.at(-1) as Extract<PlayerSessionState, { status: 'identity-error' }>;
  assert.equal(failed.recovery, 'establish');
  assert.equal(h.client.hasCredential(), false);
});

// --- BattleClient ---

interface BattleHarness {
  options: BattleClientOptions;
  sockets: FakeSocket[];
  states: BattleClientState[];
  scheduledDelays: number[];
  storage: FakeStorage;
  probes: HttpProbeResult[];
  setProbe(r: HttpProbeResult): void;
  /** Fires every pending reconnect callback (deterministic clock). */
  fireScheduled(): void;
}

function battleHarness(): BattleHarness {
  const sockets: FakeSocket[] = [];
  const states: BattleClientState[] = [];
  const scheduledDelays: number[] = [];
  const pendingCallbacks: (() => void)[] = [];
  const storage = new FakeStorage();
  const probes: HttpProbeResult[] = [{ reachable: false, gameHealth: false }];
  const options: BattleClientOptions = {
    config: { serverUrl: 'ws://fixture-host:8787', roomId: 'testroom1', mode: 'pve' },
    storage,
    clock: {
      schedule: (fn, delayMs) => { scheduledDelays.push(delayMs); pendingCallbacks.push(fn); }
    },
    socketFactory: () => { const s = new FakeSocket(); sockets.push(s); return s; },
    httpProbe: () => Promise.resolve(probes[probes.length - 1]!),
    credential: () => null,
    onStateChange: s => states.push(s)
  };
  return {
    options,
    sockets,
    states,
    scheduledDelays,
    storage,
    probes,
    setProbe: r => { probes.push(r); },
    fireScheduled: () => { while (pendingCallbacks.length > 0) pendingCallbacks.shift()!(); }
  };
}

/** Resolves with the first state matching the predicate (probes the state array, not timers). */
function waitForState<T extends BattleClientState>(h: BattleHarness, p: (s: BattleClientState) => boolean): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let attempts = 0;
    const check = () => {
      const found = h.states.find(p);
      if (found) return resolve(found as T);
      if (++attempts > 2000) return reject(new Error(`timed out; states: ${JSON.stringify(h.states)}`));
      setTimeout(check, 0);
    };
    check();
  });
}

test('battle client: endpoint failure surfaces a diagnostic and sends no join', async () => {
  const h = battleHarness();
  const client = new BattleClient(h.options);
  client.connect();
  h.sockets[0]!.onclose?.(); // socket never opened
  assert.equal(h.sockets[0]!.sent.length, 0, 'no room mutation before transport readiness');
  const unreachable = await waitForState<Extract<BattleClientState, { status: 'unreachable' }>>(h, s => s.status === 'unreachable');
  assert.equal(unreachable.kind, 'server-unavailable');
  assert.match(unreachable.message, /fixture-host:8787/);
  // Reconnect backoff continues so correcting the address recovers.
  assert.equal(h.scheduledDelays.length, 1);
  // Room state untouched: no seat token was issued or stored.
  assert.equal(h.storage.getItem(TOKEN_KEY_PREFIX + 'testroom1'), null);
});

test('battle client: retry after correcting the address joins exactly once with no duplicate seat', async () => {
  const h = battleHarness();
  const client = new BattleClient(h.options);
  client.connect();
  h.sockets[0]!.onclose?.(); // first endpoint unreachable, nothing sent
  await waitForState(h, s => s.status === 'unreachable');
  assert.deepEqual(h.sockets[0]!.sent, [], 'failed attempt sent no room mutation');

  // The player corrects the address (probe now reaches a game server) and
  // the scheduled retry fires through the same client.
  h.setProbe({ reachable: true, gameHealth: true });
  h.fireScheduled();
  const retry = h.sockets[1]!;
  retry.onopen?.();
  retry.onmessage?.({ data: JSON.stringify({ t: 'joined', you: 0, token: 'seat-token-1' }) });
  assert.equal((h.states.at(-1) as Extract<BattleClientState, { status: 'joined' }>).seat, 0);
  // Exactly one join request ever left: the failed attempt sent nothing.
  assert.equal(retry.sent.filter(m => m.includes('"join"')).length, 1);
  assert.equal(h.storage.getItem(TOKEN_KEY_PREFIX + 'testroom1'), 'seat-token-1');
});

test('battle client: application-level room rejection is reported without touching battle state', async () => {
  const h = battleHarness();
  const client = new BattleClient(h.options);
  client.connect();
  h.sockets[0]!.onopen?.();
  h.sockets[0]!.onmessage?.({ data: JSON.stringify({ t: 'identity_error', reason: 'credential_rejected', message: 'credential rejected' }) });
  const errored = h.states.at(-1) as Extract<BattleClientState, { status: 'error' }>;
  // Application-level rejection is a classified diagnostic (ticket 05).
  assert.match(errored.message, /server refused the connection: credential rejected/);
  // No intent was ever sent — there was no active battle state to mutate.
  assert.equal(h.sockets[0]!.sent.some(m => m.includes('"intent"')), false);
  assert.equal(h.storage.getItem(TOKEN_KEY_PREFIX + 'testroom1'), null);
});