// Design-sweep ticket 01: the shared resilient socket channel, tested at its
// own public interface (SocketChannel, reconnect policies). Same FakeSocket +
// FakeClock harness pattern as test/connection-client.test.ts, kept deterministic
// by injecting the socket factory and clock.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SocketChannel, noReconnectPolicy, cappedBackoffPolicy, type ClientSocket, type ReconnectPolicy } from '../src/client/socket-channel.js';
import type { ConnectionFailureKind, HttpProbeResult } from '../src/client/connection-diagnostics.js';

interface RecordedSocket extends ClientSocket {
  url: string;
  sent: string[];
  closed: boolean;
}

class FakeClock {
  readonly timers: Array<{ delay: number; fn: () => void }> = [];
  schedule(fn: () => void, delay: number): void {
    const entry = { delay, fn: () => { this.timers.splice(this.timers.indexOf(entry), 1); fn(); } };
    this.timers.push(entry);
  }
}

interface Harness {
  channel: SocketChannel<{ t: string; [k: string]: unknown }>;
  sockets: RecordedSocket[];
  clock: FakeClock;
  opens: number;
  messages: Array<{ t: string; [k: string]: unknown }>;
  parseErrors: string[];
  unreachable: Array<{ kind: ConnectionFailureKind; message: string }>;
  reconnect(): RecordedSocket;
}

function makeHarness(overrides: { reconnectPolicy?: ReconnectPolicy; httpProbe?: () => Promise<HttpProbeResult>; onClose?: () => void; openTimeoutMs?: number } = {}): Harness {
  const sockets: RecordedSocket[] = [];
  const clock = new FakeClock();
  let opens = 0;
  const messages: Array<{ t: string; [k: string]: unknown }> = [];
  const parseErrors: string[] = [];
  const unreachable: Array<{ kind: ConnectionFailureKind; message: string }> = [];
  const channel = new SocketChannel<{ t: string; [k: string]: unknown }>({
    socketFactory: url => {
      const socket: RecordedSocket = {
        url,
        sent: [],
        onopen: null,
        onmessage: null,
        onclose: null,
        send(data) { this.sent.push(data); },
        closed: false,
        close() { this.closed = true; }
      };
      sockets.push(socket);
      return socket;
    },
    clock,
    endpointUrl: () => 'ws://test:8787',
    serverUrl: 'ws://test:8787',
    ...(overrides.httpProbe ? { httpProbe: overrides.httpProbe } : {}),
    ...(overrides.onClose ? { onClose: overrides.onClose } : {}),
    ...(overrides.openTimeoutMs !== undefined ? { openTimeoutMs: overrides.openTimeoutMs } : {}),
    reconnectPolicy: overrides.reconnectPolicy ?? cappedBackoffPolicy(500, 8000),
    onConnecting: () => { opens++; },
    onOpen: socket => socket.send(JSON.stringify({ t: 'join' })),
    onMessage: message => messages.push(message),
    onParseError: raw => parseErrors.push(raw),
    onUnreachable: failure => unreachable.push(failure)
  });
  return {
    channel,
    sockets,
    clock,
    get opens() { return opens; },
    messages,
    parseErrors,
    unreachable,
    reconnect(): RecordedSocket {
      for (const timer of [...clock.timers]) timer.fn();
      const socket = sockets[sockets.length - 1]!;
      socket.onopen?.(null);
      return socket;
    }
  } as unknown as Harness;
}

function receive(socket: RecordedSocket, data: string): void {
  socket.onmessage?.({ data });
}

// --- basic open/message wiring ---

test('connect opens a socket at the endpointUrl and fires onConnecting before creating it', () => {
  const h = makeHarness();
  h.channel.connect();
  assert.equal(h.sockets.length, 1);
  assert.equal(h.sockets[0]!.url, 'ws://test:8787');
  assert.equal(h.opens, 1);
});

test('onOpen fires the caller handshake and messages parse into onMessage', () => {
  const h = makeHarness();
  h.channel.connect();
  const socket = h.sockets[0]!;
  socket.onopen?.(null);
  assert.deepEqual(socket.sent, [JSON.stringify({ t: 'join' })]);

  receive(socket, JSON.stringify({ t: 'hello', value: 1 }));
  assert.deepEqual(h.messages, [{ t: 'hello', value: 1 }]);
});

test('an unparseable frame is routed to onParseError, not onMessage', () => {
  const h = makeHarness();
  h.channel.connect();
  const socket = h.sockets[0]!;
  socket.onopen?.(null);
  receive(socket, 'not json{');
  assert.deepEqual(h.parseErrors, ['not json{']);
  assert.equal(h.messages.length, 0);
});

test('send returns false with no live socket, true once a socket exists', () => {
  const h = makeHarness();
  assert.equal(h.channel.send('x'), false);
  h.channel.connect();
  // The channel field is populated as soon as the socket is created, without
  // waiting on the transport's own open event before allowing sends.
  assert.equal(h.channel.connected, true);
  h.sockets[0]!.onopen?.(null);
  assert.equal(h.channel.send(JSON.stringify({ t: 'intent' })), true);
});

// --- reconnect policy: none ---

test('noReconnectPolicy never schedules a reconnect after a close', () => {
  const h = makeHarness({ reconnectPolicy: noReconnectPolicy() });
  h.channel.connect();
  const socket = h.sockets[0]!;
  socket.onopen?.(null);
  receive(socket, JSON.stringify({ t: 'hello' }));
  socket.onclose?.({ code: 1006 });
  assert.equal(h.clock.timers.length, 0);
  assert.equal(h.sockets.length, 1);
});

// --- reconnect policy: capped backoff ---

test('capped backoff doubles per attempt and clamps at the max', () => {
  const h = makeHarness({ reconnectPolicy: cappedBackoffPolicy(500, 8000) });
  h.channel.connect();
  h.sockets[0]!.onopen?.(null);
  h.sockets[0]!.onclose?.({ code: 1006 });
  assert.deepEqual(h.clock.timers.map(t => t.delay), [500]);

  h.reconnect();
  h.sockets[1]!.onclose?.({ code: 1006 });
  assert.deepEqual(h.clock.timers.map(t => t.delay), [1000]);

  h.reconnect();
  h.sockets[2]!.onclose?.({ code: 1006 });
  assert.deepEqual(h.clock.timers.map(t => t.delay), [2000]);

  for (let i = 0; i < 5; i++) { h.reconnect(); h.sockets[h.sockets.length - 1]!.onclose?.({ code: 1006 }); }
  assert.ok(Math.max(...h.clock.timers.map(t => t.delay)) <= 8000);
});

test('confirmHealthy resets backoff to the base delay', () => {
  const h = makeHarness({ reconnectPolicy: cappedBackoffPolicy(500, 8000) });
  h.channel.connect();
  h.sockets[0]!.onopen?.(null);
  h.sockets[0]!.onclose?.({ code: 1006 });
  assert.deepEqual(h.clock.timers.map(t => t.delay), [500]);

  const again = h.reconnect();
  again.onclose?.({ code: 1006 });
  assert.deepEqual(h.clock.timers.map(t => t.delay), [1000]);

  const third = h.reconnect();
  h.channel.confirmHealthy();
  third.onclose?.({ code: 1006 });
  assert.deepEqual(h.clock.timers.map(t => t.delay), [500]);
});

// --- close-before-heard failure classification, deduped per outage ---

test('a close before any message is heard reports one classified failure', async () => {
  const h = makeHarness();
  h.channel.connect();
  h.sockets[0]!.onopen?.(null);
  h.sockets[0]!.onclose?.({ code: 1006 });
  await Promise.resolve();
  assert.equal(h.unreachable.length, 1);
  assert.equal(h.unreachable[0]!.kind, 'ws-endpoint-unavailable');
});

test('repeated close-before-heard failures across reconnects report only once until confirmHealthy', async () => {
  const h = makeHarness();
  h.channel.connect();
  h.sockets[0]!.onopen?.(null);
  h.sockets[0]!.onclose?.({ code: 1006 });
  await Promise.resolve();
  assert.equal(h.unreachable.length, 1);

  const again = h.reconnect();
  again.onclose?.({ code: 1006 });
  await Promise.resolve();
  // Still zero further reports: same outage, already reported.
  assert.equal(h.unreachable.length, 1);

  h.channel.confirmHealthy();
  const third = h.reconnect();
  third.onclose?.({ code: 1006 });
  await Promise.resolve();
  assert.equal(h.unreachable.length, 2);
});

test('a close after a message was heard does not report a failure', async () => {
  const h = makeHarness();
  h.channel.connect();
  const socket = h.sockets[0]!;
  socket.onopen?.(null);
  receive(socket, JSON.stringify({ t: 'hello' }));
  socket.onclose?.({ code: 1006 });
  await Promise.resolve();
  assert.equal(h.unreachable.length, 0);
  // Still reconnects on an unexpected close even once healthy.
  assert.equal(h.clock.timers.length, 1);
});

// --- stop() ---

test('stop() suppresses further reconnects and failure reporting on the pending close', async () => {
  const h = makeHarness();
  h.channel.connect();
  const socket = h.sockets[0]!;
  socket.onopen?.(null);
  h.channel.stop();
  socket.onclose?.({ code: 1006 });
  await Promise.resolve();
  assert.equal(h.clock.timers.length, 0);
  assert.equal(h.unreachable.length, 0);
  assert.equal(h.sockets.length, 1);
});

test('an explicit connect() while a reconnect is pending opens fresh without the stale timer opening a second socket', async () => {
  const h = makeHarness();
  h.channel.connect();
  const socket = h.sockets[0]!;
  socket.onopen?.(null);
  // Outage: schedules a reconnect timer but doesn't fire it yet.
  socket.onclose?.({ code: 1006 });
  await Promise.resolve();
  assert.equal(h.clock.timers.length, 1);
  assert.equal(h.sockets.length, 1);

  // A caller reconnects explicitly
  // before the backoff timer fires.
  h.channel.connect();
  assert.equal(h.sockets.length, 2, 'connect() opens a fresh socket immediately');

  // The stale timer from the first outage now fires: it must no-op, not
  // open a third, redundant socket.
  for (const timer of [...h.clock.timers]) timer.fn();
  assert.equal(h.sockets.length, 2, 'the superseded reconnect timer opened no extra socket');
});

test('reopen() replaces the live socket, and the old socket closing late changes nothing', async () => {
  const closes: number[] = [];
  const h = makeHarness({ onClose: () => closes.push(1) });
  h.channel.connect();
  const first = h.sockets[0]!;
  first.onopen?.(null);
  h.channel.reopen();
  assert.equal(h.sockets.length, 2, 'a fresh socket opens at once');
  const second = h.sockets[1]!;
  second.onopen?.(null);
  // The replaced socket's close arrives afterwards: no reconnect, no drop.
  first.onclose?.({ code: 1000 });
  await Promise.resolve();
  assert.equal(h.clock.timers.length, 0);
  assert.equal(closes.length, 0);
  assert.equal(h.channel.send('x'), true, 'the fresh socket is still live');
});

test('onClose reports a live socket dropping, before the reconnect is scheduled', async () => {
  const closes: number[] = [];
  const h = makeHarness({ onClose: () => closes.push(h.clock.timers.length) });
  h.channel.connect();
  const socket = h.sockets[0]!;
  socket.onopen?.(null);
  socket.onclose?.({ code: 1006 });
  assert.deepEqual(closes, [0]);
  h.channel.stop();
});

// --- open timeout ---

test('a socket that never opens is closed at the open timeout and handled as a failed attempt', async () => {
  const drops: number[] = [];
  const h = makeHarness({ openTimeoutMs: 5000, onClose: () => drops.push(1) });
  h.channel.connect();
  const socket = h.sockets[0]!;
  assert.deepEqual(h.clock.timers.map(timer => timer.delay), [5000]);

  h.clock.timers[0]!.fn();
  assert.equal(socket.closed, true);
  assert.equal(h.channel.connected, false);
  assert.equal(drops.length, 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.unreachable.length, 1, 'the hang is reported like any close-before-heard failure');
  assert.deepEqual(h.clock.timers.map(timer => timer.delay), [500], 'a reconnect is scheduled');

  // The browser's own late close for the abandoned socket changes nothing.
  socket.onclose?.({ code: 1006 });
  assert.equal(drops.length, 1);
  assert.equal(h.clock.timers.length, 1);
});

test('the open timeout does nothing once the socket has opened', () => {
  const h = makeHarness({ openTimeoutMs: 5000 });
  h.channel.connect();
  const socket = h.sockets[0]!;
  socket.onopen?.(null);
  h.clock.timers[0]!.fn();
  assert.equal(socket.closed, false);
  assert.equal(h.channel.connected, true);
  assert.equal(h.clock.timers.length, 0);
});

test('without openTimeoutMs no open timer is armed', () => {
  const h = makeHarness();
  h.channel.connect();
  assert.equal(h.clock.timers.length, 0);
});
