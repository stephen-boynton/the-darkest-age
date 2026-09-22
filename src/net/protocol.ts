import type { Intent, Mode } from '../rules/types.js';
export type ClientMsg =
  | { t: 'join'; roomId: string; mode: Mode; token?: string; credential?: string }
  | { t: 'intent'; seq: number; intent: Intent }
  | { t: 'session_establish'; displayName?: string }
  | { t: 'session_resume'; credential: string };
export type ServerMsg =
  | { t: 'joined'; roomId: string; you: number; token: string }
  | { t: 'waiting'; seatsFilled: number; seatsNeeded: number }
  | { t: 'update'; events: unknown[]; view: unknown; validActions: unknown[]; ackSeq: number | null; turnMsRemaining: number | null }
  | { t: 'rejected'; seq: number; reason: string }
  | { t: 'error'; message: string }
  | { t: 'session_established'; playerId: string; credential: string }
  | { t: 'session_resumed'; playerId: string }
  | { t: 'identity_error'; reason: 'invalid_message' | 'invalid_credential' | 'session_expired' | 'session_terminated' | 'no_session'; message: string };
/** Shared wire-level room-id grammar; the client validates the same URL config. */
export const roomPattern = /^[\w-]{1,32}$/;
export const validModes: readonly Mode[] = ['pve', 'coop', 'pvp'];
const intentRows = new Set(['action', 'synergy']);
/** Opaque session-credential wire grammar; the single shared validator. */
export const credentialPattern = /^[A-Za-z0-9_-]{16,128}$/;

/** True when the credential is well-formed per the wire grammar. */
export function isValidCredentialShape(credential: string): boolean {
  return credentialPattern.test(credential);
}

/** Allow-list check: identity messages reject unknown fields outright. */
function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
}

/** Parses identity messages; malformed or unknown-field input throws. */
function parseSessionMsg(value: Record<string, unknown>): ClientMsg | null {
  if (value.t === 'session_establish') {
    if (!hasOnlyKeys(value, ['t', 'displayName'])) throw new Error('unknown field in session_establish');
    if (value.displayName !== undefined) {
      if (typeof value.displayName !== 'string' || value.displayName.length === 0 || value.displayName.length > 32) {
        throw new Error('displayName must be a string of 1-32 characters');
      }
      return { t: 'session_establish', displayName: value.displayName };
    }
    return { t: 'session_establish' };
  }
  if (value.t === 'session_resume') {
    if (!hasOnlyKeys(value, ['t', 'credential'])) throw new Error('unknown field in session_resume');
    if (typeof value.credential !== 'string' || !credentialPattern.test(value.credential)) {
      throw new Error('credential must match the opaque credential grammar');
    }
    return value as ClientMsg;
  }
  return null;
}

/** Structural intent check: malformed intents are rejected before they can reach the Session. */
function parseIntent(value: unknown): void {
  if (!value || typeof value !== 'object') throw new Error('intent must be an object');
  const intent = value as Record<string, unknown>;
  if (intent.kind === 'END_TURN') return;
  if (intent.kind !== 'PLAY_CARD') throw new Error('unknown intent kind');
  if (typeof intent.cardIndex !== 'number' || !Number.isInteger(intent.cardIndex)) throw new Error('cardIndex must be an integer');
  if (typeof intent.row !== 'string' || !intentRows.has(intent.row)) throw new Error('row must be action or synergy');
  if (intent.targetIndex !== undefined && (typeof intent.targetIndex !== 'number' || !Number.isInteger(intent.targetIndex))) {
    throw new Error('targetIndex must be an integer');
  }
}

export function parseClientMsg(input: unknown): ClientMsg {
  if (!input || typeof input !== 'object') throw new Error('message must be an object');
  const value = input as Record<string, unknown>;
  const sessionMsg = parseSessionMsg(value);
  if (sessionMsg) return sessionMsg;
  if (value.t === 'join' && typeof value.roomId === 'string' && roomPattern.test(value.roomId) && (value.mode === 'pve' || value.mode === 'coop' || value.mode === 'pvp')) {
    if (!hasOnlyKeys(value, ['t', 'roomId', 'mode', 'token', 'credential'])) throw new Error('unknown field in join');
    return value as ClientMsg;
  }
  if (value.t === 'intent' && typeof value.seq === 'number' && Number.isInteger(value.seq) && value.seq > 0) {
    if (!hasOnlyKeys(value, ['t', 'seq', 'intent'])) throw new Error('unknown field in intent');
    parseIntent(value.intent);
    return value as ClientMsg;
  }
  throw new Error('invalid client message');
}
