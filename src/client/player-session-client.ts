/**
 * Player session client (ticket 01; rewired onto the shared socket channel in
 * design-sweep ticket 02). Establishes a server-owned player session,
 * receives an opaque playerId and a separate opaque session credential, and
 * retains that credential for the current client lifetime only (in memory,
 * never web storage). On reconnect within the same lifetime it resumes the
 * existing session; on any identity/session failure it drops the credential
 * and returns the caller to identity setup.
 *
 * Presentation-only: this module never interprets battle state, never
 * implements rules logic, and trusts the server's identity responses as the
 * sole authority on session ownership.
 */
import type { ServerMsg } from '../net/protocol.js';
import { type ConnectionFailureKind, type HttpProbeResult } from './connection-diagnostics.js';
import { SocketChannel, cappedBackoffPolicy, DEFAULT_RECONNECT_BASE_MS, DEFAULT_RECONNECT_MAX_MS, type ClientClock, type ClientSocketFactory } from './socket-channel.js';

/** Client-visible player session lifecycle. */
export type PlayerSessionState =
  | { status: 'idle' }
  | { status: 'connecting' }
  | { status: 'established'; playerId: string }
  | { status: 'identity-error'; reason: string; message: string; recovery: RecoveryPath }
  | { status: 'connection-failed'; kind: ConnectionFailureKind; message: string };

/**
 * Recovery path for an identity failure (ticket 04): distinct from Room or
 * battle failures, which the battle client handles with its own error state.
 * Every identity failure returns the player to identity setup — a fresh
 * establishment — because the server tombstones ended sessions explicitly.
 */
export type RecoveryPath = 'establish';

export interface PlayerSessionClientOptions {
  /** WebSocket endpoint of the authoritative server. */
  serverUrl: string;
  socketFactory: ClientSocketFactory;
  onStateChange: (state: PlayerSessionState) => void;
  /**
   * Optional HTTP health probe (ticket 05): when the socket closes before
   * any server message arrives, the probe classifies why — server
   * unavailable, wrong HTTP service at the address, or WebSocket-only
   * failure. Without a probe the failure is classified as
   * ws-endpoint-unavailable (transport clearly failed; cause unknown).
   */
  httpProbe?: () => Promise<HttpProbeResult>;
  /** Injectable timer source for deterministic reconnect tests; browsers default to real timers. */
  clock?: ClientClock;
}

const realClock: ClientClock = { schedule: (fn, delayMs) => { setTimeout(fn, delayMs); } };

export class PlayerSessionClient {
  private readonly options: PlayerSessionClientOptions;
  private readonly channel: SocketChannel<ServerMsg>;
  /**
   * The opaque session credential, retained for the current client lifetime
   * only. Dropped on any identity failure so a fresh establishment starts
   * over; never persisted to storage in this milestone.
   */
  private credential: string | null = null;
  private playerId: string | null = null;

  constructor(options: PlayerSessionClientOptions) {
    this.options = options;
    this.channel = new SocketChannel<ServerMsg>({
      socketFactory: options.socketFactory,
      clock: options.clock ?? realClock,
      joinUrl: () => options.serverUrl,
      serverUrl: options.serverUrl,
      ...(options.httpProbe ? { httpProbe: options.httpProbe } : {}),
      // Design-sweep ticket 02: a session-socket drop used to strand the
      // player in identity setup on a transient blip. It now retries with the
      // same capped backoff BattleClient uses, re-sending whichever handshake
      // fits current state on every reconnect open.
      reconnectPolicy: cappedBackoffPolicy(DEFAULT_RECONNECT_BASE_MS, DEFAULT_RECONNECT_MAX_MS),
      onConnecting: () => this.setState({ status: 'connecting' }),
      onOpen: socket => {
        const request = this.credential
          ? { t: 'session_resume', credential: this.credential }
          : { t: 'session_establish' };
        socket.send(JSON.stringify(request));
      },
      onMessage: message => this.onMessage(message),
      onParseError: () => this.fail('invalid_message', 'unparseable server message'),
      onUnreachable: ({ kind, message }) => this.setState({ status: 'connection-failed', kind, message })
    });
  }

  /**
   * Connects and establishes or resumes the session: with a retained
   * credential it resumes (retry-safe, no second identity); without one it
   * establishes a new session. Call again after an identity failure to
   * return to a clean establishment.
   */
  connect(): void {
    this.channel.connect();
  }

  /** Establishes a fresh session regardless of any retained credential. */
  establish(): void {
    this.credential = null;
    this.playerId = null;
    this.channel.connect();
  }

  stop(): void {
    this.channel.stop();
  }

  /** The authoritative playerId from the last successful establishment/resume. */
  currentPlayerId(): string | null {
    return this.playerId;
  }

  /** The retained opaque session credential for this lifetime, if any. */
  currentCredential(): string | null {
    return this.credential;
  }

  /** True while this client lifetime holds a live session credential. */
  hasCredential(): boolean {
    return this.credential !== null;
  }

  /** Routes one authoritative identity message into client state. */
  private onMessage(message: ServerMsg): void {
    switch (message.t) {
      case 'session_established': {
        // Server-issued identity: backoff and failure-report dedup restart
        // from scratch, and the credential is retained for this lifetime.
        this.channel.confirmHealthy();
        this.credential = message.credential;
        this.playerId = message.playerId;
        this.setState({ status: 'established', playerId: message.playerId });
        break;
      }
      case 'session_resumed': {
        this.channel.confirmHealthy();
        this.playerId = message.playerId;
        this.setState({ status: 'established', playerId: message.playerId });
        break;
      }
      case 'identity_error':
        this.fail(message.reason, message.message);
        break;
      case 'error':
        this.fail('invalid_message', message.message);
        break;
      default:
        break;
    }
  }

  /** Identity/session failure: drop the credential, return to identity setup. */
  private fail(reason: string, messageText: string): void {
    this.credential = null;
    this.playerId = null;
    this.setState({ status: 'identity-error', reason, message: messageText, recovery: 'establish' });
  }

  private setState(state: PlayerSessionState): void {
    this.options.onStateChange(state);
  }
}
