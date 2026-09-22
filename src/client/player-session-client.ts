/**
 * Player session client (ticket 01). Establishes a server-owned player
 * session, receives an opaque playerId and a separate opaque session
 * credential, and retains that credential for the current client lifetime
 * only (in memory, never web storage). On reconnect within the same lifetime
 * it resumes the existing session; on any identity/session failure it drops
 * the credential and returns the caller to identity setup.
 *
 * Presentation-only: this module never interprets battle state, never
 * implements rules logic, and trusts the server's identity responses as the
 * sole authority on session ownership.
 */
import type { ClientSocket, ClientSocketFactory } from './battle-client.js';
import type { ServerMsg } from '../net/protocol.js';
import { classifyHttpProbe, describeFailure, hostOf, type ConnectionFailureKind, type HttpProbeResult } from './connection-diagnostics.js';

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
}

export class PlayerSessionClient {
  private readonly options: PlayerSessionClientOptions;
  private socket: ClientSocket | null = null;
  /**
   * The opaque session credential, retained for the current client lifetime
   * only. Dropped on any identity failure so a fresh establishment starts
   * over; never persisted to storage in this milestone.
   */
  private credential: string | null = null;
  private playerId: string | null = null;
  private stopped = false;

  constructor(options: PlayerSessionClientOptions) {
    this.options = options;
  }

  /**
   * Connects and establishes or resumes the session: with a retained
   * credential it resumes (retry-safe, no second identity); without one it
   * establishes a new session. Call again after an identity failure to
   * return to a clean establishment.
   */
  connect(): void {
    this.stopped = false;
    this.open();
  }

  /** Establishes a fresh session regardless of any retained credential. */
  establish(): void {
    this.credential = null;
    this.playerId = null;
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    this.socket?.close();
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

  private open(): void {
    this.setState({ status: 'connecting' });
    const socket = this.options.socketFactory(this.options.serverUrl);
    this.socket = socket;
    let heardFromServer = false;
    let reportedFailure = false;
    socket.onopen = () => {
      const request = this.credential
        ? { t: 'session_resume', credential: this.credential }
        : { t: 'session_establish' };
      socket.send(JSON.stringify(request));
    };
    socket.onmessage = event => { heardFromServer = true; this.onMessage(event.data); };
    socket.onclose = () => {
      this.socket = null;
      if (this.stopped) return;
      if (heardFromServer || reportedFailure) return;
      reportedFailure = true;
      void this.reportEndpointFailure();
    };
  }

  /**
   * The transport died before the server said anything: probe the game's
   * HTTP health endpoint (ticket 02) to classify why, and surface an
   * actionable player-readable diagnostic. No identity mutation is sent
   * before transport readiness, so session state stays untouched.
   */
  private async reportEndpointFailure(): Promise<void> {
    const address = hostOf(this.options.serverUrl);
    const kind = this.options.httpProbe
      ? classifyHttpProbe(await this.options.httpProbe())
      : 'ws-endpoint-unavailable';
    this.setState({ status: 'connection-failed', kind, message: describeFailure(kind, address) });
  }

  /** Routes one authoritative identity message into client state. */
  private onMessage(data: string): void {
    let message: ServerMsg;
    try {
      message = JSON.parse(data) as ServerMsg;
    } catch {
      this.fail('invalid_message', 'unparseable server message');
      return;
    }
    switch (message.t) {
      case 'session_established': {
        // Server-issued identity: retain the credential for this lifetime.
        this.credential = message.credential;
        this.playerId = message.playerId;
        this.setState({ status: 'established', playerId: message.playerId });
        break;
      }
      case 'session_resumed': {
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
