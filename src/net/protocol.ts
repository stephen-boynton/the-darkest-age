import type { Intent, Mode } from '../rules/types.js';
export type ClientMsg = { t: 'join'; roomId: string; mode: Mode; token?: string } | { t: 'intent'; seq: number; intent: Intent };
export type ServerMsg = { t: 'joined'; roomId: string; you: number; token: string } | { t: 'waiting'; seatsFilled: number; seatsNeeded: number } | { t: 'update'; events: unknown[]; view: unknown; validActions: unknown[]; ackSeq: number | null; turnMsRemaining: number | null } | { t: 'rejected'; seq: number; reason: string } | { t: 'error'; message: string };
const roomPattern = /^[\w-]{1,32}$/;
export function parseClientMsg(input: unknown): ClientMsg {
  if (!input || typeof input !== 'object') throw new Error('message must be an object');
  const value = input as Record<string, unknown>;
  if (value.t === 'join' && typeof value.roomId === 'string' && roomPattern.test(value.roomId) && (value.mode === 'pve' || value.mode === 'coop' || value.mode === 'pvp')) return value as ClientMsg;
  if (value.t === 'intent' && typeof value.seq === 'number' && value.intent && typeof value.intent === 'object') return value as ClientMsg;
  throw new Error('invalid client message');
}
