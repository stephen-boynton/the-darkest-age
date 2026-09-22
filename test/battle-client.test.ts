// Ticket 04: client connection and intent loop — tests at the client's public
// interfaces only (readClientConfig, BattleClient). All socket/time/storage
// collaborators are injected, so every assertion is deterministic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { readClientConfig, deriveServerUrl, BattleClient, TOKEN_KEY_PREFIX } from '../src/client/battle-client.js';
import type { BattleClientState } from '../src/client/battle-client.js';
import type { ServerMsg } from '../src/net/protocol.js';
import type { BattleView } from '../src/session/battle-session.js';

// --- fakes (no real browser required) ---

/** Outbound wire messages: server messages plus the client's join. */
type OutboundMsg = ServerMsg | { t: 'join'; roomId: string; mode: string; token?: string } | { t: 'intent'; seq: number; intent: unknown };

interface RecordedSocket {
  url: string;
  sent: OutboundMsg[];
  onmessage: ((ev: { data: string }) => void) | null;
  onclose: ((ev?: unknown) => void) | null;
  onopen: ((ev?: unknown) => void) | null;
  send(data: string): void;
  close(): void;
}

class FakeClock {
  private next = 0;
  readonly timers: Array<{ delay: number; fn: () => void }> = [];
  schedule(fn: () => void, delay: number): void {
    this.timers.push({ delay, fn: () => { this.timers.splice(this.timers.indexOf(entry), 1); fn(); } });
    const entry = this.timers[this.timers.length - 1]!;
    void this.next++;
  }
}

class FakeStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null { return this.map.get(key) ?? null; }
  setItem(key: string, value: string): void { this.map.set(key, value); }
}

interface Harness {
  client: BattleClient;
  states: BattleClientState[];
  sockets: RecordedSocket[];
  clock: FakeClock;
  storage: FakeStorage;
  /** Opens a fresh socket, draining any pending reconnect timer. */
  reconnect(): RecordedSocket;
}

function makeHarness(): Harness {
  const states: BattleClientState[] = [];
  const sockets: RecordedSocket[] = [];
  const clock = new FakeClock();
  const storage = new FakeStorage();
  const client = new BattleClient({
    config: { serverUrl: 'ws://test:8787', roomId: 'room-1', mode: 'pve' },
    storage,
    clock,
    socketFactory: url => {
      const socket: RecordedSocket = {
        url,
        sent: [],
        onmessage: null,
        onclose: null,
        onopen: null,
        send(data) { this.sent.push(JSON.parse(data) as OutboundMsg); },
        close() { /* replacement close is a server-side concern */ }
      };
      sockets.push(socket);
      return socket;
    },
    onStateChange: state => states.push(state),
    credential: () => 'cred-0000000000000000000000'
  });
  return {
    client,
    states,
    sockets,
    clock,
    storage,
    reconnect(): RecordedSocket {
      // Drains the pending reconnect timer deterministically, if one exists.
      for (const timer of [...clock.timers]) timer.fn();
      const socket = sockets[sockets.length - 1]!;
      socket.onopen?.(null);
      return socket;
    }
  };
}

function receive(socket: RecordedSocket, message: ServerMsg): void {
  socket.onmessage?.({ data: JSON.stringify(message) });
}

function intents(socket: RecordedSocket): Array<Extract<OutboundMsg, { t: 'intent' }>> {
  return socket.sent.filter((m): m is Extract<OutboundMsg, { t: 'intent' }> => m.t === 'intent');
}

/** Outbound join messages. */
function joins(socket: RecordedSocket): Array<Extract<OutboundMsg, { t: 'join' }>> {
  return socket.sent.filter((m): m is Extract<OutboundMsg, { t: 'join' }> => m.t === 'join');
}

function lastState(h: Harness): BattleClientState {
  assert.ok(h.states.length > 0, 'client must have reported state');
  return h.states[h.states.length - 1]!;
}

// --- 1. URL configuration ---

test('readClientConfig parses room, mode, and server URL from the query string', () => {
  const config = readClientConfig('?server=ws%3A%2F%2Fexample%3A9000&room=demo-1&mode=coop', 'http://localhost:5173');
  assert.deepEqual(config, { serverUrl: 'ws://example:9000', roomId: 'demo-1', mode: 'coop' });
});

test('deriveServerUrl defaults to the page origin with a protocol-matched scheme', () => {
  assert.equal(deriveServerUrl('?room=demo-1&mode=coop', 'http://192.168.1.10:5173'), 'ws://192.168.1.10:5173');
  assert.equal(deriveServerUrl('?room=demo-1&mode=coop', 'https://games.example.com'), 'wss://games.example.com');
  assert.equal(deriveServerUrl('', 'http://localhost:5173'), 'ws://localhost:5173');
});

test('deriveServerUrl honours the documented ?server override verbatim', () => {
  assert.equal(deriveServerUrl('?server=ws%3A%2F%2Fhost%3A8787&room=x&mode=pve', 'http://other:1'), 'ws://host:8787');
  assert.equal(deriveServerUrl('?server=wss%3A%2F%2Fhost%3A8787', 'https://other:5173'), 'wss://host:8787');
});

test('readClientConfig rejects an invalid mode or missing room', () => {
  assert.throws(() => readClientConfig('?room=r&mode=solo', 'http://localhost:5173'), /mode/);
  assert.throws(() => readClientConfig('?mode=pve', 'http://localhost:5173'), /room/);
});

test('readClientConfig rejects room ids that violate the protocol pattern', () => {
  assert.throws(() => readClientConfig('?room=this%20room%20is%20far%20too%20long%20for%20the%20wire&mode=pve', 'http://localhost:5173'), /room/);
});

test('a fresh client connects to the configured room without a token', () => {
  const h = makeHarness();
  h.client.connect();
  assert.equal(h.sockets.length, 1);
  assert.match(h.sockets[0]!.url, /^ws:\/\/test:8787/);
  h.sockets[0]!.onopen?.(null);
  receive(h.sockets[0]!, { t: 'joined', roomId: 'room-1', you: 0, token: 'tok-abc' });
  const state = lastState(h);
  assert.equal(state.status, 'joined');
  assert.equal(state.seat, 0);
});

// --- 2. token persistence per room ---

test('the received seat token is persisted per room and sent on reconnect join', () => {
  const h = makeHarness();
  h.client.connect();
  const first = h.sockets[0]!;
  first.onopen?.(null);
  receive(first, { t: 'joined', roomId: 'room-1', you: 0, token: 'tok-abc' });
  assert.equal(h.storage.getItem(`${TOKEN_KEY_PREFIX}room-1`), 'tok-abc');

  first.onclose?.({ code: 1006 });
  const again = h.reconnect();
  // The reconnect join itself must carry the persisted seat token.
  const reconnectJoins = joins(again);
  assert.deepEqual(reconnectJoins, [{ t: 'join', roomId: 'room-1', mode: 'pve', token: 'tok-abc', credential: 'cred-0000000000000000000000' }]);
  receive(again, { t: 'joined', roomId: 'room-1', you: 0, token: 'tok-abc' });
  assert.equal(lastState(h).status, 'joined');
});

test('a token persisted for another room is not reused for this room', () => {
  const h = makeHarness();
  h.storage.setItem(`${TOKEN_KEY_PREFIX}room-2`, 'tok-other');
  h.client.connect();
  h.sockets[0]!.onopen?.(null);
  // With no token for room-1 the fresh join must be token-less.
  const join = joins(h.sockets[0]!)[0];
  assert.ok(join, 'client must send a join message on open');
  assert.equal(join.token, undefined);
  receive(h.sockets[0]!, { t: 'joined', roomId: 'room-1', you: 0, token: 'tok-new' });
  assert.equal(h.storage.getItem(`${TOKEN_KEY_PREFIX}room-1`), 'tok-new');
});

// --- 3. message routing without local simulation ---

test('joined, waiting, update, rejected, and error route into client state', () => {
  const h = makeHarness();
  h.client.connect();
  const socket = h.sockets[0]!;
  socket.onopen?.(null);

  receive(socket, { t: 'waiting', seatsFilled: 1, seatsNeeded: 2 });
  const waiting = lastState(h);
  assert.equal(waiting.status, 'waiting');
  assert.deepEqual(waiting.seats, { filled: 1, needed: 2 });

  receive(socket, { t: 'joined', roomId: 'room-1', you: 0, token: 'tok-1' });
  assert.equal(lastState(h).status, 'joined');

  const view: BattleView = { phase: 'MAIN', turnNumber: 1, activeIndex: 0, winnerTeam: null, synergySlots: [null, null], combatants: [] };
  receive(socket, { t: 'update', events: [], view, validActions: [], ackSeq: null, turnMsRemaining: 45000 });
  const active = lastState(h);
  assert.equal(active.status, 'active');
  // The client stores the server's authoritative view as-is, never a locally
  // re-derived battle state (identity is proven in the boundary test above).
  assert.deepEqual((active as { view: unknown }).view, view);

  receive(socket, { t: 'rejected', seq: 1, reason: 'invalid_card_index' });
  assert.equal(lastState(h).status, 'active');
  assert.equal((lastState(h) as { lastRejection: unknown }).lastRejection, 'invalid_card_index');

  receive(socket, { t: 'error', message: 'boom' });
  const errorState = lastState(h);
  assert.equal(errorState.status, 'error');
  assert.equal(errorState.message, 'boom');
});

test('the client never imports the rules resolver or session implementation: no local simulation', () => {
  // Static boundary check over the client source: a value import of resolve()
  // or BattleSession would mean simulating the battle in the browser. Type-only
  // imports are excluded: the client consumes types (Intent, BattleView) only.
  const files = ['src/client/battle-client.ts', 'src/client/main.ts'];
  for (const file of files) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const valueImportLines = source.split('\n').filter(line => /^import\s(?!type)/.test(line));
    const imports = valueImportLines.flatMap(line => [...line.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1]!));
    assert.ok(imports.length > 0, `${file} should have value imports`);
    for (const target of imports) {
      const modulePath = target.replace(/\.js$/, '').replace(/^\.\//, '');
      assert.ok(!/(^|[\\/.])(resolve|battle-session)$/.test(modulePath), `${file} must not import ${target}`);
    }
  }
});

// --- 4. intent sequencing and presentation lock ---

function connectAndStart(h: Harness): RecordedSocket {
  h.client.connect();
  const socket = h.sockets[0]!;
  socket.onopen?.(null);
  receive(socket, { t: 'joined', roomId: 'room-1', you: 0, token: 'tok-1' });
  const view: BattleView = { phase: 'MAIN', turnNumber: 1, activeIndex: 0, winnerTeam: null, synergySlots: [null, null], combatants: [] };
  receive(socket, { t: 'update', events: [], view, validActions: [{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: [1] }], ackSeq: null, turnMsRemaining: 45000 });
  return socket;
}

test('card-play and end-turn intents carry monotonically increasing sequence numbers', () => {
  const h = makeHarness();
  const socket = connectAndStart(h);

  assert.equal(h.client.submitIntent({ kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }), true);
  assert.equal(h.client.submitIntent({ kind: 'END_TURN' }), true);
  assert.deepEqual(intents(socket), [
    { t: 'intent', seq: 1, intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 } },
    { t: 'intent', seq: 2, intent: { kind: 'END_TURN' } }
  ]);
});

test('no intent is submitted while the presentation is locked', () => {
  const h = makeHarness();
  const socket = connectAndStart(h);
  h.client.setPresentationLocked(true);
  assert.equal(h.client.submitIntent({ kind: 'END_TURN' }), false);
  assert.equal(intents(socket).length, 0);
  h.client.setPresentationLocked(false);
  assert.equal(h.client.submitIntent({ kind: 'END_TURN' }), true);
  assert.equal(intents(socket).length, 1);
});

test('no intent is submitted when the client is not active', () => {
  const h = makeHarness();
  h.client.connect();
  h.sockets[0]!.onopen?.(null);
  assert.equal(h.client.submitIntent({ kind: 'END_TURN' }), false);
});

// --- 5. reconnect backoff and fresh snapshot ---

test('connection loss schedules capped exponential backoff reconnects', () => {
  const h = makeHarness();
  h.client.connect();
  const socket = h.sockets[0]!;
  socket.onopen?.(null);
  receive(socket, { t: 'joined', roomId: 'room-1', you: 0, token: 'tok-1' });

  socket.onclose?.({ code: 1006 });
  assert.deepEqual(h.clock.timers.map(t => t.delay), [500]);
  h.reconnect();
  h.sockets[1]!.onclose?.({ code: 1006 });
  assert.deepEqual(h.clock.timers.map(t => t.delay), [1000]);
  h.reconnect();
  h.sockets[2]!.onclose?.({ code: 1006 });
  assert.deepEqual(h.clock.timers.map(t => t.delay), [2000]);
  // Cap: after several failures the delay stops growing at 8000ms.
  for (let i = 0; i < 5; i++) { h.reconnect(); h.sockets[h.sockets.length - 1]!.onclose?.({ code: 1006 }); }
  assert.ok(Math.max(...h.clock.timers.map(t => t.delay)) <= 8000);
});

test('a successful reconnect accepts the fresh snapshot from the server', () => {
  const h = makeHarness();
  h.client.connect();
  const first = h.sockets[0]!;
  first.onopen?.(null);
  receive(first, { t: 'joined', roomId: 'room-1', you: 0, token: 'tok-1' });
  const staleView: BattleView = { phase: 'MAIN', turnNumber: 1, activeIndex: 0, winnerTeam: null, synergySlots: [null, null], combatants: [] };
  receive(first, { t: 'update', events: [], view: staleView, validActions: [], ackSeq: null, turnMsRemaining: null });

  first.onclose?.({ code: 1006 });
  const again = h.reconnect();
  // The reconnect socket must have joined with the persisted token before the
  // snapshot arrives; joined re-confirms the seat.
  receive(again, { t: 'joined', roomId: 'room-1', you: 0, token: 'tok-1' });
  const freshView: BattleView = { phase: 'TURN_START', turnNumber: 3, activeIndex: 1, winnerTeam: null, synergySlots: [null, null], combatants: [] };
  receive(again, { t: 'update', events: [], view: freshView, validActions: [], ackSeq: null, turnMsRemaining: null });
  const state = lastState(h);
  assert.equal(state.status, 'active');
  assert.deepEqual((state as { view: unknown }).view, freshView);
  assert.notDeepEqual((state as { view: unknown }).view, staleView);
});
