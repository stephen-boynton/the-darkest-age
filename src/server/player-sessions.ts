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
import type { Mode } from '../rules/types.js';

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

/** Lifecycle events observable at the public ownership boundary. */
export type OwnershipSignalEvent =
  | 'session_established'
  | 'session_resumed'
  | 'socket_replaced'
  | 'session_disconnected'
  | 'session_expired'
  | 'session_terminated'
  | 'rejected_credential'
  | 'room_created'
  | 'seat_claimed'
  | 'seat_released'
  | 'host_passed'
  | 'battle_started'
  | 'battle_ended'
  | 'room_closed';

/** Why a seat was released: an explicit leave, or its session ended. */
export type SeatReleaseReason = 'leave' | SessionEndReason;

/**
 * Safe structured signal for operators: outcome metadata only. A signal never
 * carries the session credential, displayName, or any other secret — the
 * opaque playerId identifies the session without enabling impersonation.
 * Room signals cover ownership and the Room lifecycle only; ready toggles and
 * deck choices are not signalled.
 */
export interface OwnershipSignal {
  event: OwnershipSignalEvent;
  outcome: 'ok' | 'rejected';
  /** Opaque playerId; absent for rejected unknown credentials and room-wide events. */
  playerId?: string;
  /**
   * For rejected_credential: which identity check refused, never the input.
   * For seat_released: why the seat was released.
   */
  reason?: IdentityFailureReason | 'invalid_shape' | SeatReleaseReason;
  /** For room-scoped signals: the server-generated room id (not secret). */
  roomId?: string;
  /** For room_created: the room's locked mode. */
  mode?: Mode;
  /** For seat_claimed / seat_released / host_passed: the combatant index. */
  seat?: number;
  /** For battle_ended: how the battle ended. */
  result?: 'won' | 'abandoned';
  /** For battle_ended with result won: the winning team. */
  winnerTeam?: number;
}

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
  /**
   * Safe structured signal sink (ticket 04): establishment, resume, socket
   * replacement, disconnect, expiry, termination, and rejected credential
   * use. Receives outcome metadata only — see OwnershipSignal.
   */
  onSignal?: (signal: OwnershipSignal) => void;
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
  private readonly onSignal: (signal: OwnershipSignal) => void;

  constructor(options: PlayerSessionRegistryOptions = {}) {
    this.clock = options.clock ?? { setTimeout: (fn, ms) => setTimeout(fn, ms), now: () => performance.now() };
    this.newPlayerId = options.newPlayerId ?? (() => crypto.randomUUID());
    this.newCredential = options.newCredential ?? (() => crypto.randomUUID());
    this.sessionLifetimeMs = options.sessionLifetimeMs ?? null;
    this.reconnectWindowMs = options.reconnectWindowMs ?? PlayerSessionRegistry.DEFAULT_RECONNECT_WINDOW_MS;
    this.onLifecycleEnd = options.onLifecycleEnd ?? (() => undefined);
    this.onSignal = options.onSignal ?? (() => undefined);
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
    this.emit({ event: 'session_established', outcome: 'ok', playerId: session.playerId });
    return session;
  }

  /**
   * The lobby session gate: the active session bound to this socket, or null.
   * Every lobby message is authorized through this lookup — never a
   * client-supplied identity.
   */
  sessionFor(socket: RoomSocket): PlayerSession | null {
    const credential = this.socketCredentials.get(socket);
    const session = credential === undefined ? undefined : this.sessions.get(credential);
    return session && session.state === 'active' ? session : null;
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
      // Rejected credential use at the resume seam (ticket 04): outcome
      // metadata only, never the credential itself.
      this.emit({ event: 'rejected_credential', outcome: 'rejected', reason: resumeFailureReason(ended) });
      return resumeFailure(ended);
    }
    // Socket replacement: the previous binding loses ownership.
    let replaced = false;
    for (const [boundSocket, boundCredential] of this.socketCredentials) {
      if (boundCredential === credential && boundSocket !== socket) {
        this.socketCredentials.delete(boundSocket);
        replaced = true;
      }
    }
    this.socketCredentials.set(socket, credential);
    session.state = 'active';
    session.epoch += 1;
    this.emit({ event: replaced ? 'socket_replaced' : 'session_resumed', outcome: 'ok', playerId: session.playerId });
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
    this.emit({ event: 'session_disconnected', outcome: 'ok', playerId: session.playerId });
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
    // The explicit cleanup handoff: the Room owner releases seats now.
    this.onLifecycleEnd(session, reason);
    this.emit({ event: reason === 'expired' ? 'session_expired' : 'session_terminated', outcome: 'ok', playerId: session.playerId });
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

  private emit(signal: OwnershipSignal): void {
    this.onSignal(signal);
  }
}

/** Maps an ended-session tombstone onto the identity failure it reports. */
function resumeFailureReason(ended: SessionEndReason | undefined): IdentityFailureReason {
  return ended === 'expired' ? 'session_expired' : ended === 'terminated' ? 'session_terminated' : 'invalid_credential';
}

/** The resume result for a credential that no longer resolves. */
function resumeFailure(ended: SessionEndReason | undefined): ResumeResult {
  return ended === 'expired'
    ? { ok: false, reason: 'session_expired', message: 'this session has expired; establish a new one' }
    : ended === 'terminated'
      ? { ok: false, reason: 'session_terminated', message: 'this session was terminated; establish a new one' }
      : { ok: false, reason: 'invalid_credential', message: 'unknown session credential' };
}
