import cardsJson from './data/cards.json' with { type: 'json' };
import decksJson from './data/decks.json' with { type: 'json' };
import { modeSpecs, type CombatantSpec } from './modes.js';
import type { CardDefinition, Controller, Effect, Mode, StagingCondition, SynergyDefinition } from '../rules/types.js';

/** Plainly-typed raw content shapes, as they appear in the JSON data files. */
export type RawEffect = { kind: string; amount?: unknown; duration?: unknown };
export type RawCard = { id?: string; name?: string; colour?: string; actionCost?: number; synergyCost?: number; exhaust?: unknown; action?: RawEffect[]; synergy?: { conditions?: unknown; fallback?: unknown; effect: RawEffect; expiresAfterTurn?: unknown }; art_family?: unknown; art_tier?: unknown };
export type RawDeck = { name?: unknown; description?: unknown; deckType?: unknown; cards?: unknown };
export type RawContent = {
  cards: RawCard[];
  decks: Record<string, RawDeck>;
  modes: Record<Mode, Array<{ id?: string; name?: string; team?: number; controller?: string; maxHp?: number; energy?: number; deck?: string }>>;
};

/** A playtesting label for who a deck is meant for; nothing filters or restricts by it. */
export type DeckType = 'player' | 'enemy' | 'both';
export const DECK_TYPES: readonly DeckType[] = ['player', 'enemy', 'both'];

/** A canonical deck: its player-facing metadata and the card ids it deals. */
export interface CanonicalDeck {
  readonly name: string;
  readonly description: string;
  readonly deckType: DeckType;
  readonly cards: readonly string[];
}

export interface ContentCatalog {
  cards: readonly CardDefinition[];
  decks: ReadonlyMap<string, CanonicalDeck>;
  modeSpecs: Readonly<Record<Mode, readonly CombatantSpec[]>>;
}

const EFFECT_KINDS = new Set(['damage', 'defend', 'heal', 'draw', 'poison', 'strength', 'frail', 'shieldTeam', 'damageAll']);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function requireNumber(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`Invalid ${what}: ${String(value)}`);
  return value;
}

function validateEffect(effect: RawEffect, cardId: string): void {
  if (!isObject(effect) || typeof effect.kind !== 'string' || !EFFECT_KINDS.has(effect.kind)) {
    throw new Error(`Card ${cardId} has an invalid effect kind: ${isObject(effect) ? String(effect.kind) : 'non-object'}`);
  }
  const amount = requireNumber(effect.amount, `${cardId} effect amount`);
  if (amount < 0) throw new Error(`Card ${cardId} has a negative effect amount`);
  if (effect.kind === 'damageAll' && amount === 0) throw new Error(`Card ${cardId} has a damageAll effect with no amount`);
  if (effect.kind === 'poison' || effect.kind === 'strength' || effect.kind === 'frail') {
    if (requireNumber(effect.duration, `${cardId} effect duration`) < 0) throw new Error(`Card ${cardId} has a negative effect duration`);
  }
}

function validateEffects(effects: unknown, cardId: string, what: string): Effect[] {
  if (!Array.isArray(effects)) throw new Error(`Card ${cardId} ${what} is not a list of effects`);
  return effects.map(effect => { validateEffect(effect as RawEffect, cardId); return effect as Effect; });
}

/** The fields each staging condition type takes besides `type`. */
const CONDITION_FIELDS: Readonly<Record<StagingCondition['type'], readonly string[]>> = {
  selfHpBelow: ['threshold'],
  didNotDefendLastTurn: []
};

function validateCondition(condition: unknown, cardId: string): StagingCondition {
  if (!isObject(condition) || typeof condition.type !== 'string' || !Object.hasOwn(CONDITION_FIELDS, condition.type)) {
    throw new Error(`Card ${cardId} has an unknown staging condition type: ${isObject(condition) ? String(condition.type) : String(condition)}`);
  }
  const type = condition.type as StagingCondition['type'];
  const extra = Object.keys(condition).find(key => key !== 'type' && !CONDITION_FIELDS[type].includes(key));
  if (extra !== undefined) throw new Error(`Card ${cardId} has a ${type} staging condition with an unexpected field: ${extra}`);
  if (type === 'didNotDefendLastTurn') return { type };
  const threshold = condition.threshold;
  if (typeof threshold !== 'number' || !(threshold > 0 && threshold <= 1)) {
    throw new Error(`Card ${cardId} has a selfHpBelow staging condition whose threshold is not a fraction in (0, 1]: ${String(threshold)}`);
  }
  return { type, threshold };
}

function validateSynergy(synergy: NonNullable<RawCard['synergy']>, cardId: string): SynergyDefinition {
  let conditions: StagingCondition[] | undefined;
  if (synergy.conditions !== undefined) {
    if (!Array.isArray(synergy.conditions)) throw new Error(`Card ${cardId} staging conditions are not a list of conditions`);
    conditions = synergy.conditions.map(condition => validateCondition(condition, cardId));
  }
  const fallback = synergy.fallback === undefined ? undefined : validateEffects(synergy.fallback, cardId, 'fallback');
  validateEffect(synergy.effect, cardId);
  const expires = requireNumber(synergy.expiresAfterTurn, `Card ${cardId} expiresAfterTurn`);
  if (expires < 0) throw new Error(`Card ${cardId} has a negative expiresAfterTurn`);
  return {
    ...(conditions ? { conditions } : {}),
    ...(fallback ? { fallback } : {}),
    effect: synergy.effect as unknown as Effect,
    expiresAfterTurn: expires
  };
}

function validateCard(card: RawCard, ids: Set<string>): CardDefinition {
  if (!isObject(card)) throw new Error('Card entry is not an object');
  if (typeof card.id !== 'string' || card.id === '') throw new Error('Card is missing id');
  const cardId = card.id;
  if (ids.has(cardId)) throw new Error(`Duplicate card id: ${cardId}`);
  if (typeof card.name !== 'string' || card.name === '') throw new Error(`Card ${cardId} is missing name`);
  if (typeof card.colour !== 'string' || card.colour === '') throw new Error(`Card ${cardId} is missing colour`);
  for (const field of ['actionCost', 'synergyCost'] as const) {
    const cost = requireNumber(card[field], `Card ${cardId} ${field} cost`);
    if (cost < 0) throw new Error(`Card ${cardId} has a negative ${field} cost`);
  }
  const hasAction = Array.isArray(card.action);
  const hasSynergy = isObject(card.synergy);
  if (!hasAction && !hasSynergy) throw new Error(`Card ${cardId} has neither action nor synergy`);
  // A Synergy card is played only by staging it, so a card is one or the other.
  if (hasAction && hasSynergy) throw new Error(`Card ${cardId} has both action and synergy; a card is one or the other`);
  const action = hasAction ? validateEffects(card.action, cardId, 'action') : undefined;
  const synergy = hasSynergy ? validateSynergy(card.synergy!, cardId) : undefined;
  ids.add(cardId);
  return {
    id: cardId,
    name: card.name,
    colour: card.colour,
    actionCost: card.actionCost as number,
    synergyCost: card.synergyCost as number,
    ...(card.exhaust === true ? { exhaust: true } : {}),
    ...(action ? { action } : {}),
    ...(synergy ? { synergy } : {}),
    ...(typeof card.art_family === 'string' ? { art_family: card.art_family } : {}),
    ...(typeof card.art_tier === 'number' ? { art_tier: card.art_tier } : {})
  } as CardDefinition;
}

function validateCombatantSpec(spec: RawContent['modes'][Mode][number], mode: Mode, seen: Set<string>, decks: ReadonlyMap<string, CanonicalDeck>): CombatantSpec {
  if (!isObject(spec)) throw new Error(`Mode ${mode} has a non-object combatant spec`);
  if (typeof spec.id !== 'string' || spec.id === '') throw new Error(`Mode ${mode} combatant is missing id`);
  if (seen.has(spec.id)) throw new Error(`Mode ${mode} has duplicate combatant id: ${spec.id}`);
  seen.add(spec.id);
  if (typeof spec.name !== 'string' || spec.name === '') throw new Error(`Mode ${mode} combatant ${spec.id} is missing name`);
  if (typeof spec.team !== 'number' || spec.team < 0) throw new Error(`Mode ${mode} combatant ${spec.id} has an invalid team`);
  if (spec.controller !== 'human' && spec.controller !== 'ai') throw new Error(`Mode ${mode} combatant ${spec.id} has an invalid controller: ${String(spec.controller)}`);
  if (typeof spec.maxHp !== 'number' || spec.maxHp <= 0) throw new Error(`Mode ${mode} combatant ${spec.id} has invalid maxHp`);
  if (typeof spec.energy !== 'number' || spec.energy <= 0) throw new Error(`Mode ${mode} combatant ${spec.id} has invalid energy`);
  if (spec.deck !== undefined && typeof spec.deck !== 'string') throw new Error(`Mode ${mode} combatant ${spec.id} has an invalid deck`);
  const controller = spec.controller as Controller;
  const deck = spec.deck !== undefined && decks.has(spec.deck) ? spec.deck : defaultDeckFor(controller, decks);
  return { id: spec.id, name: spec.name, team: spec.team, controller, maxHp: spec.maxHp, energy: spec.energy, deck };
}

/**
 * The deck a seat starts with when its mode spec names none, or names one the
 * card editor has since deleted: the first deck whose deck type suits the
 * controller (player or both for humans, enemy or both for AI), else the first
 * deck of all. Deck type only orders the preference; it never restricts.
 */
export function defaultDeckFor(controller: Controller, decks: ReadonlyMap<string, CanonicalDeck>): string {
  const suits: DeckType = controller === 'human' ? 'player' : 'enemy';
  for (const [deckId, deck] of decks) {
    if (deck.deckType === suits || deck.deckType === 'both') return deckId;
  }
  const first = decks.keys().next();
  if (first.done) throw new Error('No decks: add at least one deck in the card editor');
  return first.value;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function validateDeck(deckId: string, deck: RawDeck, cardIds: Set<string>): CanonicalDeck {
  if (Array.isArray(deck)) throw new Error(`Deck ${deckId} uses the legacy bare card list; migrate it to { name, description, deckType, cards }`);
  if (!isObject(deck)) throw new Error(`Deck ${deckId} is not an object`);
  if (!isNonEmptyString(deck.name)) throw new Error(`Deck ${deckId} is missing name`);
  if (!isNonEmptyString(deck.description)) throw new Error(`Deck ${deckId} is missing description`);
  if (!DECK_TYPES.includes(deck.deckType as DeckType)) throw new Error(`Deck ${deckId} has an invalid deckType: ${String(deck.deckType)}`);
  if (!Array.isArray(deck.cards) || deck.cards.length === 0) throw new Error(`Deck ${deckId} is empty`);
  for (const cardId of deck.cards) {
    if (!cardIds.has(cardId as string)) throw new Error(`Deck ${deckId} references unknown card: ${String(cardId)}`);
  }
  return { name: deck.name, description: deck.description, deckType: deck.deckType as DeckType, cards: [...(deck.cards as string[])] };
}

/** Validates the full content catalog: cards, decks, and every mode spec. Throws on the first problem. */
export function validateContent(content: RawContent): { cards: CardDefinition[]; decks: Map<string, CanonicalDeck>; modeSpecs: Record<Mode, CombatantSpec[]> } {
  const ids = new Set<string>();
  const cards = content.cards.map(card => validateCard(card, ids));
  const decks = new Map<string, CanonicalDeck>();
  const deckNames = new Map<string, string>();
  for (const [deckId, raw] of Object.entries(content.decks)) {
    const deck = validateDeck(deckId, raw, ids);
    const key = deck.name.trim().toLowerCase();
    const clash = deckNames.get(key);
    if (clash !== undefined) throw new Error(`Duplicate deck name "${deck.name.trim()}": decks ${clash} and ${deckId}`);
    deckNames.set(key, deckId);
    decks.set(deckId, deck);
  }
  const expectedModes: Mode[] = ['pve', 'coop', 'pvp'];
  const validatedSpecs = new Map<Mode, CombatantSpec[]>();
  for (const mode of expectedModes) {
    const specs = content.modes[mode];
    if (!Array.isArray(specs) || specs.length === 0) throw new Error(`Mode ${mode} has no combatant specs`);
    const seen = new Set<string>();
    validatedSpecs.set(mode, specs.map(spec => validateCombatantSpec(spec, mode, seen, decks)));
  }
  const modeSpecs = Object.fromEntries(validatedSpecs) as Record<Mode, CombatantSpec[]>;
  return { cards, decks, modeSpecs };
}

/** Validates raw content and freezes it into a catalog. Throws on the first problem. */
export function createContentCatalog(content: RawContent): ContentCatalog {
  const validated = validateContent(content);
  return Object.freeze({ cards: Object.freeze(validated.cards), decks: validated.decks, modeSpecs: Object.fromEntries(Object.entries(validated.modeSpecs).map(([mode, specs]) => [mode, Object.freeze(specs)])) as Record<Mode, readonly CombatantSpec[]> });
}

/** The injectable collaborator `loadContentCatalog` caches into — see its own doc comment. */
export class ContentCatalogCache {
  private value: ContentCatalog | undefined;

  get(): ContentCatalog | undefined {
    return this.value;
  }

  set(catalog: ContentCatalog): ContentCatalog {
    this.value = catalog;
    return catalog;
  }

  clear(): void {
    this.value = undefined;
  }
}

const defaultCache = new ContentCatalogCache();

/**
 * Loads and validates the shipped content once; invalid content fails fast at
 * startup. `cache` is injectable (defaulting to the shared module instance)
 * so every call site keeps its existing zero-argument call while a test can
 * still substitute its own cache instance instead of reaching for the
 * process-wide default.
 */
export function loadContentCatalog(cache: ContentCatalogCache = defaultCache): ContentCatalog {
  const cached = cache.get();
  if (cached) return cached;
  return cache.set(createContentCatalog({ cards: cardsJson as RawCard[], decks: decksJson as Record<string, RawDeck>, modes: modeSpecs }));
}

/** Test-only: clears the cached catalog so the next loadContentCatalog() call re-validates. */
export function resetContentCatalogForTests(cache: ContentCatalogCache = defaultCache): void {
  cache.clear();
}