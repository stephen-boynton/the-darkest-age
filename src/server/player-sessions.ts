// Ticket 01: server-owned player identity and session registry.
//
// One authoritative ownership record per player: a server-issued opaque
// playerId plus a separate opaque session credential. The registry — not the
// client — decides whether a credential is valid, which player owns it, and
// whether the session is active or disconnected. Establishment and resume are
// idempotent for retries; expired credentials fail explicitly without
// mutating any surviving session.
//
// Deliberately development-scoped: no passwords, profiles, or durable
// storage. `newCredential` is the explicit replacement point for stronger
// authentication later.
import type { Clock, RoomSocket } from './room-runtime.js';

/** Lifecycle states of one player session on the server. */
export type PlayerSessionState = 'active' | 'disconnected';

/** The single authoritative ownership record for one player session. */
export interface PlayerSession {
  readonly playerId: string;
  readonly credential: string;
  /** Client-provided presentation data; never used for ownership. */
  readonly displayName: string | null;
  state: PlayerSessionState;
  /** Mutation epoch; bumped on every resume so stale reconnect-grace
   *  timers are no-ops instead of ending the wrong generation. */
  epoch: number;
}

/** Why a session can no longer be resumed (tombstone reason). */
export type SessionEndReason = 'expired' | 'terminated';

/** Identity-level resume failures; distinct from room or battle errors. */
export type IdentityFailureReason = 'invalid_credential' | 'session_expired' | 'session_terminated';

export type ResumeResult =
  | { ok: true; session: PlayerSession }
  | { ok: false; reason: IdentityFailureReason; message: string };

export interface PlayerSessionRegistryOptions {
  clock?: Clock;
  /** Injectable opaque playerId generator (deterministic in tests). */
  newPlayerId?: () => string;
  /** Injectable opaque credential generator; the stronger-auth replacement point. */
  newCredential?: () => string;
  /** Session lifetime in milliseconds; sessions never expire when null. */
  sessionLifetimeMs?: number | null;
  /** Reconnect grace period: how long a disconnected session stays resumeable. */
  reconnectWindowMs?: number;
  /**
   * Explicit cleanup handoff: invoked exactly once when a session ends by
   * expiry or termination so the owner of Room state can release it. Never
   * invoked for a disconnect — that state stays owned within the grace period.
   */
  onLifecycleEnd?: (session: PlayerSession, reason: SessionEndReason) => void;
}

/** True when the credential is well-formed (shared wire grammar, protocol layer). */
export { isValidCredentialShape } from '../net/protocol.js';

/**
 * Owns every player identity/session on this server process. Establish binds
 * one session per socket (retry-safe); resume rebinds the same session to a
 * new socket without minting a second identity. A disconnected session stays
 * reconnectable only within the reconnect grace period; expiry and termination
 * remove the session and keep a tombstone so the failure reason stays
 * explicit, and both fire the lifecycle-end handoff.
 */
export class PlayerSessionRegistry {
  /** Default reconnect grace period for a disconnected session. */
  static readonly DEFAULT_RECONNECT_WINDOW_MS = 5 * 60 * 1000;
  private readonly sessions = new Map<string, PlayerSession>(); // credential → session
  private readonly socketCredentials = new Map<RoomSocket, string>();
  /** Ended credentials kept as tombstones so resume reports the explicit reason. */
  private readonly ended = new Map<string, SessionEndReason>();
  private readonly clock: Clock;
  private readonly newPlayerId: () => string;
  private readonly newCredential: () => string;
  private readonly sessionLifetimeMs: number | null;
  private readonly reconnectWindowMs: number;
  private readonly onLifecycleEnd: (session: PlayerSession, reason: SessionEndReason) => void;

  constructor(options: PlayerSessionRegistryOptions = {}) {
    this.clock = options.clock ?? { setTimeout: (fn, ms) => setTimeout(fn, ms), now: () => performance.now() };
    this.newPlayerId = options.newPlayerId ?? (() => crypto.randomUUID());
    this.newCredential = options.newCredential ?? (() => crypto.randomUUID());
    this.sessionLifetimeMs = options.sessionLifetimeMs ?? null;
    this.reconnectWindowMs = options.reconnectWindowMs ?? PlayerSessionRegistry.DEFAULT_RECONNECT_WINDOW_MS;
    this.onLifecycleEnd = options.onLifecycleEnd ?? (() => undefined);
  }

  /**
   * Establishes (or idempotently re-returns) the session bound to this
   * socket. A retried establish with a lost response returns the same
   * playerId and credential; it never mints a second identity. Client
   * displayName is stored as non-authoritative metadata only.
   */
  establish(socket: RoomSocket, displayName: string | null): PlayerSession {
    const existingCredential = this.socketCredentials.get(socket);
    if (existingCredential !== undefined) {
      const existing = this.sessions.get(existingCredential);
      // A live bound session makes this establish a pure retry.
      if (existing && existing.state === 'active') return existing;
    }
    const session: PlayerSession = {
      playerId: this.newPlayerId(),
      credential: this.newCredential(),
      displayName,
      state: 'active',
      epoch: 0
    };
    this.sessions.set(session.credential, session);
    this.socketCredentials.set(socket, session.credential);
    this.armExpiry(session.credential);
    return session;
  }

  /**
   * Resolves the active session owning a credential, or null. Room entry
   * validates ownership through this seam; only an active session may claim
   * or rebind a seat.
   */
  resolve(credential: string): PlayerSession | null {
    const session = this.sessions.get(credential);
    return session ?? null;
  }

  /**
   * Resumes the session owning this credential: rebinds it to the given
   * socket (socket replacement, never duplication), marks it active, and
   * cancels any pending reconnect-grace expiry by bumping the epoch.
   * Idempotent for repeated resumes of the same credential.
   */
  resume(socket: RoomSocket, credential: string): ResumeResult {
    const session = this.sessions.get(credential);
    if (!session) {
      const ended = this.ended.get(credential);
      return ended === 'expired'
        ? { ok: false, reason: 'session_expired', message: 'this session has expired; establish a new one' }
        : ended === 'terminated'
          ? { ok: false, reason: 'session_terminated', message: 'this session was terminated; establish a new one' }
          : { ok: false, reason: 'invalid_credential', message: 'unknown session credential' };
    }
    // Socket replacement: the previous binding loses ownership.
    for (const [boundSocket, boundCredential] of this.socketCredentials) {
      if (boundCredential === credential && boundSocket !== socket) this.socketCredentials.delete(boundSocket);
    }
    this.socketCredentials.set(socket, credential);
    session.state = 'active';
    session.epoch += 1;
    return { ok: true, session };
  }

  /**
   * Disconnect handoff: the session survives as disconnected/reconnectable
   * only within the reconnect grace period; a grace-period timer ends it as expired if
   * it stays disconnected. The closing socket stops owning the session, but
   * Room ownership is untouched until the grace period actually elapses.
   */
  disconnect(socket: RoomSocket): void {
    const credential = this.socketCredentials.get(socket);
    if (credential === undefined) {
      // A stale close for an already-rebound session changes nothing: the
      // newer binding (and its state) survives untouched.
      return;
    }
    this.socketCredentials.delete(socket);
    const session = this.sessions.get(credential);
    if (!session) return;
    session.state = 'disconnected';
    const grace = this.reconnectWindowMs;
    const epoch = session.epoch;
    this.clock.setTimeout(() => {
      // Keyed on state + epoch like the turn timer: a resumed (or re-bound)
      // session makes this stale timer a no-op.
      const current = this.sessions.get(credential);
      if (!current || current.epoch !== epoch || current.state !== 'disconnected') return;
      this.endSession(current, 'expired');
    }, grace);
  }

  /**
   * Server-initiated termination: the session ends immediately, tombstoned
   * with an explicit reason, and the lifecycle-end handoff fires so owned
   * Room state is released. Unknown credentials are a no-op.
   */
  terminate(credential: string): void {
    const session = this.sessions.get(credential);
    if (!session) return;
    this.endSession(session, 'terminated');
  }

  /** The single end-of-life path: tombstone, unbind, handoff. */
  private endSession(session: PlayerSession, reason: SessionEndReason): void {
    this.sessions.delete(session.credential);
    for (const [boundSocket, boundCredential] of this.socketCredentials) {
      if (boundCredential === session.credential) this.socketCredentials.delete(boundSocket);
    }
    this.ended.set(session.credential, reason);
    this.onLifecycleEnd(session, reason);
  }

  private armExpiry(credential: string): void {
    if (this.sessionLifetimeMs === null) return;
    const lifetime = this.sessionLifetimeMs;
    this.clock.setTimeout(() => {
      const session = this.sessions.get(credential);
      if (!session) return;
      this.endSession(session, 'expired');
    }, lifetime);
  }
}
