/**
 * The client's one connection to the server. It owns the Player session
 * (establish or resume on every open), carries lobby and battle traffic, and
 * numbers intents. Every server message is handed to the caller; the lobby
 * flow reducer decides what it means for the screen.
 *
 * The session credential lives in `sessionStorage`, so a reload in the same
 * tab resumes the same player while each tab stays a separate player. An
 * identity failure drops the credential and establishes a fresh session on
 * the same connection; a name change starts a fresh session on a new one.
 *
 * Presentation-only: this module never interprets battle state. All
 * environment collaborators (socket factory, timers, storage, HTTP probe) are
 * injected, so it is testable headlessly.
 */
import type { Intent } from '../rules/types.js';
import type { LobbyMsg, ServerMsg } from '../net/protocol.js';
import type { ConnectionFailureKind, HttpProbeResult } from './connection-diagnostics.js';
import { SocketChannel, cappedBackoffPolicy, DEFAULT_RECONNECT_BASE_MS, DEFAULT_RECONNECT_MAX_MS, type ClientClock, type ClientSocketFactory } from './socket-channel.js';

/** Web storage surface for the session credential (the browser's `sessionStorage`). */
export interface CredentialStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const CREDENTIAL_KEY = 'darkest-age:session-credential';

/** Identity failures that mean the stored session is gone for good. */
const LOST_SESSION_REASONS: ReadonlySet<string> = new Set(['session_expired', 'session_terminated', 'invalid_credential', 'no_session']);

/** What the connection reports to its caller. */
export type ConnectionEvent =
  /** An open attempt started (first connect, a reconnect, or a new session). */
  | { kind: 'connecting' }
  /** The live connection dropped; a reconnect follows with capped backoff. */
  | { kind: 'dropped' }
  /** The server could not be reached: a classified, player-readable diagnostic. */
  | { kind: 'unreachable'; failure: ConnectionFailureKind; message: string }
  | { kind: 'message'; message: ServerMsg };

export interface ConnectionClientOptions {
  /** WebSocket endpoint of the authoritative server (see `deriveServerUrl`). */
  serverUrl: string;
  socketFactory: ClientSocketFactory;
  clock: ClientClock;
  storage: CredentialStorage;
  /** The display name sent with every session establishment. */
  displayName: () => string | null;
  /** Classifies a connection that closes before the server answers. */
  httpProbe?: () => Promise<HttpProbeResult>;
  /** Abandons an open attempt the endpoint never answers (see `SocketChannelOptions`). */
  openTimeoutMs?: number;
  onEvent: (event: ConnectionEvent) => void;
}

/**
 * Resolves the multiplayer WebSocket endpoint: the documented `?server=`
 * query override wins verbatim (split client/server development); otherwise
 * the endpoint is the served page origin at `/ws`, with `ws` or `wss`
 * matching the page protocol. The server accepts the handshake on any path;
 * `/ws` is what the Vite dev server proxies to the game server.
 */
export function deriveServerUrl(search: string, pageOrigin: string): string {
  const override = new URLSearchParams(search).get('server');
  if (override) return override;
  const page = new URL(pageOrigin);
  const scheme = page.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${page.host}/ws`;
}

export class ConnectionClient {
  private readonly options: ConnectionClientOptions;
  private readonly channel: SocketChannel<ServerMsg>;
  /** Monotonically increasing intent sequence number for this client. */
  private nextSeq = 0;

  constructor(options: ConnectionClientOptions) {
    this.options = options;
    this.channel = new SocketChannel<ServerMsg>({
      socketFactory: options.socketFactory,
      clock: options.clock,
      endpointUrl: () => options.serverUrl,
      serverUrl: options.serverUrl,
      ...(options.httpProbe ? { httpProbe: options.httpProbe } : {}),
      ...(options.openTimeoutMs !== undefined ? { openTimeoutMs: options.openTimeoutMs } : {}),
      reconnectPolicy: cappedBackoffPolicy(DEFAULT_RECONNECT_BASE_MS, DEFAULT_RECONNECT_MAX_MS),
      onConnecting: () => options.onEvent({ kind: 'connecting' }),
      // Every open re-sends whichever handshake fits: resume a stored session, else establish.
      onOpen: socket => {
        const credential = this.credential();
        socket.send(JSON.stringify(credential ? { t: 'session_resume', credential } : this.establishMessage()));
      },
      onMessage: message => this.onMessage(message),
      onParseError: () => options.onEvent({ kind: 'message', message: { t: 'error', message: 'unparseable server message' } }),
      onUnreachable: ({ kind, message }) => options.onEvent({ kind: 'unreachable', failure: kind, message }),
      onClose: () => options.onEvent({ kind: 'dropped' })
    });
  }

  connect(): void {
    this.channel.connect();
  }

  /** Stops the reconnect loop (e.g. on page unload). */
  stop(): void {
    this.channel.stop();
  }

  /**
   * Starts a fresh session on a new connection, e.g. after a name change:
   * re-establishing on a bound connection would return the same session.
   * The old seatless session simply expires on the server.
   */
  renewSession(): void {
    this.options.storage.removeItem(CREDENTIAL_KEY);
    this.channel.reopen();
  }

  /** Sends one lobby message; false when there is no live connection. */
  send(message: LobbyMsg): boolean {
    return this.channel.send(JSON.stringify(message));
  }

  /** Submits one player intent with the next sequence number; false when there is no live connection. */
  submitIntent(intent: Intent): boolean {
    if (!this.channel.connected) return false;
    const seq = ++this.nextSeq;
    return this.channel.send(JSON.stringify({ t: 'intent', seq, intent }));
  }

  // --- internals ---

  private credential(): string | null {
    return this.options.storage.getItem(CREDENTIAL_KEY);
  }

  private establishMessage(): { t: 'session_establish'; displayName?: string } {
    const displayName = this.options.displayName();
    return displayName ? { t: 'session_establish', displayName } : { t: 'session_establish' };
  }

  private onMessage(message: ServerMsg): void {
    switch (message.t) {
      case 'session_established':
        // The server confirmed our identity: backoff and failure-report dedup restart.
        this.channel.confirmHealthy();
        this.options.storage.setItem(CREDENTIAL_KEY, message.credential);
        break;
      case 'session_resumed':
        this.channel.confirmHealthy();
        break;
      case 'identity_error':
        // A stored credential the server calls malformed is as lost as an
        // expired one; without one stored there is nothing to drop, and
        // re-sending the same establish would only loop.
        if (LOST_SESSION_REASONS.has(message.reason) || (message.reason === 'invalid_message' && this.credential() !== null)) {
          // The stored session is gone: start a fresh one on this connection.
          this.options.storage.removeItem(CREDENTIAL_KEY);
          this.channel.send(JSON.stringify(this.establishMessage()));
        }
        break;
      default:
        break;
    }
    this.options.onEvent({ kind: 'message', message });
  }
}
