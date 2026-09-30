/**
 * Dev-server entrypoint (thin adapter, LAN playtest ticket 03).
 *
 * All behavior — endpoint configuration, startup diagnostics, health
 * boundary, ws translation, failure semantics — lives in the testable
 * bootstrap seam (src/server/bootstrap.ts). This file only supplies the
 * real collaborators: the node HTTP listener, the ws transport, and the
 * room runtime.
 */
import { WebSocketServer } from 'ws';
import { loadContentCatalog } from '../content/catalog.js';
import { settings } from '../content/data/settings.js';
import { RoomRuntime } from './room-runtime.js';
import { productionDeps, startDevServer, type WsConnection } from './bootstrap.js';

startDevServer(
  productionDeps({
    createWebSocketServer: ({ httpServer, onConnection }) => {
      const sockets = new WebSocketServer({ server: httpServer as never, maxPayload: 4096 });
      sockets.on('connection', (conn: unknown) => onConnection(conn as WsConnection));
      return sockets;
    },
    createRuntime: () =>
      new RoomRuntime({
        catalog: loadContentCatalog(),
        settings,
        // Safe structured ownership signals (ticket 04): outcome metadata
        // only, printed as one-line JSON — never credentials or secrets.
        onSignal: signal => console.log(`[ownership] ${JSON.stringify(signal)}`)
      })
  })
);
