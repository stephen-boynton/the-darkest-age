import type { Controller, Intent, Mode } from '../rules/types.js';

/** Lobby messages: none carries a credential; the socket's bound session is the authority. */
export type LobbyMsg =
  | { t: 'create_room'; mode: Mode }
  | { t: 'join_room'; roomId: string }
  | { t: 'leave' }
  | { t: 'select_deck'; deckId: string }
  | { t: 'set_ai_deck'; seat: number; deckId: string }
  /** Your own seat's class; brings the class's default deck. */
  | { t: 'select_class'; classId: string }
  /** Host only: an AI seat's class; brings the class's default deck. */
  | { t: 'set_ai_class'; seat: number; classId: string }
  /** Host only: adds an AI enemy seat to the lobby. */
  | { t: 'add_enemy' }
  /** Host only: removes an enemy seat added with `add_enemy`. */
  | { t: 'remove_enemy'; seat: number }
  | { t: 'set_ready'; ready: boolean }
  | { t: 'start' };

export type ClientMsg =
  | LobbyMsg
  | { t: 'intent'; seq: number; intent: Intent }
  | { t: 'session_establish'; displayName?: string }
  | { t: 'session_resume'; credential: string };

/** A Room is gathering in its lobby or fighting a battle. */
export type RoomStatus = 'lobby' | 'in_battle';

/** How the room's last battle ended; cleared by the next start. */
export type LastResult = { kind: 'won'; winnerTeam: number } | { kind: 'abandoned' };

/** One seat (combatant index) of a room snapshot. */
export interface SeatState {
  index: number;
  /** The combatant's name from the mode spec, or the added enemy's name. */
  name: string;
  team: number;
  controller: Controller;
  /** The human holding the seat, connected or held through a disconnect; always null for AI seats. */
  occupant: { displayName: string; connected: boolean } | null;
  /** The class the seat plays as; opaque, resolved against bundled content by the client. */
  classId: string;
  /** The seat's deck: its class's default deck unless overridden. */
  deckId: string;
  ready: boolean;
  /** An enemy the Host added in the lobby; only these can be removed. */
  added: boolean;
}

/** Full room snapshot, sent to every seated socket on every change (never a delta). */
export interface RoomStateMsg {
  t: 'room_state';
  roomId: string;
  mode: Mode;
  status: RoomStatus;
  /** The Host's combatant index. */
  hostSeat: number;
  /** The receiving socket's combatant index. */
  you: number;
  seats: SeatState[];
  lastResult: LastResult | null;
}

/** One room in the Room list, as a browsing player sees it. */
export interface RoomListEntry {
  roomId: string;
  mode: Mode;
  status: RoomStatus;
  hostName: string;
  /** Human seats occupied (held seats count) out of the human seats the mode has. */
  seatsFilled: number;
  seatsTotal: number;
}

export type ServerMsg =
  | RoomStateMsg
  | { t: 'room_list'; rooms: RoomListEntry[] }
  | { t: 'update'; events: unknown[]; view: unknown; validActions: unknown[]; ackSeq: number | null; turnMsRemaining: number | null }
  | { t: 'rejected'; seq: number; reason: string }
  | { t: 'error'; message: string }
  | { t: 'session_established'; playerId: string; credential: string }
  | { t: 'session_resumed'; playerId: string }
  | { t: 'identity_error'; reason: 'invalid_message' | 'invalid_credential' | 'session_expired' | 'session_terminated' | 'no_session'; message: string };
/** Wire-level room-id grammar: server-generated ids always match it. */
export const roomPattern = /^[\w-]{1,32}$/;
/** Wire-level deck-id grammar; the runtime checks ids against the catalog. */
const deckPattern = /^[\w-]{1,64}$/;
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

/** Parses lobby messages; malformed or unknown-field input throws. */
function parseLobbyMsg(value: Record<string, unknown>): LobbyMsg | null {
  const only = (...keys: string[]): void => {
    if (!hasOnlyKeys(value, ['t', ...keys])) throw new Error(`unknown field in ${String(value.t)}`);
  };
  switch (value.t) {
    case 'create_room':
      only('mode');
      if (!validModes.includes(value.mode as Mode)) throw new Error('mode must be pve, coop, or pvp');
      return { t: 'create_room', mode: value.mode as Mode };
    case 'join_room':
      only('roomId');
      if (typeof value.roomId !== 'string' || !roomPattern.test(value.roomId)) throw new Error('roomId must match the room grammar');
      return { t: 'join_room', roomId: value.roomId };
    case 'leave':
      only();
      return { t: 'leave' };
    case 'select_deck':
      only('deckId');
      if (typeof value.deckId !== 'string' || !deckPattern.test(value.deckId)) throw new Error('deckId must match the deck grammar');
      return { t: 'select_deck', deckId: value.deckId };
    case 'set_ai_deck':
      only('seat', 'deckId');
      if (typeof value.seat !== 'number' || !Number.isInteger(value.seat) || value.seat < 0) throw new Error('seat must be a non-negative integer');
      if (typeof value.deckId !== 'string' || !deckPattern.test(value.deckId)) throw new Error('deckId must match the deck grammar');
      return { t: 'set_ai_deck', seat: value.seat, deckId: value.deckId };
    case 'select_class':
      only('classId');
      if (typeof value.classId !== 'string' || !deckPattern.test(value.classId)) throw new Error('classId must match the deck grammar');
      return { t: 'select_class', classId: value.classId };
    case 'set_ai_class':
      only('seat', 'classId');
      if (typeof value.seat !== 'number' || !Number.isInteger(value.seat) || value.seat < 0) throw new Error('seat must be a non-negative integer');
      if (typeof value.classId !== 'string' || !deckPattern.test(value.classId)) throw new Error('classId must match the deck grammar');
      return { t: 'set_ai_class', seat: value.seat, classId: value.classId };
    case 'add_enemy':
      only();
      return { t: 'add_enemy' };
    case 'remove_enemy':
      only('seat');
      if (typeof value.seat !== 'number' || !Number.isInteger(value.seat) || value.seat < 0) throw new Error('seat must be a non-negative integer');
      return { t: 'remove_enemy', seat: value.seat };
    case 'set_ready':
      only('ready');
      if (typeof value.ready !== 'boolean') throw new Error('ready must be a boolean');
      return { t: 'set_ready', ready: value.ready };
    case 'start':
      only();
      return { t: 'start' };
    default:
      return null;
  }
}

export function parseClientMsg(input: unknown): ClientMsg {
  if (!input || typeof input !== 'object') throw new Error('message must be an object');
  const value = input as Record<string, unknown>;
  const sessionMsg = parseSessionMsg(value);
  if (sessionMsg) return sessionMsg;
  const lobbyMsg = parseLobbyMsg(value);
  if (lobbyMsg) return lobbyMsg;
  if (value.t === 'intent' && typeof value.seq === 'number' && Number.isInteger(value.seq) && value.seq > 0) {
    if (!hasOnlyKeys(value, ['t', 'seq', 'intent'])) throw new Error('unknown field in intent');
    parseIntent(value.intent);
    return value as ClientMsg;
  }
  throw new Error('invalid client message');
}
