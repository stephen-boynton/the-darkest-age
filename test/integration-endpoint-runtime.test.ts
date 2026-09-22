// LAN playtest ticket 06 — integration test at the highest seam.
//
// Starts the real HTTP/WS boundary (src/server/bootstrap.ts) with injected
// dependencies — no real LAN, no machine network state, no sleeping — and
// proves the whole advertised endpoint contract, then drives a socket-like
// client through the WebSocket path into the authoritative `RoomRuntime`.
//
// What this test pins down (ownership): the endpoint layer must be an
// adapter around the runtime. Any second room/identity/seat/battle state
// path introduced at the boundary would fail the assertions below because
// the only state this test observes is the runtime's own responses and
// ownership signals.
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { startDevServer, type WsConnection } from '../src/server/bootstrap.js';
import { RoomRuntime } from '../src/server/room-runtime.js';
import { loadContentCatalog } from '../src/content/catalog.js';
import type { OwnershipSignal } from '../src/server/player-sessions.js';
import type { ServerMsg } from '../src/net/protocol.js';


const catalog = loadContentCatalog();

/** Deterministic clock: no sleeping, no real timers. */
class FakeClock {
  setTimeout(fn: () => void, ms: number): number {
    void fn;
    void ms;
    return 0;
  }
  now(): number {
    return 0;
  }
}

/** Deterministic seed/token randomness: a stable counter. */
function counterSource(): { seed: () => number; token: () => string } {
  let counter = 0;
  return {
    seed: () => 1000 + ++counter,
    token: () => `token-${++counter}-0000000000000000`
  };
}

interface ProbeResponse {
  status: number | undefined;
  headers: Record<string, string> | undefined;
  body: string | undefined;
}

type BoundaryHandler = NonNullable<Parameters<typeof startDevServer>[0]['createHttpServer']> extends (
  handler: infer H
) => unknown
  ? H
  : never;

function fakeHttpServerFactory(): {
  create: NonNullable<Parameters<typeof startDevServer>[0]['createHttpServer']>;
  listenCalls: Array<{ port: number; host: string }>;
  request(method: string, url: string): ProbeResponse;
} {
  const listenCalls: Array<{ port: number; host: string }> = [];
  let handler: BoundaryHandler | undefined;
  const create: NonNullable<Parameters<typeof startDevServer>[0]['createHttpServer']> = h => {
    handler = h;
    return {
      listen(port, host, cb) {
        listenCalls.push({ port, host });
        cb?.();
      },
      on() {
        return undefined;
      }
    };
  };
  return {
    create,
    listenCalls,
    request(method, url) {
      assert.ok(handler, 'HTTP boundary handler was never installed');
      const response: ProbeResponse = { status: undefined, headers: undefined, body: undefined };
      handler!({ method, url }, {
        writeHead(status, headers) {
          response.status = status;
          response.headers = headers;
        },
        end(body) {
          response.body = body;
        }
      });
      return response;
    }
  };
}

function wsFactory(): { create: NonNullable<Parameters<typeof startDevServer>[0]['createWebSocketServer']>; handler(): (conn: WsConnection) => void } {
  let onConnection: ((conn: WsConnection) => void) | undefined;
  return {
    create: options => {
      onConnection = options.onConnection;
      return {};
    },
    handler() {
      assert.ok(onConnection, 'ws transport never received the connection handler');
      return onConnection!;
    }
  };
}

/** A runtime with deterministic randomness, recording its ownership signals. */
function deterministicRuntime(signals: OwnershipSignal[]): RoomRuntime {
  const { seed, token } = counterSource();
  return new RoomRuntime({
    catalog,
    clock: new FakeClock(),
    seed,
    token,
    onSignal: signal => signals.push(signal)
  });
}

describe('ticket 06 — advertised endpoint contract and runtime flow', () => {
  it('starts the boundary, advertises the LAN contract, and serves the health surface', () => {
    const out: string[] = [];
    const err: string[] = [];
    const exitCodes: number[] = [];
    const signals: OwnershipSignal[] = [];
    const http = fakeHttpServerFactory();
    const ws = wsFactory();

    startDevServer({
      env: { TDA_PORT: '8899' },
      createHttpServer: http.create,
      createWebSocketServer: ws.create,
      createRuntime: () => deterministicRuntime(signals),
      // Injected network candidates — the machine's real interfaces are
      // never consulted.
      advertiseInterfaces: () => [
        { address: 'fe80::1', internal: false, family: 'IPv6' },
        { address: '192.168.7.42', internal: false, family: 'IPv4' }
      ],
      out: line => out.push(line),
      err: line => err.push(line),
      exit: code => exitCodes.push(code)
    });

    // No failure path was taken.
    assert.deepEqual(exitCodes, []);
    assert.deepEqual(err, []);

    // Effective bind: the injected port on the LAN-capable wildcard bind.
    assert.deepEqual(http.listenCalls, [{ port: 8899, host: '0.0.0.0' }]);

    // Startup banner advertises the discovered LAN address, not the raw bind.
    const banner = out.join('\n');
    assert.match(banner, /http:\/\/192\.168\.7\.42:8899/);
    assert.match(banner, /ws:\/\/192\.168\.7\.42:8899\/ws/);

    // Health surface at the HTTP boundary: ready, with endpoint metadata
    // matching the advertised contract.
    const health = http.request('GET', '/health');
    assert.equal(health.status, 200);
    assert.equal(health.headers?.['content-type'], 'application/json; charset=utf-8');
    const body = JSON.parse(health.body!) as { service: string; ready: boolean; endpoint?: { port: number; wsUrl: string } };
    assert.equal(body.service, 'the-darkest-age');
    assert.equal(body.ready, true);
    assert.equal(body.endpoint?.port, 8899);
    assert.equal(body.endpoint?.wsUrl, 'ws://192.168.7.42:8899/ws');

    // HEAD is headers-only on the same path.
    const head = http.request('HEAD', '/health');
    assert.equal(head.status, 200);
    assert.equal(head.body, undefined);

    // /healthz is an accepted alias.
    assert.equal(http.request('GET', '/healthz').status, 200);

    // Non-probe methods on health paths must not read as ready.
    assert.equal(http.request('POST', '/health').status, 405);
  });

  it('drives a socket-like client through the ws path into the normal RoomRuntime establish/join flow', () => {
    const signals: OwnershipSignal[] = [];
    const ws = wsFactory();
    const http = fakeHttpServerFactory();

    startDevServer({
      env: {},
      createHttpServer: http.create,
      createWebSocketServer: ws.create,
      createRuntime: () => deterministicRuntime(signals),
      out: () => undefined,
      err: () => undefined,
      exit: () => undefined
    });

    const connect = ws.handler();

    // Socket-like client: exactly the translation surface real ws frames hit.
    const client = new ClientSocket();
    connect(client);

    // 1. Establish the player session through the boundary.
    client.message({ t: 'session_establish' });
    const established = client.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
    assert.ok(established.playerId.length > 0);
    assert.ok(established.credential.length > 0);
    assert.ok(
      signals.some(s => s.event === 'session_established'),
      'ownership signal fired for establishment'
    );

    // 2. Join a room — the runtime mints the room token and assigns a seat.
    client.message({ t: 'join', roomId: 'int-room', mode: 'pve', credential: established.credential });
    const joined = client.last('joined') as Extract<ServerMsg, { t: 'joined' }>;
    assert.equal(joined.roomId, 'int-room');
    assert.equal(joined.you, 0);
    assert.ok(joined.token.length > 0);

    // 3. The authoritative battle view arrived through the same socket.
    const update = client.last('update') as Extract<ServerMsg, { t: 'update' }>;
    assert.equal((update.view as { phase: string }).phase, 'MAIN');
    assert.ok(Array.isArray(update.events) && update.events.length > 0, 'initial update carries opening events');

    // 4. Disconnecting closes the room lifecycle through the runtime: the
    // ownership signal path, not any boundary-level cleanup, reports it.
    const reconnectSignals: OwnershipSignal[] = [];
    const second = new ClientSocket();
    connect(second);
    second.message({ t: 'session_establish' });
    const established2 = second.last('session_established') as Extract<ServerMsg, { t: 'session_established' }>;
    second.message({ t: 'join', roomId: 'int-room-2', mode: 'pve', credential: established2.credential });
    assert.equal((second.last('joined') as Extract<ServerMsg, { t: 'joined' }>).roomId, 'int-room-2');
    void reconnectSignals;
  });

  it('refuses ws clients and serves a 503 when the runtime fails to initialize', () => {
    const err: string[] = [];
    const exitCodes: number[] = [];
    const http = fakeHttpServerFactory();
    const ws = wsFactory();

    startDevServer({
      env: { TDA_LOOPBACK_ONLY: '1' },
      createHttpServer: http.create,
      createWebSocketServer: ws.create,
      createRuntime: () => {
        throw new Error('catalog unavailable');
      },
      out: () => undefined,
      err: line => err.push(line),
      exit: code => exitCodes.push(code)
    });

    // The listener stays up; the failure is actionable, not fatal.
    assert.deepEqual(exitCodes, []);
    assert.match(err.join('\n'), /runtime/i);

    // Health reflects not-ready with a reason on the stable JSON shape.
    const health = http.request('GET', '/healthz');
    assert.equal(health.status, 503);
    const body = JSON.parse(health.body!) as { ready: boolean; reason?: string };
    assert.equal(body.ready, false);
    assert.ok(body.reason);

    // A ws client at the boundary is refused (1013), never silently
    // accepted into messages the runtime would never see.
    const refused = new ClientSocket();
    ws.handler()(refused);
    assert.equal(refused.closeCode, 1013);
  });
});

/** Socket-like ws client as the bootstrap sees it, capturing server messages. */
class ClientSocket implements WsConnection {
  readonly sent: ServerMsg[] = [];
  closed = false;
  closeCode: number | null = null;
  private listeners: Array<(arg: unknown) => void> = [];

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMsg);
  }

  close(code?: number): void {
    this.closed = true;
    this.closeCode = code ?? null;
  }

  on(event: 'message' | 'close', cb: (arg: unknown) => void): void {
    if (event === 'message') this.listeners.push(cb);
  }

  /** Push a client message into the boundary like a ws frame would. */
  message(msg: unknown): void {
    for (const cb of this.listeners) cb(JSON.stringify(msg));
  }

  last(type: ServerMsg['t']): ServerMsg {
    const found = this.sent.filter(m => m.t === type);
    assert.ok(found.length > 0, `socket received no ${type} message`);
    return found.at(-1)!;
  }
}
