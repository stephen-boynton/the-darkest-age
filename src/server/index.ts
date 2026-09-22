import { createServer } from 'node:http';
import type { WebSocket } from 'ws';
import { WebSocketServer } from 'ws';
import { loadContentCatalog } from '../content/catalog.js';
import { RoomRuntime, type RoomSocket } from './room-runtime.js';
import { resolveEndpointConfig, type EndpointConfig } from './endpoint-config.js';
import {
  buildHealthResponse,
  isHealthPath,
  isHealthRequest,
  type HealthState
} from './health.js';

// Endpoint configuration (ticket 01) is resolved and validated before any
// listener opens; a failure here never starts the server.
let endpoint: EndpointConfig;
try {
  endpoint = resolveEndpointConfig(process.env);
} catch (error) {
  console.error(`startup failed: ${(error as Error).message}`);
  process.exit(1);
}

// Health/readiness state (ticket 02): the process is not ready until the
// content catalog and room runtime finish initializing. The listener opens
// FIRST so a failed initialization still serves GET /health with a JSON 503
// and a reason — an unavailable runtime is reported, never a dead socket.
let healthState: HealthState = { ready: false, endpoint, reason: 'runtime not initialized' };

const http = createServer((request, response) => {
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

http.on('error', error => {
  console.error(`startup failed: could not listen on ${endpoint.bindHost}:${endpoint.port} (${(error as Error).message})`);
  process.exit(1);
});

http.listen(endpoint.port, endpoint.bindHost, () => {
  console.log(`server listening on ${endpoint.bindHost}:${endpoint.port}`);
  // Restart semantics (ticket 04): sessions and seat ownership live in this
  // process only. A restart loses them — reconnects fail with an identity
  // error and players establish fresh sessions. No durability or
  // cross-process recovery exists or is implied.
  console.log('development server: sessions and seat ownership are process-local; a restart loses them (no durable recovery)');
});

// The room runtime owns all lifecycle logic; this entry is a thin adapter
// that translates ws sockets into the socket-like interface and forwards
// messages. Safe structured ownership signals (ticket 04) are printed as
// one-line JSON: outcome metadata only — never credentials, secrets, or
// hidden battle data.
let runtime: RoomRuntime | null = null;
try {
  runtime = new RoomRuntime({
    catalog: loadContentCatalog(),
    onSignal: signal => console.log(`[ownership] ${JSON.stringify(signal)}`)
  });
  healthState = { ready: true, endpoint };
} catch (error) {
  console.error(`startup failed: runtime could not initialize (${(error as Error).message})`);
  console.error('GET /health reports not-ready until the runtime initializes; restart the process to retry.');
}

const sockets = new WebSocketServer({ server: http, maxPayload: 4096 });
sockets.on('connection', (ws: WebSocket) => {
  if (!runtime) {
    // No runtime yet: refuse the multiplayer transport instead of silently
    // accepting messages the runtime would never see.
    ws.close(1013, 'server not ready');
    return;
  }
  const active = runtime;
  const socket: RoomSocket = {
    send: data => ws.send(data),
    close: (code, reason) => ws.close(code, reason)
  };
  ws.on('message', data => {
    try {
      active.handleMessage(socket, JSON.parse(data.toString()));
    } catch {
      active.handleMessage(socket, null);
    }
  });
  ws.on('close', () => active.disconnect(socket));
});
