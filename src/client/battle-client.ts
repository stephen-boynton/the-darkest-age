/**
 * Client connection and intent loop (ticket 04). Presentation-only: this
 * module connects to the requested room, maintains the reconnect identity
 * (seat token persisted per room in web storage), routes authoritative
 * messages into client state, and submits player intents with monotonically
 * increasing sequence numbers. It never imports the rules resolver or the
 * session — battle state exists only as the server-provided view.
 *
 * All environment collaborators (URL query string, web storage, WebSocket
 * factory, timers) are injected or passed in, so browser-facing behavior is
 * testable headlessly.
 */
import type { Intent, Mode } from '../rules/types.js';
import type { BattleView } from '../session/battle-session.js';
import { roomPattern, validModes, type ServerMsg } from '../net/protocol.js';
import { classifyHttpProbe, describeFailure, hostOf, type ConnectionFailureKind, type HttpProbeResult } from './connection-diagnostics.js';

// Type-only imports: the client consumes session/rules *types* for rendering
// and intent shapes, never the resolver or session implementation. Enforced by
// the boundary test in test/battle-client.test.ts and ARCHITECTURE.md.

/** Web storage surface used to persist seat tokens per room. */
export interface TokenStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Injectable timer source so reconnect backoff is deterministic in tests. */
export interface ClientClock {
  schedule(fn: () => void, delayMs: number): void;
}

/** The minimal socket surface the client drives; the browser maps WebSocket onto this. */
export interface ClientSocket {
  send(data: string): void;
  close(): void;
  onopen: ((ev?: unknown) => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onclose: ((ev?: unknown) => void) | null;
}

export type ClientSocketFactory = (url: string) => ClientSocket;

/** Validated URL configuration: which server, room, and mode to join. */
export interface ClientConfig { serverUrl: string; roomId: string; mode: Mode }

const modes = validModes;

/**
 * Resolves the multiplayer WebSocket endpoint (LAN playtest ticket 04):
 * the documented `?server=` query override wins verbatim (split
 * client/server development); otherwise the endpoint is derived from the
 * served page origin, selecting `ws` or `wss` to match the page protocol so
 * hostname, port, and scheme stay consistent with how the page was loaded.
 * The override value must agree with the server's advertised WebSocket
 * endpoint (see `resolveEndpointConfig`, ticket 01). The derived default is
 * path-agnostic: the current server accepts the WebSocket handshake on any
 * path, so the derivation carries no path; if the server ever enforces
 * ticket 01's `/ws` path, both the derivation and the documented override
 * must grow it together.
 */
export function deriveServerUrl(search: string, pageOrigin: string): string {
  const override = new URLSearchParams(search).get('server');
  if (override) return override;
  const page = new URL(pageOrigin);
  const scheme = page.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${page.host}`;
}

/** Reads room, mode, and server URL from a query string and page origin (browser: location.search / location.origin). */
export function readClientConfig(search: string, pageOrigin: string): ClientConfig {
  const params = new URLSearchParams(search);
  const roomId = params.get('room') ?? '';
  if (!roomPattern.test(roomId)) throw new Error('room must match the protocol room pattern');
  const mode = params.get('mode') as Mode | null;
  if (!mode || !modes.includes(mode)) throw new Error('mode must be pve, coop, or pvp');
  return { serverUrl: deriveServerUrl(search, pageOrigin), roomId, mode };
}

export const TOKEN_KEY_PREFIX = 'darkest-age:token:';

/** Client state, driven entirely by server messages and connection events. */
export type BattleClientState =
  | { status: 'connecting' }
  | { status: 'joined'; seat: number }
  | { status: 'waiting'; seat: number; seats: { filled: number; needed: number } }
  | {
      status: 'active';
      seat: number;
      /** The server's authoritative view, stored by reference, never re-derived. */
      view: BattleView;
      validActions: unknown[];
      events: unknown[];
      ackSeq: number | null;
      turnMsRemaining: number | null;
      lastRejection: string | null;
    }
  | { status: 'error'; message: string }
  | { status: 'unreachable'; kind: ConnectionFailureKind; message: string };

export interface BattleClientOptions {
  /** Which server, room, and mode to join — the validated URL configuration. */
  config: ClientConfig;
  storage: TokenStorage;
  clock: ClientClock;
  socketFactory: ClientSocketFactory;
  /**
   * The current in-memory session credential (ticket 02): the join presents
   * it so the server validates session ownership before mutating any seat.
   * Null before establishment — the join is then refused with an identity
   * error rather than mutating room state.
   */
  credential: () => string | null;
  /**
   * Optional HTTP health probe (ticket 05): when the socket closes before
   * any server message arrives, the probe classifies the endpoint failure
   * (server unavailable / not the game's HTTP page / WebSocket-only).
   */
  httpProbe?: () => Promise<HttpProbeResult>;
  onStateChange: (state: BattleClientState) => void;
}

const RECONNECT_BASE_MS = 500;
const RECONNECT_MAX_MS = 8000;

export class BattleClient {
  private readonly options: BattleClientOptions;
  private readonly config: ClientConfig;
  private state: BattleClientState = { status: 'connecting' };
  private socket: ClientSocket | null = null;
  /** Monotonically increasing intent sequence number for this client. */
  private nextSeq = 0;
  /** Fresh snapshot expectation: reconnect attempts count for backoff. */
  private reconnectAttempt = 0;
  private reconnectPending = false;
  private presentationLocked = false;
  private stopped = false;
  /** One endpoint-failure diagnostic per transport outage (ticket 05). */
  private reportedFailure = false;

  constructor(options: BattleClientOptions) {
    this.options = options;
    this.config = options.config;
  }

  connect(): void {
    this.stopped = false;
    this.open();
  }

  /** Stops the reconnect loop (e.g. on page unload). */
  stop(): void {
    this.stopped = true;
    this.socket?.close();
  }

  setPresentationLocked(locked: boolean): void {
    this.presentationLocked = locked;
  }

  /**
   * Submits one player intent with the next sequence number. Refuses while
   * the presentation is locked, or when no active authoritative turn exists —
   * input gating belongs here, not in the animator.
   */
  submitIntent(intent: Intent): boolean {
    if (this.presentationLocked) return false;
    if (this.state.status !== 'active') return false;
    // No live socket (e.g. mid-disconnect): refuse rather than silently drop.
    if (!this.socket) return false;
    const seq = ++this.nextSeq;
    this.socket?.send(JSON.stringify({ t: 'intent', seq, intent }));
    return true;
  }

  // --- internals ---

  private open(): void {
    this.setState({ status: 'connecting' });
    const socket = this.options.socketFactory(this.joinUrl());
    this.socket = socket;
    let heardFromServer = false;
    socket.onopen = () => {
      const token = this.options.storage.getItem(TOKEN_KEY_PREFIX + this.config.roomId) ?? undefined;
      const credential = this.options.credential() ?? undefined;
      socket.send(JSON.stringify({ t: 'join', roomId: this.config.roomId, mode: this.config.mode, token, credential }));
    };
    socket.onmessage = event => { heardFromServer = true; this.onMessage(event.data); };
    socket.onclose = () => {
      this.socket = null;
      if (this.stopped) return;
      if (!heardFromServer && !this.reportedFailure) {
        this.reportedFailure = true;
        void this.reportEndpointFailure();
      }
      this.scheduleReconnect();
    };
  }

  /**
   * The endpoint failed before any server message arrived: classify why via
   * the HTTP health probe and surface an actionable diagnostic. No join or
   * intent was ever sent (mutations only fire after onopen), so room and
   * battle state stay untouched; the reconnect loop keeps running so a
   * corrected address recovers without duplicating seats.
   */
  private async reportEndpointFailure(): Promise<void> {
    const address = hostOf(this.config.serverUrl);
    const kind = this.options.httpProbe
      ? classifyHttpProbe(await this.options.httpProbe())
      : 'ws-endpoint-unavailable';
    this.setState({ status: 'unreachable', kind, message: describeFailure(kind, address) });
  }

  private joinUrl(): string {
    const base = this.config.serverUrl.replace(/\/$/, '');
    return `${base}/room/${this.config.roomId}`;
  }

  /** Capped exponential backoff: 500ms doubling, clamped to 8s. */
  private scheduleReconnect(): void {
    if (this.reconnectPending) return;
    this.reconnectPending = true;
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** this.reconnectAttempt, RECONNECT_MAX_MS);
    this.reconnectAttempt++;
    this.options.clock.schedule(() => {
      this.reconnectPending = false;
      if (this.stopped) return;
      this.open();
    }, delay);
  }

  /** Routes one authoritative server message into client state. */
  private onMessage(data: string): void {
    let message: ServerMsg;
    try {
      message = JSON.parse(data) as ServerMsg;
    } catch {
      this.setState({ status: 'error', message: 'unparseable server message' });
      return;
    }
    switch (message.t) {
      case 'joined': {
        // The server confirmed our identity: backoff restarts from scratch.
        this.reconnectAttempt = 0;
        this.reportedFailure = false;
        this.options.storage.setItem(TOKEN_KEY_PREFIX + this.config.roomId, message.token);
        this.setState({ status: 'joined', seat: message.you });
        break;
      }
      case 'waiting':
        this.setState({ status: 'waiting', seat: this.currentSeat(), seats: { filled: message.seatsFilled, needed: message.seatsNeeded } });
        break;
      case 'update': {
        // Accept the fresh snapshot as-is: no local invention or resolution.
        const prior = this.state.status === 'active' ? this.state : null;
        this.setState({
          status: 'active',
          seat: this.currentSeat(),
          // Trusted authoritative payload: the wire type is opaque unknown.
          view: message.view as BattleView,
          validActions: message.validActions,
          events: message.events,
          ackSeq: message.ackSeq,
          turnMsRemaining: message.turnMsRemaining,
          lastRejection: prior?.lastRejection ?? null
        });
        break;
      }
      case 'rejected': {
        if (this.state.status === 'active') this.setState({ ...this.state, lastRejection: message.reason });
        break;
      }
      case 'error':
        this.setState({ status: 'error', message: message.message });
        break;
      case 'identity_error':
        // Seat-claim failures surface as connection errors, never as state.
        this.setState({ status: 'error', message: message.message });
        break;
    }
  }

  private currentSeat(): number {
    return this.state.status === 'joined' || this.state.status === 'waiting' || this.state.status === 'active' ? this.state.seat : 0;
  }

  private setState(state: BattleClientState): void {
    this.state = state;
    this.options.onStateChange(state);
  }
}
