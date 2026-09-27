/**
 * Resilient socket channel under the connection client. Owns
 * opening the socket via an injected `ClientSocketFactory`, wiring
 * `onopen`/`onmessage`/`onclose`, tracking whether the server has responded
 * on the current socket, parsing incoming frames behind a single try/catch,
 * classifying a close-before-heard failure via `classifyEndpointFailure`
 * (deduped to one report per outage), and running a caller-supplied
 * reconnect policy.
 *
 * The channel never infers connection health from message content — only
 * the caller's message router knows which message means success — so it
 * exposes `confirmHealthy()` for the caller to call explicitly. That resets
 * both the reconnect policy and the per-outage failure-report dedup.
 */
import { classifyEndpointFailure, type ConnectionFailureKind, type HttpProbeResult } from './connection-diagnostics.js';

/** The minimal socket surface the channel drives; the browser maps WebSocket onto this. */
export interface ClientSocket {
  send(data: string): void;
  close(): void;
  onopen: ((ev?: unknown) => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onclose: ((ev?: unknown) => void) | null;
}

export type ClientSocketFactory = (url: string) => ClientSocket;

/** Injectable timer source so reconnect backoff is deterministic in tests. */
export interface ClientClock {
  schedule(fn: () => void, delayMs: number): void;
}

/**
 * A reconnect policy decides the delay before the next open attempt.
 * `nextDelayMs()` is called once per outage-ending close and advances any
 * internal attempt counter; returning `null` means "do not reconnect".
 * `reset()` is called by the channel's `confirmHealthy()` once the caller
 * has confirmed the connection is genuinely healthy again.
 */
export interface ReconnectPolicy {
  nextDelayMs(): number | null;
  reset(): void;
}

/** No reconnect at all: one attempt, then stay closed. */
export function noReconnectPolicy(): ReconnectPolicy {
  return {
    nextDelayMs: () => null,
    reset() { /* nothing to reset */ }
  };
}

/** The capped-backoff schedule the connection client reconnects on. */
export const DEFAULT_RECONNECT_BASE_MS = 500;
export const DEFAULT_RECONNECT_MAX_MS = 8000;

/** Capped exponential backoff: `baseMs` doubling per attempt, clamped to `maxMs`. */
export function cappedBackoffPolicy(baseMs: number, maxMs: number): ReconnectPolicy {
  let attempt = 0;
  return {
    nextDelayMs(): number {
      const delay = Math.min(baseMs * 2 ** attempt, maxMs);
      attempt++;
      return delay;
    },
    reset() {
      attempt = 0;
    }
  };
}

export interface SocketChannelOptions<TMsg> {
  socketFactory: ClientSocketFactory;
  clock: ClientClock;
  /** Computed fresh on every open attempt (initial connect and each reconnect). */
  endpointUrl: () => string;
  /** The address used to classify a close-before-heard failure. */
  serverUrl: string;
  httpProbe?: () => Promise<HttpProbeResult>;
  reconnectPolicy: ReconnectPolicy;
  /** Fired at the start of every open attempt, before the socket is created. */
  onConnecting?: () => void;
  /** The caller's handshake: send the establish/resume message on the raw socket. */
  onOpen: (socket: ClientSocket) => void;
  /** One successfully parsed frame. */
  onMessage: (message: TMsg) => void;
  /** A frame that failed `JSON.parse`. */
  onParseError: (raw: string) => void;
  /** The close-before-heard failure classification (reported once per outage). */
  onUnreachable: (failure: { kind: ConnectionFailureKind; message: string }) => void;
  /** The live socket closed unexpectedly; a reconnect follows per the policy. */
  onClose?: () => void;
  /**
   * How long a socket may stay unopened before the channel abandons it and
   * handles it as a close. A handshake the endpoint never answers (e.g. a dev
   * server that holds unknown upgrades) otherwise hangs with no close event.
   */
  openTimeoutMs?: number;
}

export class SocketChannel<TMsg = unknown> {
  private readonly options: SocketChannelOptions<TMsg>;
  private socket: ClientSocket | null = null;
  private stopped = true;
  private reconnectPending = false;
  /** One endpoint-failure diagnostic per transport outage. */
  private reportedFailure = false;
  /**
   * Bumped on every `open()` call so a reconnect timer scheduled by an
   * earlier outage can tell, when it fires, whether an explicit `connect()`
   * already opened a newer socket in the meantime — and no-op instead of
   * opening a second, redundant one.
   */
  private openId = 0;

  constructor(options: SocketChannelOptions<TMsg>) {
    this.options = options;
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

  /**
   * Closes the live socket and opens a fresh one at once, e.g. to start a new
   * session on a new connection. The replaced socket's late close is ignored.
   */
  reopen(): void {
    const previous = this.socket;
    this.stopped = false;
    this.open();
    previous?.close();
  }

  /** Whether a live socket is currently open. */
  get connected(): boolean {
    return this.socket !== null;
  }

  /** Sends raw data on the current socket; false if there is none. */
  send(data: string): boolean {
    if (!this.socket) return false;
    this.socket.send(data);
    return true;
  }

  /**
   * Caller-driven "connection confirmed healthy" signal: resets the
   * reconnect policy's backoff and re-arms the one-report-per-outage dedup.
   * The channel never infers this itself from message content.
   */
  confirmHealthy(): void {
    this.options.reconnectPolicy.reset();
    this.reportedFailure = false;
  }

  private open(): void {
    const id = ++this.openId;
    this.options.onConnecting?.();
    const socket = this.options.socketFactory(this.options.endpointUrl());
    this.socket = socket;
    let heardFromServer = false;
    let opened = false;
    let closeHandled = false;
    socket.onopen = () => {
      opened = true;
      this.options.onOpen(socket);
    };
    socket.onmessage = event => {
      heardFromServer = true;
      let message: TMsg;
      try {
        message = JSON.parse(event.data) as TMsg;
      } catch {
        this.options.onParseError(event.data);
        return;
      }
      this.options.onMessage(message);
    };
    const onClosed = (): void => {
      // A socket replaced by a newer open() closing late changes nothing,
      // nor does the late close of a socket the open timeout abandoned.
      if (id !== this.openId || closeHandled) return;
      closeHandled = true;
      this.socket = null;
      if (this.stopped) return;
      this.options.onClose?.();
      if (!heardFromServer && !this.reportedFailure) {
        this.reportedFailure = true;
        void classifyEndpointFailure(this.options.httpProbe, this.options.serverUrl).then(failure =>
          this.options.onUnreachable(failure)
        );
      }
      this.scheduleReconnect(id);
    };
    socket.onclose = onClosed;
    const timeout = this.options.openTimeoutMs;
    if (timeout !== undefined) {
      this.options.clock.schedule(() => {
        if (opened || closeHandled || id !== this.openId) return;
        socket.close();
        onClosed();
      }, timeout);
    }
  }

  /** `id` is the `openId` of the socket whose close triggered this reconnect. */
  private scheduleReconnect(id: number): void {
    if (this.reconnectPending) return;
    const delay = this.options.reconnectPolicy.nextDelayMs();
    if (delay === null) return;
    this.reconnectPending = true;
    this.options.clock.schedule(() => {
      this.reconnectPending = false;
      if (this.stopped) return;
      // A newer explicit connect()/establish() already opened a fresher
      // socket while this timer was pending: don't open a second one.
      if (id !== this.openId) return;
      this.open();
    }, delay);
  }
}
