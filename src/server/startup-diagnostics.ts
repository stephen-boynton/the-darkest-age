/**
 * Startup diagnostics seam (LAN playtest ticket 03).
 *
 * Pure construction of the server's startup output: a concise structured
 * banner a host can read from a terminal and copy to players, and actionable
 * failure formatting for every startup failure path. This module never opens
 * a socket, inspects machine network state, or touches the runtime — the
 * bootstrap (src/server/bootstrap.ts) supplies the effective endpoint config
 * and the failure details.
 *
 * Diagnostics report the EFFECTIVE configuration (ticket 01), not merely the
 * requested values, and never include credentials, tokens, hidden battle
 * data, or any other secret — safe ownership-signal rules (ticket 04 of the
 * matchmaking epic) remain in force.
 */
import type { EndpointConfig } from './endpoint-config.js';

/** Categories of startup failure, each with its own actionable guidance. */
export type StartupFailureKind = 'config' | 'bind' | 'runtime';

/**
 * Build the startup banner: one line per fact, in a stable order.
 *
 * Contains the effective listening address and port, the browser URL, the
 * WebSocket endpoint, an explicit loopback-only vs LAN-accessible statement,
 * and the development-only limitations banner.
 */
export function buildStartupBanner(endpoint: EndpointConfig): string[] {
  const lines: string[] = [];
  const listening = `listening on ${endpoint.bindHost}:${endpoint.port}`;
  if (endpoint.bindScope === 'loopback') {
    lines.push(listening + ' (loopback only — reachable from this machine, not LAN-accessible)');
  } else {
    lines.push(listening + ' (LAN-accessible)');
  }
  lines.push(`browser URL: ${endpoint.browserOrigin}`);
  lines.push(`WebSocket endpoint: ${endpoint.wsUrl}`);
  lines.push(
    'development server: sessions and seat ownership are process-local; a restart loses them (no durable recovery)'
  );
  lines.push(
    'development contract: no TLS, no authentication, no persistence, and no scaling — not a production deployment'
  );
  return lines;
}

/** True when `error` reports that the port is already occupied. */
function isPortInUse(error: unknown): boolean {
  const code = (error as { code?: string } | undefined)?.code;
  return code === 'EADDRINUSE';
}

/**
 * Format one startup failure as an actionable message a host can act on:
 * choose another port / stop the conflicting process / fix the config value
 * / restart to retry. Messages carry outcome metadata only — never secrets.
 */
/** Default client origin port (the Vite dev server serves the page on 5173). */
export const DEFAULT_CLIENT_PORT = 5173;

export interface EntryUrls {
  /** URL a host copies for the local machine (loopback). */
  hostUrl: string;
  /** URL a host copies for a second device on the LAN. */
  lanUrl: string;
}

/**
 * Build the two copy-paste entry URLs into the lobby: one for the host
 * machine (localhost) and one for a second device on the LAN. Both open the
 * Vite client, whose dev server proxies the page origin's `/ws` to this game
 * server, so the URLs carry no `?server=` override and a second device only
 * needs to reach the client port. Players then create or join a room.
 *
 * Pure: derives the LAN host from the effective WebSocket endpoint and never
 * inspects machine network state.
 */
export function buildEntryUrls(endpoint: EndpointConfig, options: { clientPort?: number } = {}): EntryUrls {
  const clientPort = options.clientPort ?? DEFAULT_CLIENT_PORT;
  const lanHost = new URL(endpoint.wsUrl).hostname;
  const makeEntry = (host: string) => `http://${host}:${clientPort}/`;
  return {
    hostUrl: makeEntry('localhost'),
    lanUrl: makeEntry(lanHost)
  };
}

/** Line-formatted copy-paste block for the two entry URLs. */
export function buildEntryBanner(urls: EntryUrls): string[] {
  return [
    'lobby URLs (open one per device, then create or join a room):',
    `  host: ${urls.hostUrl}`,
    `  lan:  ${urls.lanUrl}`
  ];
}

export function formatStartupFailure(kind: StartupFailureKind, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  switch (kind) {
    case 'config':
      return `startup failed: invalid configuration — ${detail} — fix the value and restart the server`;
    case 'bind': {
      if (isPortInUse(error)) {
        const port = /:(\d+)\b/.exec(detail)?.[1] ?? 'the configured port';
        return (
          `startup failed: port ${port} is already in use — ` +
          'stop the process listening on that port, or choose another port (set TDA_PORT or PORT)'
        );
      }
      return (
        `startup failed: could not bind the listener (${detail}) — ` +
        'choose another port (TDA_PORT or PORT) or a different bind host (TDA_BIND_HOST) and retry'
      );
    }
    case 'runtime':
      return (
        `startup failed: runtime could not initialize (${detail}) — ` +
        'GET /health reports not-ready until the runtime initializes; fix the cause and restart the process to retry'
      );
  }
}
