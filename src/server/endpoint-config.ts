/**
 * Server endpoint configuration seam (LAN playtest ticket 01).
 *
 * A pure, injectable resolver that turns environment/CLI-style string input
 * into one effective LAN endpoint contract: bind host, port, and the
 * advertised browser and WebSocket endpoints. Invalid or incompatible input
 * fails with an actionable message before any listener opens — this module
 * never opens a socket, reads the clock, or inspects machine network state.
 *
 * Input precedence (documented and deterministic):
 *   1. `TDA_WS_URL` — explicit browser WebSocket endpoint override (split
 *      deployment). Must be an absolute `ws://` or `wss://` URL with a single
 *      path segment.
 *   2. `TDA_CLIENT_ORIGIN` — split-deployment browser origin override. Must be
 *      an absolute `http://` or `https://` URL; its port (when present) must
 *      agree with the resolved port, and an `https` origin selects `wss` for
 *      the default ws endpoint.
 *   3. `TDA_BIND_HOST` — explicit bind host (wins over the loopback flag).
 *   4. `TDA_LOOPBACK_ONLY=1` — bind `127.0.0.1` instead of the LAN default.
 *   5. `TDA_PORT`, then `PORT` — otherwise 8787.
 *
 * Defaults: bind `0.0.0.0` (LAN-capable), port 8787, plain `http` dev
 * contract, ws endpoint derived from the server origin at path `/ws`.
 *
 * Advertised URLs: `browserOrigin` and `wsUrl` are what hosts and players
 * should use. By default they are expressed against the bind host; callers
 * (startup diagnostics, ticket 03) may inject an `advertiseHost` (e.g. the
 * machine's LAN address) to make the advertised URLs directly usable without
 * changing the bind. Diagnostics report the effective bind, not merely the
 * requested value.
 */

const DEFAULT_PORT = 8787;
const DEFAULT_WS_PATH = '/ws';
const LOOPBACK_HOST = '127.0.0.1';
const WILDCARD_HOST = '0.0.0.0';

export type BindScope = 'lan' | 'loopback';

export interface EndpointConfig {
  /** Interface the server binds. */
  bindHost: string;
  /** Whether the effective bind reaches the LAN or only loopback. */
  bindScope: BindScope;
  port: number;
  /** Page protocol of the effective dev contract ('http' by default). */
  protocol: 'http' | 'https';
  /** Browser origin players should open. */
  browserOrigin: string;
  /** Full WebSocket endpoint the client should connect to. */
  wsUrl: string;
  /** Path component of the WebSocket endpoint. */
  wsPath: string;
}

/** Configuration failure with a message a host can act on. */
export class EndpointConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EndpointConfigError';
  }
}

function readPort(env: Record<string, string | undefined>): number {
  const raw = env['TDA_PORT'] ?? env['PORT'];
  if (raw === undefined) return DEFAULT_PORT;
  const value = Number(raw);
  if (!Number.isInteger(value)) {
    throw new EndpointConfigError(
      `${env['TDA_PORT'] !== undefined ? 'TDA_PORT' : 'PORT'} must be an integer between 1 and 65535, got '${raw}'`
    );
  }
  if (value < 1 || value > 65535) {
    throw new EndpointConfigError(
      `${env['TDA_PORT'] !== undefined ? 'TDA_PORT' : 'PORT'} must be an integer between 1 and 65535, got ${value}`
    );
  }
  return value;
}

const BIND_HOST_PATTERN = /^[A-Za-z0-9._-]+$|^[0-9A-Fa-f:]+$/;

function readBindHost(env: Record<string, string | undefined>): { bindHost: string; bindScope: BindScope } {
  const explicit = env['TDA_BIND_HOST'];
  if (explicit !== undefined) {
    if (explicit.length === 0 || !BIND_HOST_PATTERN.test(explicit)) {
      throw new EndpointConfigError(
        `TDA_BIND_HOST must be a bare hostname or IP address (e.g. '0.0.0.0', '192.168.1.10'), got '${explicit}'`
      );
    }
    return { bindHost: explicit, bindScope: isLoopback(explicit) ? 'loopback' : 'lan' };
  }
  if (env['TDA_LOOPBACK_ONLY'] === '1') {
    return { bindHost: LOOPBACK_HOST, bindScope: 'loopback' };
  }
  return { bindHost: WILDCARD_HOST, bindScope: 'lan' };
}

function isLoopback(host: string): boolean {
  return host === '127.0.0.1' || host === '::1' || host.toLowerCase() === 'localhost';
}

function parsePortIn(origin: URL, label: string): number | undefined {
  const port = origin.port === '' ? undefined : Number(origin.port);
  if (port !== undefined && !Number.isInteger(port)) {
    throw new EndpointConfigError(`${label} has an invalid port '${origin.port}'`);
  }
  return port;
}

const DEFAULT_PORTS: Record<'http' | 'https', number> = { http: 80, https: 443 };

function defaultPort(protocol: 'http' | 'https'): number {
  return DEFAULT_PORTS[protocol];
}

/** Parse `raw` as an absolute URL on one of `schemes`, with an actionable message on failure. */
function parseAbsoluteUrl(
  raw: string,
  label: 'TDA_CLIENT_ORIGIN' | 'TDA_WS_URL',
  schemes: string[],
  example: string
): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new EndpointConfigError(`${label} must be an absolute ${schemes.join('/')} URL (e.g. '${example}'), got '${raw}'`);
  }
  if (!schemes.includes(parsed.protocol)) {
    throw new EndpointConfigError(`${label} must be an absolute ${schemes.join('/')} URL (e.g. '${example}'), got '${raw}'`);
  }
  return parsed;
}

function readClientOrigin(
  env: Record<string, string | undefined>
): { origin?: URL; protocol: 'http' | 'https' } {
  const raw = env['TDA_CLIENT_ORIGIN'];
  if (raw === undefined) return { protocol: 'http' };
  const parsed = parseAbsoluteUrl(raw, 'TDA_CLIENT_ORIGIN', ['http:', 'https:'], 'http://192.168.1.10:5173');
  if (parsed.pathname !== '/' && parsed.pathname !== '') {
    throw new EndpointConfigError(`TDA_CLIENT_ORIGIN must be an origin only (no path or query), got '${raw}'`);
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    throw new EndpointConfigError(`TDA_CLIENT_ORIGIN must be an origin only (no path or query), got '${raw}'`);
  }
  return { origin: parsed, protocol: parsed.protocol === 'https:' ? 'https' : 'http' };
}

function readWsUrl(
  env: Record<string, string | undefined>,
  port: number,
  protocol: 'http' | 'https'
): { url?: URL } {
  const raw = env['TDA_WS_URL'];
  if (raw === undefined) return {};
  const parsed = parseAbsoluteUrl(raw, 'TDA_WS_URL', ['ws:', 'wss:'], 'ws://192.168.1.10:8787/ws');
  if (parsed.pathname.split('/').filter(Boolean).length > 1) {
    throw new EndpointConfigError(`TDA_WS_URL must have a single path segment (e.g. 'ws://host:8787/ws'), got '${raw}'`);
  }
  const wsPort = parsePortIn(parsed, 'TDA_WS_URL');
  if (wsPort !== undefined && wsPort !== port) {
    throw new EndpointConfigError(
      `TDA_WS_URL port ${wsPort} disagrees with the resolved server port ${port}; point TDA_WS_URL at the port the server actually listens on, or change TDA_PORT to ${wsPort}`
    );
  }
  const wsSecure = parsed.protocol === 'wss:';
  if (protocol === 'https' && !wsSecure) {
    throw new EndpointConfigError(
      `TDA_WS_URL uses plain 'ws://' while the page is served over https; the browser requires 'wss://' for a secure page, so change TDA_WS_URL to 'wss://${parsed.host}${parsed.pathname}'`
    );
  }
  if (protocol === 'http' && wsSecure) {
    throw new EndpointConfigError(
      `TDA_WS_URL uses 'wss://' while the development contract is plain http; this development contract has no TLS, so use 'ws://${parsed.host}${parsed.pathname}' instead`
    );
  }
  return { url: parsed };
}

function originOf(config: { protocol: 'http' | 'https'; port: number; host: string }): string {
  const scheme = config.protocol === 'https' ? 'https' : 'http';
  const portPart = config.port === defaultPort(config.protocol) ? '' : `:${config.port}`;
  return `${scheme}://${config.host}${portPart}`;
}

/**
 * Resolve one effective endpoint contract, or throw an actionable
 * `EndpointConfigError`. Pure: the caller supplies the environment record.
 */
export function resolveEndpointConfig(
  env: Record<string, string | undefined>,
  options: { advertiseHost?: string } = {}
): EndpointConfig {
  const port = readPort(env);
  const { bindHost, bindScope } = readBindHost(env);
  const { origin, protocol } = readClientOrigin(env);
  const { url: wsOverride } = readWsUrl(env, port, protocol);

  const advertiseHost = options.advertiseHost ?? bindHost;
  const browserOrigin = origin
    ? origin.toString().replace(/\/$/, '')
    : originOf({ protocol, port, host: advertiseHost });

  const wsScheme = protocol === 'https' ? 'wss' : 'ws';
  const wsHost = wsOverride ? wsOverride.hostname : advertiseHost;
  const wsPort = wsOverride
    ? (wsOverride.port === '' ? defaultPort(protocol) : Number(wsOverride.port))
    : port;
  const wsPortPart = wsPort === defaultPort(protocol) ? '' : `:${wsPort}`;
  const wsPath = wsOverride ? (wsOverride.pathname === '/' ? DEFAULT_WS_PATH : wsOverride.pathname) : DEFAULT_WS_PATH;
  const wsUrl = `${wsScheme}://${wsHost}${wsPortPart}${wsPath}`;

  return { bindHost, bindScope, port, protocol, browserOrigin, wsUrl, wsPath };
}
