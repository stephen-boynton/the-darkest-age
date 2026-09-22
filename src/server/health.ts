/**
 * Health/readiness endpoint seam (LAN playtest ticket 02).
 *
 * Pure response construction and request routing for the HTTP health
 * boundary. The server entrypoint (src/server/index.ts) supplies a
 * `HealthState` from its own lifecycle — this module never touches the
 * runtime, the clock, or the network.
 *
 * Documented contract:
 *   - Paths: `GET /health` or `GET /healthz` (HEAD also accepted and replies
 *     with headers only). Other methods on these paths are answered by the
 *     caller (typically 405) via {@link isHealthPath}.
 *   - Ready: HTTP 200 with the stable JSON shape below.
 *   - Not ready: HTTP 503 with the same shape plus a `reason` string.
 *   - Content type is always `application/json; charset=utf-8` — even for
 *     failures — so browsers, scripts, and checklists can verify reliably.
 *
 * The body reports the effective development contract metadata only
 * (endpoint config from ticket 01). It never exposes room contents, player
 * identity, credentials, reconnect tokens, battle views, seeds, deck order,
 * or any hidden information, so the response is safe to view on a shared
 * LAN.
 */
import type { EndpointConfig } from './endpoint-config.js';

const SERVICE_NAME = 'the-darkest-age';
const HEALTH_CONTENT_TYPE = 'application/json; charset=utf-8';

/** Paths served by the health boundary. */
const HEALTH_PATHS = new Set(['/health', '/healthz']);
const HEALTH_METHODS = new Set(['GET', 'HEAD']);

/** True when the path targets the health boundary (with any query string). */
export function isHealthPath(pathWithQuery: string): boolean {
  const path = pathWithQuery.split('?', 1)[0]!;
  return HEALTH_PATHS.has(path);
}

/**
 * True when the request is servable by the health boundary (health path with
 * any query string, GET or HEAD only). Callers use {@link isHealthPath} to
 * answer other methods on health paths (e.g. 405) instead of falling through.
 */
export function isHealthRequest(method: string, pathWithQuery: string): boolean {
  return HEALTH_METHODS.has(method.toUpperCase()) && isHealthPath(pathWithQuery);
}

/** Lifecycle state of the server process at the moment of the request. */
export type HealthState =
  | { ready: true; endpoint: EndpointConfig }
  | { ready: false; endpoint?: EndpointConfig; reason: string };

interface HealthBody {
  service: string;
  ready: boolean;
  endpoint?: EndpointConfig;
  reason?: string;
}

/** Build the HTTP response (status, content type, JSON body) for a state. */
export function buildHealthResponse(state: HealthState): {
  status: number;
  contentType: string;
  body: string;
} {
  const body: HealthBody = {
    service: SERVICE_NAME,
    ready: state.ready
  };
  if (state.endpoint) body.endpoint = state.endpoint;
  if (!state.ready && state.reason) body.reason = state.reason;

  return {
    status: state.ready ? 200 : 503,
    contentType: HEALTH_CONTENT_TYPE,
    body: JSON.stringify(body)
  };
}
