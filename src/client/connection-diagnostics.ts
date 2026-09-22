/**
 * Client connection diagnostics (LAN playtest ticket 05). When the
 * multiplayer transport cannot be established, the client classifies the
 * failure into one of four player-actionable classes:
 *
 *   - `server-unavailable` — nothing answers at the address at all (server
 *     not running, wrong address, offline). The HTTP health probe gets no
 *     answer.
 *   - `http-page-unavailable` — something answers HTTP at the address, but
 *     it is not The Darkest Age server (wrong port, foreign service).
 *   - `ws-endpoint-unavailable` — the game server's HTTP side is up, but
 *     the WebSocket handshake fails (wrong `?server=` override, scheme
 *     mismatch, path change).
 *   - `room-rejected` — transport is fine; the server refused the join or
 *     the identity at the application level (server-provided message).
 *
 * Messages are player-readable and expose only the address the player
 * already knows — never credentials, tokens, seeds, bind configuration, or
 * other server internals.
 *
 * Pure and injectable: probes take a fetch-like function and clients hand
 * in the classified kinds, so everything is testable headlessly with
 * deterministic fixtures (no network, no timers).
 */

/** Which failure class a connection problem belongs to. */
export type ConnectionFailureKind =
  | 'server-unavailable'
  | 'http-page-unavailable'
  | 'ws-endpoint-unavailable'
  | 'room-rejected';

/** Outcome of probing the game server's HTTP health endpoint. */
export interface HttpProbeResult {
  /** Anything answered at all on HTTP (network success). */
  reachable: boolean;
  /** The answer is the game server's health endpoint. */
  gameHealth: boolean;
}

/**
 * Classifies an HTTP health probe result into the failure kind it implies.
 * A reachable-but-not-game answer means the address is wrong or occupied by
 * another service; a reachable game server means only the WebSocket side
 * failed; no answer at all means the server is not running/reachable.
 */
export function classifyHttpProbe(result: HttpProbeResult): ConnectionFailureKind {
  if (!result.reachable) return 'server-unavailable';
  if (!result.gameHealth) return 'http-page-unavailable';
  return 'ws-endpoint-unavailable';
}

/**
 * Maps a WebSocket endpoint (`ws://host:port`, optionally with a path) onto
 * the game server's HTTP health endpoint (`/health`, ticket 02) so the
 * client can probe the same address it tried to open a socket to.
 */
export function healthUrlFor(serverUrl: string): string {
  const url = new URL(serverUrl);
  const scheme = url.protocol === 'wss:' ? 'https:' : 'http:';
  return `${scheme}//${url.host}/health`;
}

/** The minimal fetch-like surface the probe needs. */
export type HttpFetch = (url: string) => Promise<{ status: number; body: string }>;

/**
 * Probes the game health endpoint through an injected fetch-like function.
 * Any thrown error (refused, timeout, DNS failure) means nothing answered;
 * any HTTP answer is inspected only for the stable `service` name from the
 * documented health contract (ticket 02) — never for internals.
 */
export async function probeGameHealth(fetchImpl: HttpFetch, healthUrl: string): Promise<HttpProbeResult> {
  let body: string;
  try {
    ({ body } = await fetchImpl(healthUrl));
  } catch {
    return { reachable: false, gameHealth: false };
  }
  try {
    const parsed = JSON.parse(body) as { service?: unknown };
    return { reachable: true, gameHealth: parsed.service === 'the-darkest-age' };
  } catch {
    return { reachable: true, gameHealth: false };
  }
}

/** The player-readable message for one failure class. */
export function describeFailure(kind: ConnectionFailureKind, detail: string): string {
  switch (kind) {
    case 'server-unavailable':
      return `Could not reach the game server at ${detail}. Ask the host to confirm the server is running and that the address is correct, then retry.`;
    case 'http-page-unavailable':
      return `${detail} answered, but it is not running the game server. Check the address — the port may be wrong or another service is using it.`;
    case 'ws-endpoint-unavailable':
      return `The game server page at ${detail} is up, but the multiplayer connection failed. If this page uses a ?server= override, make sure it matches the host's advertised address exactly.`;
    case 'room-rejected':
      return `The server refused the connection: ${detail}`;
  }
}

/** The host:port portion of a ws/http URL for player-facing messages. */
export function hostOf(serverUrl: string): string {
  try {
    return new URL(serverUrl).host;
  } catch {
    return serverUrl;
  }
}

/**
 * Shared endpoint-failure classification used by both clients (ticket 05):
 * runs the optional HTTP health probe and turns its result plus the known
 * server address into one failure kind and one player-readable message.
 * A missing or failing probe falls back to ws-endpoint-unavailable — the
 * transport clearly failed; the HTTP-side cause is then unknown.
 */
export async function classifyEndpointFailure(
  httpProbe: (() => Promise<HttpProbeResult>) | undefined,
  serverUrl: string
): Promise<{ kind: ConnectionFailureKind; message: string }> {
  const address = hostOf(serverUrl);
  let kind: ConnectionFailureKind;
  try {
    kind = httpProbe ? classifyHttpProbe(await httpProbe()) : 'ws-endpoint-unavailable';
  } catch {
    kind = 'ws-endpoint-unavailable';
  }
  return { kind, message: describeFailure(kind, address) };
}
