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
}

/** Identity-level resume failures; distinct from room or battle errors. */
export type IdentityFailureReason = 'invalid_credential' | 'session_expired';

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
}

/** True when the credential is well-formed (shared wire grammar, protocol layer). */
export { isValidCredentialShape } from '../net/protocol.js';

/**
 * Owns every player identity/session on this server process. Establish binds
 * one session per socket (retry-safe); resume rebinds the same session to a
 * new socket without minting a second identity. Expiry removes the session
 * and keeps an expired tombstone so the failure reason stays explicit.
 */
export class PlayerSessionRegistry {
  private readonly sessions = new Map<string, PlayerSession>(); // credential → session
  private readonly socketCredentials = new Map<RoomSocket, string>();
  /** Expired credentials kept as tombstones so resume reports `session_expired`. */
  private readonly expired = new Set<string>();
  private readonly clock: Clock;
  private readonly newPlayerId: () => string;
  private readonly newCredential: () => string;
  private readonly sessionLifetimeMs: number | null;

  constructor(options: PlayerSessionRegistryOptions = {}) {
    this.clock = options.clock ?? { setTimeout: (fn, ms) => setTimeout(fn, ms), now: () => performance.now() };
    this.newPlayerId = options.newPlayerId ?? (() => crypto.randomUUID());
    this.newCredential = options.newCredential ?? (() => crypto.randomUUID());
    this.sessionLifetimeMs = options.sessionLifetimeMs ?? null;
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
      state: 'active'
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
   * socket (socket replacement, never duplication) and marks it active.
   * Idempotent for repeated resumes of the same credential.
   */
  resume(socket: RoomSocket, credential: string): ResumeResult {
    const session = this.sessions.get(credential);
    if (!session) {
      return this.expired.has(credential)
        ? { ok: false, reason: 'session_expired', message: 'this session has expired; establish a new one' }
        : { ok: false, reason: 'invalid_credential', message: 'unknown session credential' };
    }
    // Socket replacement: the previous binding loses ownership.
    for (const [boundSocket, boundCredential] of this.socketCredentials) {
      if (boundCredential === credential && boundSocket !== socket) this.socketCredentials.delete(boundSocket);
    }
    this.socketCredentials.set(socket, credential);
    session.state = 'active';
    return { ok: true, session };
  }

  /**
   * Disconnect handoff: the session survives as disconnected/reconnectable
   * within its lifetime, but no longer owns the closing socket.
   */
  disconnect(socket: RoomSocket): void {
    const credential = this.socketCredentials.get(socket);
    if (credential === undefined) return;
    this.socketCredentials.delete(socket);
    const session = this.sessions.get(credential);
    if (session) session.state = 'disconnected';
  }

  private armExpiry(credential: string): void {
    if (this.sessionLifetimeMs === null) return;
    const lifetime = this.sessionLifetimeMs;
    this.clock.setTimeout(() => {
      const session = this.sessions.get(credential);
      if (!session) return;
      this.sessions.delete(credential);
      for (const [boundSocket, boundCredential] of this.socketCredentials) {
        if (boundCredential === credential) this.socketCredentials.delete(boundSocket);
      }
      this.expired.add(credential);
    }, lifetime);
  }
}
