import type { Intent, Mode } from '../rules/types.js';
export type ClientMsg = { t: 'join'; roomId: string; mode: Mode; token?: string } | { t: 'intent'; seq: number; intent: Intent };
export type ServerMsg = { t: 'joined'; roomId: string; you: number; token: string } | { t: 'waiting'; seatsFilled: number; seatsNeeded: number } | { t: 'update'; events: unknown[]; view: unknown; validActions: unknown[]; ackSeq: number | null; turnMsRemaining: number | null } | { t: 'rejected'; seq: number; reason: string } | { t: 'error'; message: string };
/** Shared wire-level room-id grammar; the client validates the same URL config. */
export const roomPattern = /^[\w-]{1,32}$/;
export const validModes: readonly Mode[] = ['pve', 'coop', 'pvp'];
const intentRows = new Set(['action', 'synergy']);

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
  if (value.t === 'join' && typeof value.roomId === 'string' && roomPattern.test(value.roomId) && (value.mode === 'pve' || value.mode === 'coop' || value.mode === 'pvp')) return value as ClientMsg;
  if (value.t === 'intent' && typeof value.seq === 'number' && Number.isInteger(value.seq) && value.seq > 0) {
    parseIntent(value.intent);
    return value as ClientMsg;
  }
  throw new Error('invalid client message');
}
