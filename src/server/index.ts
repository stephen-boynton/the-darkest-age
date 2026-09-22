import { createServer } from 'node:http';
import type { WebSocket } from 'ws';
import { WebSocketServer } from 'ws';
import { loadContentCatalog } from '../content/catalog.js';
import { RoomRuntime, type RoomSocket } from './room-runtime.js';

const port = Number(process.env.PORT ?? 8787);
const http = createServer((_request, response) => { response.writeHead(200); response.end('The Darkest Age server\n'); });

// The room runtime owns all lifecycle logic; this entry is a thin adapter that
// translates ws sockets into the socket-like interface and forwards messages.
// Safe structured ownership signals (ticket 04) are printed as one-line JSON:
// outcome metadata only — never credentials, secrets, or hidden battle data.
const runtime = new RoomRuntime({
  catalog: loadContentCatalog(),
  onSignal: signal => console.log(`[ownership] ${JSON.stringify(signal)}`)
});

const sockets = new WebSocketServer({ server: http, maxPayload: 4096 });
sockets.on('connection', (ws: WebSocket) => {
  const socket: RoomSocket = {
    send: data => ws.send(data),
    close: (code, reason) => ws.close(code, reason)
  };
  ws.on('message', data => {
    try {
      runtime.handleMessage(socket, JSON.parse(data.toString()));
    } catch {
      runtime.handleMessage(socket, null);
    }
  });
  ws.on('close', () => runtime.disconnect(socket));
});

http.listen(port, () => {
  console.log(`server listening on ${port}`);
  // Restart semantics (ticket 04): sessions and seat ownership live in this
  // process only. A restart loses them — reconnects fail with an identity
  // error and players establish fresh sessions. No durability or
  // cross-process recovery exists or is implied.
  console.log('development server: sessions and seat ownership are process-local; a restart loses them (no durable recovery)');
});
