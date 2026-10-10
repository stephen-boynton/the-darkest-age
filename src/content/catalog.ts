import cardsJson from './data/cards.json' with { type: 'json' };
import decksJson from './data/decks.json' with { type: 'json' };
import classesJson from './data/classes.json' with { type: 'json' };
import { ADDED_ENEMY_AI_PROFILE, ADDED_ENEMY_CLASS, modeSpecs, type ModeSeat } from './modes.js';
import { validateClass, type CanonicalClass } from './classes.js';
import { retiredDeckTypeError } from './decks.js';
import { DIE_SIDES, isDieSides, isValidHitsOn } from '../rules/roll.js';
import { CARD_TAGS, DAMAGE_TYPES, DERIVED_TAGS, cardTags, type CardTag } from '../rules/tags.js';
import { COMBO_KEYS, type AiProfileId, type CardDefinition, type ComboDefinition, type ComboKey, type Controller, type Effect, type Mode, type StagingCondition } from '../rules/types.js';

/** Plainly-typed raw content shapes, as they appear in the JSON data files. */
export type RawEffect = { kind: string; amount?: unknown; duration?: unknown; tag?: unknown; sides?: unknown; hitsOn?: unknown; success?: unknown; failure?: unknown };
export type RawCard = { id?: string; name?: string; colour?: string; actionCost?: number; exhaust?: unknown; tags?: unknown; action?: RawEffect[]; combo?: { key?: unknown; conditions?: unknown; effect: RawEffect; expiresAfterTurn?: unknown }; art_family?: unknown; art_tier?: unknown };
export type RawDeck = { name?: unknown; description?: unknown; cards?: unknown };
export type RawContent = {
  cards: RawCard[];
  decks: Record<string, RawDeck>;
  /** `classes.json`; absent when the file is missing. */
  classes?: Record<string, unknown>;
  modes: Record<Mode, Array<{ id?: string; name?: string; team?: number; controller?: string; classId?: string; aiProfile?: string }>>;
  /** The class an enemy the Host adds in the lobby plays as. */
  addedEnemyClass: string;
  /** The AI profile an added enemy plays; absent means the default profile. */
  addedEnemyAiProfile?: string;
};

/** A canonical deck: its player-facing metadata and the card ids it deals. */
export interface CanonicalDeck {
  readonly name: string;
  readonly description: string;
  readonly cards: readonly string[];
}

export interface ContentCatalog {
  cards: readonly CardDefinition[];
  decks: ReadonlyMap<string, CanonicalDeck>;
  /** Classes in file order. */
  classes: ReadonlyMap<string, CanonicalClass>;
  /** Mode seats as class references, never pre-resolved: the lobby can switch a seat's class. */
  modeSpecs: Readonly<Record<Mode, readonly ModeSeat[]>>;
  addedEnemyClass: string;
  addedEnemyAiProfile?: string;
}

const EFFECT_KINDS = new Set(['damage', 'defend', 'heal', 'draw', 'poison', 'strength', 'frail', 'shieldTeam', 'defendOther', 'damageAll', 'loseHp', 'roll', 'disarm', 'taunt', 'tauntAll', 'vulnerable']);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function requireNumber(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`Invalid ${what}: ${String(value)}`);
  return value;
}

/** Where an effect list sits on a card: its action, a Roll's branch in its action, or its combo version's effect. */
type EffectPlacement = 'action' | 'branch' | 'effect';

function validateEffect(effect: RawEffect, cardId: string, placement: EffectPlacement): void {
  if (!isObject(effect) || typeof effect.kind !== 'string' || !EFFECT_KINDS.has(effect.kind)) {
    throw new Error(`Card ${cardId} has an invalid effect kind: ${isObject(effect) ? String(effect.kind) : 'non-object'}`);
  }
  if (effect.kind === 'loseHp' && placement === 'effect') {
    throw new Error(`Card ${cardId} has loseHp in its combo effect; HP loss may appear only in an action list`);
  }
  if (effect.kind === 'roll') {
    validateRoll(effect, cardId, placement);
    return;
  }
  if (effect.kind === 'disarm' || effect.kind === 'taunt' || effect.kind === 'tauntAll') {
    if (Object.hasOwn(effect, 'amount')) throw new Error(`Card ${cardId} has a ${effect.kind} effect with an amount; ${effect.kind} takes only a duration`);
    if (requireNumber(effect.duration, `${cardId} ${effect.kind} duration`) < 1) throw new Error(`Card ${cardId} has a ${effect.kind} effect whose duration is not at least 1`);
    return;
  }
  if (effect.kind === 'vulnerable') {
    // Any known tag, the derived damage tag included: Vulnerable to damage amplifies every damage hit.
    if (!(CARD_TAGS as readonly unknown[]).includes(effect.tag)) throw new Error(`Card ${cardId} has a vulnerable effect with an unknown tag: ${String(effect.tag)}`);
    if (requireNumber(effect.amount, `${cardId} vulnerable amount`) < 1) throw new Error(`Card ${cardId} has a vulnerable effect whose amount is not at least 1`);
    if (requireNumber(effect.duration, `${cardId} vulnerable duration`) < 1) throw new Error(`Card ${cardId} has a vulnerable effect whose duration is not at least 1`);
    return;
  }
  const amount = requireNumber(effect.amount, `${cardId} effect amount`);
  if (amount < 0) throw new Error(`Card ${cardId} has a negative effect amount`);
  if (effect.kind === 'damageAll' && amount === 0) throw new Error(`Card ${cardId} has a damageAll effect with no amount`);
  if (effect.kind === 'loseHp') {
    if (amount < 1) throw new Error(`Card ${cardId} has a loseHp effect whose amount is not at least 1`);
    if (Object.hasOwn(effect, 'duration')) throw new Error(`Card ${cardId} has a loseHp effect with a duration; HP loss is immediate`);
  }
  if (effect.kind === 'poison' || effect.kind === 'strength' || effect.kind === 'frail') {
    if (requireNumber(effect.duration, `${cardId} effect duration`) < 0) throw new Error(`Card ${cardId} has a negative effect duration`);
  }
}

function validateEffects(effects: unknown, cardId: string): Effect[] {
  if (!Array.isArray(effects)) throw new Error(`Card ${cardId} action is not a list of effects`);
  const validated = effects.map(effect => { validateEffect(effect as RawEffect, cardId, 'action'); return effect as Effect; });
  if (validated.filter(effect => effect.kind === 'roll').length > 1) throw new Error(`Card ${cardId} has more than one Roll; a card may have only one Roll`);
  return validated;
}

/** The allowed die sizes as prose: "d4, d6, d8, d10, d12 or d20". */
function dieSizesList(): string {
  const names = DIE_SIDES.map(sides => `d${sides}`);
  return `${names.slice(0, -1).join(', ')} or ${names.at(-1)!}`;
}

/**
 * A Roll sits only in an action list, never nested in another Roll's branch: a die of an allowed size, a Hit
 * number from 2 to that size, a non-empty success list and, when present, a non-empty failure list.
 */
function validateRoll(roll: RawEffect, cardId: string, placement: EffectPlacement): void {
  if (placement === 'branch') throw new Error(`Card ${cardId} has a Roll nested inside a Roll's branch; Rolls can't be nested`);
  if (placement !== 'action') throw new Error(`Card ${cardId} has a roll in its combo ${placement}; a Roll may appear only in an action list`);
  if (!isDieSides(roll.sides)) throw new Error(`Card ${cardId} has a Roll whose die is d${String(roll.sides)}; the die must be ${dieSizesList()}`);
  if (!isValidHitsOn(roll.sides, roll.hitsOn)) throw new Error(`Card ${cardId} has a Roll whose Hit number is ${String(roll.hitsOn)}; it must be an integer between 2 and ${roll.sides}`);
  if (!Array.isArray(roll.success) || roll.success.length === 0) throw new Error(`Card ${cardId} has a Roll with no success effects; a Roll needs at least one success effect`);
  if (roll.failure !== undefined && !Array.isArray(roll.failure)) throw new Error(`Card ${cardId} has a Roll whose failure branch is not a list of effects`);
  if (roll.failure?.length === 0) throw new Error(`Card ${cardId} has a Roll whose failure branch is empty; add a failure effect or leave the branch out`);
  for (const effect of [...roll.success, ...(roll.failure ?? [])]) validateEffect(effect as RawEffect, cardId, 'branch');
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

function validateCombo(combo: NonNullable<RawCard['combo']>, cardId: string): ComboDefinition {
  if (!(COMBO_KEYS as readonly unknown[]).includes(combo.key)) {
    throw new Error(`Card ${cardId} has an unknown combo key: ${String(combo.key)}; the keys are ${COMBO_KEYS.join(', ')}`);
  }
  let conditions: StagingCondition[] | undefined;
  if (combo.conditions !== undefined) {
    if (!Array.isArray(combo.conditions)) throw new Error(`Card ${cardId} staging conditions are not a list of conditions`);
    conditions = combo.conditions.map(condition => validateCondition(condition, cardId));
  }
  validateEffect(combo.effect, cardId, 'effect');
  const expires = requireNumber(combo.expiresAfterTurn, `Card ${cardId} expiresAfterTurn`);
  if (expires < 0) throw new Error(`Card ${cardId} has a negative expiresAfterTurn`);
  return {
    key: combo.key as ComboKey,
    ...(conditions ? { conditions } : {}),
    effect: combo.effect as unknown as Effect,
    expiresAfterTurn: expires
  };
}

/** Authored tags: known tags, each at most once, never a tag derived from the effects. */
function validateTags(tags: unknown, cardId: string): CardTag[] {
  if (!Array.isArray(tags)) throw new Error(`Card ${cardId} tags are not a list of tags`);
  for (const tag of tags) {
    if (!(CARD_TAGS as readonly unknown[]).includes(tag)) throw new Error(`Card ${cardId} has an unknown tag: ${String(tag)}`);
    if (DERIVED_TAGS.includes(tag as CardTag)) throw new Error(`Card ${cardId} authors the ${String(tag)} tag, but ${String(tag)} is derived from effects; remove it`);
  }
  if (new Set(tags).size !== tags.length) throw new Error(`Card ${cardId} lists a tag more than once`);
  return [...(tags as CardTag[])];
}

function validateCard(card: RawCard, ids: Set<string>): CardDefinition {
  if (!isObject(card)) throw new Error('Card entry is not an object');
  if (typeof card.id !== 'string' || card.id === '') throw new Error('Card is missing id');
  const cardId = card.id;
  if (ids.has(cardId)) throw new Error(`Duplicate card id: ${cardId}`);
  if (typeof card.name !== 'string' || card.name === '') throw new Error(`Card ${cardId} is missing name`);
  if (typeof card.colour !== 'string' || card.colour === '') throw new Error(`Card ${cardId} is missing colour`);
  if (Object.hasOwn(card, 'synergy')) throw new Error(`Card ${cardId} still has a synergy block; synergy cards are retired, so author the card's action and a combo version instead`);
  const cost = requireNumber(card.actionCost, `Card ${cardId} actionCost cost`);
  if (cost < 0) throw new Error(`Card ${cardId} has a negative actionCost cost`);
  if (!Array.isArray(card.action)) throw new Error(`Card ${cardId} has no action; every card can be played`);
  const action = validateEffects(card.action, cardId);
  const combo = isObject(card.combo) ? validateCombo(card.combo, cardId) : undefined;
  if (card.combo !== undefined && !combo) throw new Error(`Card ${cardId} combo is not an object`);
  const tags = card.tags === undefined ? undefined : validateTags(card.tags, cardId);
  ids.add(cardId);
  const definition = {
    id: cardId,
    name: card.name,
    colour: card.colour,
    actionCost: card.actionCost as number,
    ...(card.exhaust === true ? { exhaust: true } : {}),
    ...(tags ? { tags } : {}),
    action,
    ...(combo ? { combo } : {}),
    ...(typeof card.art_family === 'string' ? { art_family: card.art_family } : {}),
    ...(typeof card.art_tier === 'number' ? { art_tier: card.art_tier } : {})
  } as CardDefinition;
  const derived = cardTags(definition);
  if (derived.has('damage') && !DAMAGE_TYPES.some(type => derived.has(type))) {
    throw new Error(`Card ${cardId} deals damage but has no damage type (${DAMAGE_TYPES.slice(0, -1).join(', ')} or ${DAMAGE_TYPES.at(-1)}); tag it with one`);
  }
  return definition;
}

const MODE_SEAT_FIELDS: ReadonlySet<string> = new Set(['id', 'name', 'team', 'controller', 'classId', 'aiProfile']);

/**
 * The AI profile ids rules define. Content can't import rules' profile table, so it lists the ids here; the
 * `Record` over `AiProfileId` makes the type checker fail until a new profile is listed.
 */
const AI_PROFILE_IDS: Readonly<Record<AiProfileId, true>> = { rules: true, planner: true };

function isKnownAiProfile(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(AI_PROFILE_IDS, value);
}

function validateModeSeat(seat: RawContent['modes'][Mode][number], mode: Mode, seen: Set<string>, classes: ReadonlyMap<string, CanonicalClass>): ModeSeat {
  if (!isObject(seat)) throw new Error(`Mode ${mode} has a non-object combatant spec`);
  if (typeof seat.id !== 'string' || seat.id === '') throw new Error(`Mode ${mode} combatant is missing id`);
  if (seen.has(seat.id)) throw new Error(`Mode ${mode} has duplicate combatant id: ${seat.id}`);
  seen.add(seat.id);
  const extra = Object.keys(seat).find(key => !MODE_SEAT_FIELDS.has(key));
  if (extra !== undefined) throw new Error(`Mode ${mode} combatant ${seat.id} has an unexpected field: ${extra}`);
  if (typeof seat.name !== 'string' || seat.name === '') throw new Error(`Mode ${mode} combatant ${seat.id} is missing name`);
  if (typeof seat.team !== 'number' || seat.team < 0) throw new Error(`Mode ${mode} combatant ${seat.id} has an invalid team`);
  if (seat.controller !== 'human' && seat.controller !== 'ai') throw new Error(`Mode ${mode} combatant ${seat.id} has an invalid controller: ${String(seat.controller)}`);
  if (typeof seat.classId !== 'string' || !classes.has(seat.classId)) throw new Error(`Mode ${mode} combatant ${seat.id} references unknown class: ${String(seat.classId)}`);
  if (seat.aiProfile !== undefined && !isKnownAiProfile(seat.aiProfile)) throw new Error(`Mode ${mode} combatant ${seat.id} references unknown AI profile: ${String(seat.aiProfile)}`);
  return {
    id: seat.id, name: seat.name, team: seat.team, controller: seat.controller as Controller, classId: seat.classId,
    ...(seat.aiProfile === undefined ? {} : { aiProfile: seat.aiProfile })
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function validateDeck(deckId: string, deck: RawDeck, cardIds: Set<string>): CanonicalDeck {
  if (Array.isArray(deck)) throw new Error(`Deck ${deckId} uses the legacy bare card list; migrate it to { name, description, cards }`);
  if (!isObject(deck)) throw new Error(`Deck ${deckId} is not an object`);
  if (Object.hasOwn(deck, 'deckType')) throw new Error(retiredDeckTypeError(deckId));
  if (!isNonEmptyString(deck.name)) throw new Error(`Deck ${deckId} is missing name`);
  if (!isNonEmptyString(deck.description)) throw new Error(`Deck ${deckId} is missing description`);
  if (!Array.isArray(deck.cards) || deck.cards.length === 0) throw new Error(`Deck ${deckId} is empty`);
  for (const cardId of deck.cards) {
    if (!cardIds.has(cardId as string)) throw new Error(`Deck ${deckId} references unknown card: ${String(cardId)}`);
  }
  return { name: deck.name, description: deck.description, cards: [...(deck.cards as string[])] };
}

/** Validates the full content catalog: cards, decks, classes, and every mode spec. Throws on the first problem. */
export function validateContent(content: RawContent): { cards: CardDefinition[]; decks: Map<string, CanonicalDeck>; classes: Map<string, CanonicalClass>; modeSpecs: Record<Mode, ModeSeat[]>; addedEnemyClass: string; addedEnemyAiProfile?: string } {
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
  if (decks.size === 0) throw new Error('No decks: add at least one deck in the card editor');
  const classes = validateClasses(content.classes, decks);
  const expectedModes: Mode[] = ['pve', 'coop', 'pvp'];
  const validatedSpecs = new Map<Mode, ModeSeat[]>();
  for (const mode of expectedModes) {
    const specs = content.modes[mode];
    if (!Array.isArray(specs) || specs.length === 0) throw new Error(`Mode ${mode} has no combatant specs`);
    const seen = new Set<string>();
    validatedSpecs.set(mode, specs.map(spec => validateModeSeat(spec, mode, seen, classes)));
  }
  const modeSpecs = Object.fromEntries(validatedSpecs) as Record<Mode, ModeSeat[]>;
  if (!classes.has(content.addedEnemyClass)) throw new Error(`The added enemy references unknown class: ${String(content.addedEnemyClass)}`);
  const addedProfile = content.addedEnemyAiProfile;
  if (addedProfile !== undefined && !isKnownAiProfile(addedProfile)) throw new Error(`The added enemy references unknown AI profile: ${String(addedProfile)}`);
  return { cards, decks, classes, modeSpecs, addedEnemyClass: content.addedEnemyClass, ...(addedProfile === undefined ? {} : { addedEnemyAiProfile: addedProfile }) };
}

function validateClasses(raw: RawContent['classes'], decks: ReadonlyMap<string, CanonicalDeck>): Map<string, CanonicalClass> {
  if (!isObject(raw) || Array.isArray(raw) || Object.keys(raw).length === 0) throw new Error('No classes: add at least one class in the card editor');
  const classes = new Map<string, CanonicalClass>();
  const names = new Map<string, string>();
  for (const [classId, entry] of Object.entries(raw)) {
    const klass = validateClass(classId, entry, decks);
    const key = klass.name.trim().toLowerCase();
    const clash = names.get(key);
    if (clash !== undefined) throw new Error(`Duplicate class name "${klass.name.trim()}": classes ${clash} and ${classId}`);
    names.set(key, classId);
    classes.set(classId, klass);
  }
  return classes;
}

/** Validates raw content and freezes it into a catalog. Throws on the first problem. */
export function createContentCatalog(content: RawContent): ContentCatalog {
  const validated = validateContent(content);
  return Object.freeze({
    cards: Object.freeze(validated.cards),
    decks: validated.decks,
    classes: validated.classes,
    modeSpecs: Object.fromEntries(Object.entries(validated.modeSpecs).map(([mode, specs]) => [mode, Object.freeze(specs)])) as Record<Mode, readonly ModeSeat[]>,
    addedEnemyClass: validated.addedEnemyClass,
    ...(validated.addedEnemyAiProfile === undefined ? {} : { addedEnemyAiProfile: validated.addedEnemyAiProfile })
  });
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
  return cache.set(createContentCatalog({ cards: cardsJson as RawCard[], decks: decksJson as Record<string, RawDeck>, classes: classesJson, modes: modeSpecs, addedEnemyClass: ADDED_ENEMY_CLASS,
    ...(ADDED_ENEMY_AI_PROFILE === undefined ? {} : { addedEnemyAiProfile: ADDED_ENEMY_AI_PROFILE }) }));
}

/** Test-only: clears the cached catalog so the next loadContentCatalog() call re-validates. */
export function resetContentCatalogForTests(cache: ContentCatalogCache = defaultCache): void {
  cache.clear();
}