// Class content helpers shared by the server, the client, and the card editor.
// Pure: no JSON imports and no DOM, so every surface can bundle it.
import type { CombatantSpec, Controller } from '../rules/types.js';
import { isPortraitFilename } from './art.js';

/** Muted tints a class placeholder is drawn in; a class's id picks one. */
export const CLASS_PLACEHOLDER_TINTS: readonly string[] = [
  '#6b4e3d', '#4f5d3a', '#3d5566', '#5c3f5e', '#6a5a33', '#34595a', '#5e3a3a', '#4a4a63'
];

/**
 * What a class without served art shows: its initials over a tint. The tint
 * hashes the id, which locks after the first save, so it never shifts.
 */
export function classPlaceholder(klass: { id: string; name: string }): { initials: string; tint: string } {
  return { initials: initialsOf(klass.name), tint: CLASS_PLACEHOLDER_TINTS[hash(klass.id) % CLASS_PLACEHOLDER_TINTS.length]! };
}

/** First letters of the first two words ("SQ"), or a lone word's first two letters ("Wa"). */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(word => word.length > 0);
  if (words.length >= 2) return (words[0]![0]! + words[1]![0]!).toUpperCase();
  const word = words[0] ?? '';
  return word.slice(0, 1).toUpperCase() + word.slice(1, 2).toLowerCase();
}

/** FNV-1a over the id's UTF-16 code units: stable across runs and platforms. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Canonical classes (classes.json)
// ---------------------------------------------------------------------------

/** Who a class is meant for; descriptive only, it never restricts seats. */
export type ClassType = 'player' | 'enemy' | 'both';
export const CLASS_TYPES: readonly ClassType[] = ['player', 'enemy', 'both'];

/** What a combatant plays as: its stats, presentation, and default deck. */
export interface CanonicalClass {
  readonly name: string;
  readonly description: string;
  readonly classType: ClassType;
  readonly maxHp: number;
  readonly energy: number;
  /** Singular flavor name for energy; displays as "Energy" when absent. */
  readonly energyName?: string;
  /** Cards drawn at the start of each of the combatant's own turns. */
  readonly handDraw: number;
  /** Added to the combatant's d20 when initiative is rolled each round. */
  readonly initiativeBonus: number;
  readonly defaultDeck: string;
  readonly smallImage?: string;
  readonly largeImage?: string;
}

/** The energy label a class displays. */
export function energyNameOf(klass: Pick<CanonicalClass, 'energyName'>): string {
  return klass.energyName ?? 'Energy';
}

const CLASS_FIELDS: ReadonlySet<string> = new Set([
  'name', 'description', 'classType', 'maxHp', 'energy', 'energyName', 'handDraw', 'initiativeBonus', 'defaultDeck', 'smallImage', 'largeImage'
]);

/**
 * Validates one raw `classes.json` entry, throwing on the first problem. The
 * one copy of the per-class rules: content validation and the card editor's
 * class store both use it. Name uniqueness spans classes, so callers check it.
 */
export function validateClass(classId: string, raw: unknown, decks: { has(deckId: string): boolean }): CanonicalClass {
  const fail = (problem: string): never => { throw new Error(`Class ${classId} ${problem}`); };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return fail('is not an object');
  const entry = raw as Record<string, unknown>;
  const extra = Object.keys(entry).find(key => !CLASS_FIELDS.has(key));
  if (extra !== undefined) fail(`has an unexpected field: ${extra}`);
  for (const field of ['name', 'description'] as const) {
    if (typeof entry[field] !== 'string' || entry[field].trim() === '') fail(`is missing ${field}`);
  }
  if (!CLASS_TYPES.includes(entry.classType as ClassType)) fail(`has an invalid classType: ${String(entry.classType)}`);
  for (const field of ['maxHp', 'energy', 'handDraw'] as const) {
    if (!Number.isInteger(entry[field]) || (entry[field] as number) < 1) fail(`has an invalid ${field} (an integer of at least 1): ${String(entry[field])}`);
  }
  if (!Number.isInteger(entry.initiativeBonus)) fail(`has an invalid initiativeBonus (an integer): ${String(entry.initiativeBonus)}`);
  if (entry.energyName !== undefined && (typeof entry.energyName !== 'string' || entry.energyName.trim() === '')) fail('has an empty energyName');
  for (const field of ['smallImage', 'largeImage'] as const) {
    if (entry[field] !== undefined && !isSafeImageFilename(entry[field])) fail(`has an unsafe ${field} (a .jpg, .jpeg or .png filename in src/art/portraits/, with no separators, '..' or ':'): ${String(entry[field])}`);
  }
  if (typeof entry.defaultDeck !== 'string' || !decks.has(entry.defaultDeck)) fail(`references unknown default deck: ${String(entry.defaultDeck)}`);
  return {
    name: entry.name as string,
    description: entry.description as string,
    classType: entry.classType as ClassType,
    maxHp: entry.maxHp as number,
    energy: entry.energy as number,
    ...(entry.energyName !== undefined ? { energyName: entry.energyName as string } : {}),
    handDraw: entry.handDraw as number,
    initiativeBonus: entry.initiativeBonus as number,
    defaultDeck: entry.defaultDeck as string,
    ...(entry.smallImage !== undefined ? { smallImage: entry.smallImage as string } : {}),
    ...(entry.largeImage !== undefined ? { largeImage: entry.largeImage as string } : {})
  };
}

/** Filename safety only: a portrait filename (src/content/art.ts); whether the file exists is not checked here. */
export function isSafeImageFilename(value: unknown): value is string {
  return isPortraitFilename(value);
}

/**
 * A seat's identity in a battle; its stats come from the class it plays as. How an AI seat plays is the seat's
 * own `aiProfile` (absent: the default profile), never its class's.
 */
export interface CombatantSeat { id: string; name: string; team: number; controller: Controller; aiProfile?: string }

/**
 * Flattens a seat, the class it plays as, and its chosen deck (the class's
 * default deck unless overridden) into the flat spec rules consume, copying
 * the seat's AI profile through. Stats, the initiative bonus included, arrive flat, so rules never read the class.
 */
export function combatantSpecFor(seat: CombatantSeat, classId: string, klass: CanonicalClass, deckId: string = klass.defaultDeck): CombatantSpec {
  return {
    id: seat.id, name: seat.name, team: seat.team, controller: seat.controller,
    classId, ...(seat.aiProfile === undefined ? {} : { aiProfile: seat.aiProfile }),
    maxHp: klass.maxHp, energy: klass.energy, handDraw: klass.handDraw, initiativeBonus: klass.initiativeBonus, deck: deckId
  };
}
