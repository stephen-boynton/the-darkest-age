import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { startDevServer, pickLanAdvertiseHost, type WsConnection, type AdvertiseCandidate } from '../src/server/bootstrap.js';
import type { RoomSocket } from '../src/server/room-runtime.js';

interface FakeHttpResponse {
  status?: number | undefined;
  headers?: Record<string, string> | undefined;
  body?: string | undefined;
  writeHead(status: number, headers?: Record<string, string> | undefined): void;
  end(body?: string | undefined): void;
}

type ResponseState = { status?: number | undefined; headers?: Record<string, string> | undefined; body?: string | undefined };

function fakeResponse(): FakeHttpResponse & { result(): ResponseState } {
  const state: ResponseState = {};
  return {
    writeHead(status, headers) {
      state.status = status;
      state.headers = headers;
    },
    end(body) {
      state.body = body;
    },
    result: () => ({ status: state.status, body: state.body })
  };
}

interface FakeHttpServer {
  listenCalls: Array<{ port: number; host: string }>;
  listen(port: number, host: string, cb?: () => void): void;
  on(event: string, cb: (error: Error) => void): void;
  emitError(error: Error): void;
}

type Req = { method?: string | undefined; url?: string | undefined };
type Handler = (req: Req, res: FakeHttpResponse) => void;

function fakeHttpServerFactory(track: { opened: boolean }) {
  const servers: Array<FakeHttpServer & { __handler: Handler }> = [];
  return {
    servers,
    create: (handler: Handler) => {
      track.opened = true;
      const listeners: Record<string, Array<(error: Error) => void>> = {};
      const server: FakeHttpServer & { __handler: Handler } = {
        listenCalls: [],
        listen(port: number, host: string, cb?: () => void) {
          server.listenCalls.push({ port, host });
          cb?.();
        },
        on(event: string, cb: (error: Error) => void) {
          (listeners[event] ??= []).push(cb);
        },
        emitError(error: Error) {
          for (const cb of listeners['error'] ?? []) cb(error);
        },
        // Exposed for tests to probe the HTTP boundary.
        __handler: handler
      };
      servers.push(server);
      return server;
    }
  };
}

function fakeWsFactory() {
  const factory = {
    connector: undefined as undefined | { connect(conn: WsConnection): void },
    create: (options: { onConnection(conn: WsConnection): void }) => {
      factory.connector = {
        connect(conn: WsConnection) {
          options.onConnection(conn);
        }
      };
      return factory.connector;
    }
  };
  return factory;
}

interface FakeRuntime {
  handled: unknown[];
  disconnected: number;
  handleMessage(socket: RoomSocket, message: unknown): void;
  disconnect(socket: RoomSocket): void;
}

function fakeRuntime(): FakeRuntime {
  const runtime: FakeRuntime = {
    handled: [],
    disconnected: 0,
    handleMessage(_socket, message) {
      runtime.handled.push(message);
    },
    disconnect() {
      runtime.disconnected += 1;
    }
  };
  return runtime;
}

const FORBIDDEN = ['credential', 'token', 'secret', 'password', 'deck', 'seed', 'battle'];

describe('LAN advertise-host discovery', () => {
  it('picks the first non-internal IPv4 address as the advertised host', () => {
    const candidates: AdvertiseCandidate[] = [
      { address: 'fe80::1', internal: false, family: 'IPv6' },
      { address: '127.0.0.1', internal: true, family: 'IPv4' },
      { address: '192.168.1.42', internal: false, family: 'IPv4' }
    ];
    assert.equal(pickLanAdvertiseHost(candidates, '0.0.0.0'), '192.168.1.42');
  });

  it('falls back to the bind host when no usable LAN address exists', () => {
    const candidates: AdvertiseCandidate[] = [
      { address: '127.0.0.1', internal: true, family: 'IPv4' }
    ];
    assert.equal(pickLanAdvertiseHost(candidates, '127.0.0.1'), '127.0.0.1');
    assert.equal(pickLanAdvertiseHost([], '0.0.0.0'), '0.0.0.0');
  });

  it('advertises the machine LAN address in browser/ws URLs while binding the wildcard', () => {
    const out: string[] = [];
    const http = fakeHttpServerFactory({ opened: false });
    startDevServer({
      env: {},
      createHttpServer: http.create,
      createWebSocketServer: fakeWsFactory().create,
      createRuntime: fakeRuntime,
      advertiseInterfaces: () => [{ address: '10.0.0.7', internal: false, family: 'IPv4' }],
      out: line => out.push(line),
      err: () => {},
      exit: () => {}
    });
    const text = out.join('\n');
    assert.ok(text.includes('listening on 0.0.0.0:8787'), text);
    assert.ok(text.includes('http://10.0.0.7:8787'), text);
    assert.ok(text.includes('ws://10.0.0.7:8787/ws'), text);
    assert.deepEqual(http.servers[0]!.listenCalls, [{ port: 8787, host: '0.0.0.0' }]);
  });

  it('does not override an explicit bind host with the discovered LAN address', () => {
    const out: string[] = [];
    const http = fakeHttpServerFactory({ opened: false });
    startDevServer({
      env: { TDA_BIND_HOST: '192.168.1.10' },
      createHttpServer: http.create,
      createWebSocketServer: fakeWsFactory().create,
      createRuntime: fakeRuntime,
      advertiseInterfaces: () => [{ address: '10.0.0.7', internal: false, family: 'IPv4' }],
      out: line => out.push(line),
      err: () => {},
      exit: () => {}
    });
    const text = out.join('\n');
    assert.ok(text.includes('browser URL: http://192.168.1.10:8787'), text);
    assert.ok(text.includes('ws://192.168.1.10:8787/ws'), text);
    assert.ok(!text.includes('10.0.0.7'), text);
  });

  it('does not override an explicit client origin with the discovered LAN address', () => {
    const out: string[] = [];
    startDevServer({
      env: { TDA_CLIENT_ORIGIN: 'http://192.168.7.7:8787' },
      createHttpServer: fakeHttpServerFactory({ opened: false }).create,
      createWebSocketServer: fakeWsFactory().create,
      createRuntime: fakeRuntime,
      advertiseInterfaces: () => [{ address: '10.0.0.7', internal: false, family: 'IPv4' }],
      out: line => out.push(line),
      err: () => {},
      exit: () => {}
    });
    const text = out.join('\n');
    assert.ok(text.includes('browser URL: http://192.168.7.7:8787'), text);
  });
});

describe('dev server bootstrap (injected factories)', () => {
  it('prints structured startup diagnostics: effective address, port, browser URL, ws endpoint', () => {
    const out: string[] = [];
    const http = fakeHttpServerFactory({ opened: false });
    const ws = fakeWsFactory();
    const runtime = fakeRuntime();
    startDevServer({
      env: { TDA_BIND_HOST: '192.168.1.10', TDA_PORT: '9000' },
      createHttpServer: http.create,
      createWebSocketServer: ws.create,
      createRuntime: () => runtime,
      out: line => out.push(line),
      err: () => {},
      exit: () => {
        throw new Error('must not exit');
      }
    });
    const text = out.join('\n');
    assert.ok(text.includes('192.168.1.10:9000'), text);
    assert.ok(text.includes('http://192.168.1.10:9000'), text);
    assert.ok(text.includes('ws://192.168.1.10:9000/ws'), text);
    assert.ok(/LAN-accessible/.test(text), text);
    assert.ok(/process-local/.test(text), text);
    assert.ok(/restart/.test(text), text);
    for (const word of FORBIDDEN) {
      assert.ok(!text.toLowerCase().includes(word), `diagnostics must not contain "${word}"`);
    }
    assert.deepEqual(http.servers[0]!.listenCalls, [{ port: 9000, host: '192.168.1.10' }]);
  });

  it('distinguishes loopback-only binds in the startup output', () => {
    const out: string[] = [];
    startDevServer({
      env: { TDA_LOOPBACK_ONLY: '1' },
      createHttpServer: fakeHttpServerFactory({ opened: false }).create,
      createWebSocketServer: fakeWsFactory().create,
      createRuntime: fakeRuntime,
      out: line => out.push(line),
      err: () => {},
      exit: () => {}
    });
    const text = out.join('\n');
    assert.ok(/loopback/i.test(text), text);
    assert.ok(!/(?<!not )LAN-accessible/.test(text), text);
  });

  it('fails with an actionable message and non-successful startup for invalid configuration, before opening a listener', () => {
    const errs: string[] = [];
    let exitCode: number | undefined;
    const track = { opened: false };
    startDevServer({
      env: { TDA_PORT: 'not-a-number' },
      createHttpServer: fakeHttpServerFactory(track).create,
      createWebSocketServer: fakeWsFactory().create,
      createRuntime: fakeRuntime,
      out: () => {},
      err: line => errs.push(line),
      exit: code => {
        exitCode = code;
      }
    });
    assert.equal(exitCode, 1);
    assert.equal(track.opened, false, 'no listener may open on invalid configuration');
    const text = errs.join('\n');
    assert.ok(text.includes('TDA_PORT'), text);
    assert.ok(/fix|choose|set/i.test(text), text);
  });

  it('fails with an actionable message and non-successful startup when the port is occupied', () => {
    const errs: string[] = [];
    let exitCode: number | undefined;
    const http = fakeHttpServerFactory({ opened: false });
    startDevServer({
      env: { TDA_PORT: '8787' },
      createHttpServer: http.create,
      createWebSocketServer: fakeWsFactory().create,
      createRuntime: fakeRuntime,
      out: () => {},
      err: line => errs.push(line),
      exit: code => {
        exitCode = code;
        throw new Error('exit');
      }
    });
    assert.equal(exitCode, undefined, 'no exit before a bind failure');
    const bindError = Object.assign(new Error('listen EADDRINUSE: address already in use 0.0.0.0:8787'), {
      code: 'EADDRINUSE'
    });
    assert.throws(() => http.servers[0]!.emitError(bindError), /exit/);
    assert.equal(exitCode, 1);
    const text = errs.join('\n');
    assert.ok(/port 8787/i.test(text), text);
    assert.ok(/in use|already/i.test(text), text);
    assert.ok(/choose another port|stop the conflicting process/i.test(text), text);
  });

  it('fails fast when the transport factory is missing instead of starting without a transport', () => {
    assert.throws(
      () =>
        startDevServer({
          env: {},
          createHttpServer: fakeHttpServerFactory({ opened: false }).create,
          createRuntime: fakeRuntime,
          out: () => {},
          err: () => {},
          exit: () => {}
        }),
      /createWebSocketServer must be supplied/
    );
  });

  it('keeps the listener up when the runtime fails to initialize and serves a not-ready health response', () => {
    const out: string[] = [];
    const errs: string[] = [];
    let exitCode: number | undefined;
    const http = fakeHttpServerFactory({ opened: false });
    startDevServer({
      env: {},
      createHttpServer: http.create,
      createWebSocketServer: fakeWsFactory().create,
      createRuntime: () => {
        throw new Error('catalog missing');
      },
      out: line => out.push(line),
      err: line => errs.push(line),
      exit: code => {
        exitCode = code;
      }
    });
    assert.equal(exitCode, undefined, 'runtime failure must not kill the process — /health must answer');
    assert.ok(errs.some(line => /health/i.test(line) && /restart|retry/i.test(line)), errs.join('\n'));

    const handler = http.servers[0]!.__handler;
    const response = fakeResponse();
    handler({ method: 'GET', url: '/health' }, response);
    const result = response.result();
    assert.equal(result.status, 503);
    assert.ok((result.body ?? '').includes('"ready":false'), result.body);
    assert.ok((result.body ?? '').includes('reason'), result.body);
  });

  it('becomes ready after a successful runtime init: health returns ready:true and ws connections reach the runtime', () => {
    const http = fakeHttpServerFactory({ opened: false });
    const ws = fakeWsFactory();
    const runtime = fakeRuntime();
    startDevServer({
      env: {},
      createHttpServer: http.create,
      createWebSocketServer: ws.create,
      createRuntime: () => runtime,
      out: () => {},
      err: () => {},
      exit: () => {}
    });

    const handler = http.servers[0]!.__handler;
    const response = fakeResponse();
    handler({ method: 'GET', url: '/health' }, response);
    assert.equal(response.result().status, 200);
    assert.ok((response.result().body ?? '').includes('"ready":true'));

    let closed: number | undefined;
    const received: unknown[] = [];
    const messageCbs: Array<(data: unknown) => void> = [];
    const conn: WsConnection = {
      send: data => received.push(data),
      close: code => {
        closed = code;
      },
      on(event, cb) {
        if (event === 'message') messageCbs.push(cb as (data: unknown) => void);
      }
    };
    ws.connector!.connect(conn);
    for (const cb of messageCbs) cb(JSON.stringify({ type: 'ping' }));
    assert.equal(closed, undefined, 'ready server must not refuse ws connections');
    assert.deepEqual(runtime.handled, [{ type: 'ping' }]);
  });

  it('refuses ws connections with 1013 while the runtime is not ready', () => {
    const http = fakeHttpServerFactory({ opened: false });
    const ws = fakeWsFactory();
    startDevServer({
      env: {},
      createHttpServer: http.create,
      createWebSocketServer: ws.create,
      createRuntime: () => {
        throw new Error('boom');
      },
      out: () => {},
      err: () => {},
      exit: () => {}
    });
    const conn: { closedWith?: number | undefined } & WsConnection = {
      send: () => {},
      close: code => {
        conn.closedWith = code;
      },
      closedWith: undefined,
      on: () => {}
    };
    ws.connector!.connect(conn);
    assert.equal(conn.closedWith, 1013);
  });
});
