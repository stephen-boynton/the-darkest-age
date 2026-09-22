/**
 * Dev-server bootstrap seam (LAN playtest ticket 03).
 *
 * Wires the endpoint configuration seam (ticket 01), the health boundary
 * (ticket 02), the startup diagnostics seam, and the room runtime into one
 * startable process — with every effectful collaborator injected:
 *
 *   - `createHttpServer` — the listener factory (default: node:http).
 *   - `createWebSocketServer` — the ws transport factory (default: `ws`).
 *   - `createRuntime` — the room runtime factory.
 *   - `out` / `err` / `exit` — process-output and lifecycle sinks.
 *
 * Tests inject fakes for all of them, so listener/server behavior is
 * exercised without binding real interfaces or reading machine network
 * state. `src/server/index.ts` stays a thin entrypoint that supplies only
 * the real collaborators.
 *
 * Failure semantics:
 *   - Invalid configuration: actionable message, non-successful startup
 *     (exit 1), and no listener ever opens.
 *   - Bind failure (occupied port, unusable bind value): actionable message,
 *     non-successful startup (exit 1).
 *   - Runtime initialization failure: the listener stays up so GET /health
 *     answers a JSON 503 (`ready: false` with a reason); ws connections are
 *     refused (1013) until the runtime exists.
 *
 * Diagnostics carry outcome metadata only — never credentials, tokens,
 * hidden battle data, or other secrets (safe ownership-signal rules remain
 * in force).
 */
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { networkInterfaces } from 'node:os';
import type { RoomRuntime, RoomSocket } from './room-runtime.js';
import { resolveEndpointConfig, type EndpointConfig } from './endpoint-config.js';
import {
  buildHealthResponse,
  isHealthPath,
  isHealthRequest,
  type HealthState
} from './health.js';
import { buildStartupBanner, formatStartupFailure, buildRoomEntryUrls, buildRoomEntryBanner, DEFAULT_CLIENT_PORT } from './startup-diagnostics.js';

/** The LAN-capable default bind (ticket 01). */
const WILDCARD_BIND = '0.0.0.0';

/** Minimal ws-connection surface the bootstrap needs (ws sockets satisfy it). */
export interface WsConnection {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: 'message' | 'close', cb: (arg: unknown) => void): void;
}

/** Minimal room-runtime surface the bootstrap translates sockets for. */
export type RuntimeLike = Pick<RoomRuntime, 'handleMessage' | 'disconnect'>;

/** Minimal HTTP listener surface the bootstrap drives (node Server satisfies it). */
export interface HttpServerLike {
  listen(port: number, host: string, onListening?: () => void): void;
  on(event: 'error', cb: (error: Error) => void): void;
}

/** Minimal shape of a node `os.networkInterfaces()` entry. */
export interface AdvertiseCandidate {
  address: string;
  internal: boolean;
  family: string;
}

/**
 * Pick the machine's LAN address to advertise (ticket 01's `advertiseHost`):
 * the first non-internal IPv4 interface, else the bind host. Pure — callers
 * supply the candidate list, so tests never touch real network interfaces.
 */
export function pickLanAdvertiseHost(candidates: Iterable<AdvertiseCandidate>, fallback: string): string {
  for (const candidate of candidates) {
    if (!candidate.internal && candidate.family === 'IPv4') return candidate.address;
  }
  return fallback;
}

export interface DevServerDeps {
  env: Record<string, string | undefined>;
  /** Listener factory; receives the request handler. */
  createHttpServer: (handler: (req: { method?: string | undefined; url?: string | undefined }, res: {
    writeHead(status: number, headers?: Record<string, string>): void;
    end(body?: string): void;
  }) => void) => HttpServerLike;
  /**
   * Transport factory; receives the HTTP server to attach to + connection
   * handler. Required in practice — a missing factory fails fast at startup
   * instead of starting the server without a multiplayer transport.
   */
  createWebSocketServer?: (options: {
    httpServer: HttpServerLike;
    onConnection(conn: WsConnection): void;
  }) => unknown;
  /** Room-runtime factory; may throw (listener stays up, /health 503). */
  createRuntime: () => RuntimeLike;
  /** Optional advertise-host override for the advertised URLs (ticket 01). */
  advertiseHost?: string;
  /**
   * Machine network-interface candidate list for LAN advertise discovery.
   * Defaults to `os.networkInterfaces()` in production; tests inject a fixed
   * list so behavior never depends on the machine's real interfaces.
   */
  advertiseInterfaces?: () => AdvertiseCandidate[];
  out(line: string): void;
  err(line: string): void;
  exit(code: number): void;
}

function handleWsConnection(runtime: RuntimeLike | null, conn: WsConnection): void {
  if (!runtime) {
    // No runtime yet: refuse the multiplayer transport instead of silently
    // accepting messages the runtime would never see.
    conn.close(1013, 'server not ready');
    return;
  }
  const socket: RoomSocket = {
    send: data => conn.send(data),
    close: (code, reason) => conn.close(code, reason)
  };
  conn.on('message', data => {
    try {
      runtime.handleMessage(socket, JSON.parse(String(data)));
    } catch {
      runtime.handleMessage(socket, null);
    }
  });
  conn.on('close', () => runtime.disconnect(socket));
}

/**
 * Start the dev server against injected collaborators. Resolves and validates
 * the endpoint configuration, opens the listener through the factory, prints
 * the startup diagnostics, and initializes the runtime.
 */
export function startDevServer(deps: DevServerDeps): void {
  // Endpoint configuration (ticket 01) is resolved and validated before any
  // listener opens; a failure here never starts the server.
  let endpoint: EndpointConfig;
  try {
    // LAN advertise discovery (ticket 01's `advertiseHost` injection) applies
    // only to the LAN-capable default bind: an explicit TDA_BIND_HOST (the
    // winning override in the documented precedence) always advertises
    // itself, so the banner never points players at an interface the server
    // did not bind.
    const explicitBind = deps.env['TDA_BIND_HOST'] !== undefined;
    const bindOnly = resolveEndpointConfig(deps.env);
    const discovered =
      !explicitBind && bindOnly.bindHost === WILDCARD_BIND && deps.advertiseInterfaces
        ? pickLanAdvertiseHost(deps.advertiseInterfaces(), bindOnly.bindHost)
        : undefined;
    const advertiseHost = deps.advertiseHost ?? discovered ?? bindOnly.bindHost;
    endpoint = advertiseHost === bindOnly.bindHost ? bindOnly : resolveEndpointConfig(deps.env, { advertiseHost });
  } catch (error) {
    deps.err(formatStartupFailure('config', error));
    deps.exit(1);
    return;
  }

  // Health/readiness state (ticket 02): the process is not ready until the
  // room runtime finishes initializing. The listener opens FIRST so a failed
  // initialization still serves GET /health with a JSON 503 and a reason.
  let healthState: HealthState = { ready: false, endpoint, reason: 'runtime not initialized' };
  const http = deps.createHttpServer((request, response) => {
    const url = request.url ?? '/';
    if (isHealthRequest(request.method ?? 'GET', url)) {
      const result = buildHealthResponse(healthState);
      response.writeHead(result.status, { 'content-type': result.contentType });
      response.end(request.method === 'HEAD' ? undefined : result.body);
      return;
    }
    if (isHealthPath(url)) {
      // Health paths answer every method; non-probe methods must not read as
      // ready via the default plain-text handler.
      response.writeHead(405, { 'content-type': 'application/json; charset=utf-8', allow: 'GET, HEAD' });
      response.end(JSON.stringify({ service: 'the-darkest-age', error: 'method not allowed; use GET /health' }));
      return;
    }
    response.writeHead(200);
    response.end('The Darkest Age server\n');
  });

  let exited = false;
  http.on('error', error => {
    if (exited) return;
    exited = true;
    deps.err(formatStartupFailure('bind', error));
    deps.exit(1);
  });

  http.listen(endpoint.port, endpoint.bindHost, () => {
    for (const line of buildStartupBanner(endpoint)) deps.out(line);
    // Auto-generated, same-room entry URLs (easy local testing): the host URL
    // for this machine and the LAN URL for a second device. The Vite page
    // origin (default 5173) is not the server origin, so each URL carries the
    // explicit ?server= override; room/mode default but are overridable.
    const { hostUrl, lanUrl } = buildRoomEntryUrls(endpoint, {
      clientPort: readClientPort(deps.env, deps.err),
      ...(deps.env['TDA_PLAYTEST_ROOM'] !== undefined ? { room: deps.env['TDA_PLAYTEST_ROOM'] } : {}),
      ...(deps.env['TDA_PLAYTEST_MODE'] !== undefined ? { mode: deps.env['TDA_PLAYTEST_MODE'] } : {})
    });
    for (const line of buildRoomEntryBanner({ hostUrl, lanUrl })) deps.out(line);
  });
  // A synchronous bind failure (possible with injected factories) must stop
  // the startup flow right here: no runtime init, no transport, no ready.
  if (exited) return;

  // The room runtime owns all lifecycle logic; this bootstrap is a thin
  // adapter that translates ws sockets into the socket-like interface and
  // forwards messages. Safe structured ownership signals are emitted by the
  // runtime itself (see room-runtime / ticket 04 of the matchmaking epic).
  let runtime: RuntimeLike | null = null;
  try {
    runtime = deps.createRuntime();
    healthState = { ready: true, endpoint };
  } catch (error) {
    deps.err(formatStartupFailure('runtime', error));
  }

  if (!deps.createWebSocketServer) {
    // Required collaborator: fail fast instead of starting without a
    // multiplayer transport.
    throw new Error('createWebSocketServer must be supplied by the entrypoint');
  }
  deps.createWebSocketServer({
    httpServer: http,
    onConnection: conn => handleWsConnection(runtime, conn)
  });
}

function readClientPort(
  env: Record<string, string | undefined>,
  out: (line: string) => void
): number {
  const raw = env['TDA_CLIENT_PORT'];
  if (raw === undefined) return DEFAULT_CLIENT_PORT;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    out(
      `[warning] TDA_CLIENT_PORT must be an integer between 1 and 65535, got '${raw}'; using default ${DEFAULT_CLIENT_PORT}`
    );
    return DEFAULT_CLIENT_PORT;
  }
  return value;
}

/** Production collaborators for {@link startDevServer}. */
export function productionDeps(overrides: Partial<DevServerDeps> = {}): DevServerDeps {
  return {
    env: process.env,
    createHttpServer: handler =>
      createServer((req, res) => handler({ method: req.method, url: req.url }, res)) as Server as HttpServerLike,
    createWebSocketServer: () => {
      throw new Error('createWebSocketServer must be supplied by the entrypoint');
    },
    createRuntime: () => {
      throw new Error('createRuntime must be supplied by the entrypoint');
    },
    advertiseInterfaces: () => Object.values(networkInterfaces()).flat().filter(Boolean) as AdvertiseCandidate[],
    out: line => console.log(line),
    err: line => console.error(line),
    exit: code => process.exit(code),
    ...overrides
  };
}
