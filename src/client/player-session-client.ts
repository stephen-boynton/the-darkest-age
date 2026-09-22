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

/** Client-visible player session lifecycle. */
export type PlayerSessionState =
  | { status: 'idle' }
  | { status: 'connecting' }
  | { status: 'established'; playerId: string }
  | { status: 'identity-error'; reason: string; message: string; recovery: RecoveryPath };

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
    socket.onopen = () => {
      const request = this.credential
        ? { t: 'session_resume', credential: this.credential }
        : { t: 'session_establish' };
      socket.send(JSON.stringify(request));
    };
    socket.onmessage = event => this.onMessage(event.data);
    socket.onclose = () => {
      this.socket = null;
    };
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
