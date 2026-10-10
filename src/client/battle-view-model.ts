/**
 * Battle screen view-model (battle-screen-view-model epic). Computes, as
 * plain data derived from the authoritative `BattleView` and client-side
 * played-event history, everything the battle screen's rendering layer draws — so that state is testable without
 * a DOM or canvas, and a DOM or Konva renderer only maps data onto nodes.
 *
 * Pure: no DOM, no Konva, no rules resolver. The animation lock stays with
 * the renderer; hand hover and selection (`HandInteraction`) and targeting
 * mode (`TargetingState`) are tracked here as pure transitions the renderer
 * drives. Played events map to plain visual-effect requests
 * (`computeVisualEffects`) that the renderer plays back.
 */
import type { BattleView } from '../session/battle-session.js';
import { defaultVulnerablePercentPerStack, type CardDefinition, type CardRow, type ComboKey, type Effect, type InitiativeEntry, type RollEffect, type Intent, type RejectReason, type StagingCondition, type Status, type ValidAction } from '../rules/types.js';
import type { PlayedEvent } from './event-batch-animator.js';
import { classImageUrl } from '../content/art.js';
import { hitChance, rollOf } from '../rules/roll.js';
import { allEffects, tagLabel, type CardTag } from '../rules/tags.js';
import { vulnerableTag } from '../rules/statuses.js';
import { classPlaceholder, describeTrait, energyNameOf, type CanonicalClass } from '../content/classes.js';

type PlayCardIntent = Extract<Intent, { kind: 'PLAY_CARD' }>;

export interface TurnState {
	turnNumber: number;
	/** Display name of the active combatant, or 'unknown' when absent. */
	activeName: string;
	/** Whether the active combatant is this seat. */
	isOwnTurn: boolean;
	/** Remaining turn time rounded up to whole seconds; null when untimed. */
	secondsRemaining: number | null;
	/** The turn header line exactly as the screen shows it: "Round N — X's turn". */
	headerText: string;
	/** This seat's MAIN-phase turn of a battle that is not over. */
	canEndTurn: boolean;
}

/**
 * Where one turn order entry stands this round: `done` acted already, `active`
 * is acting, `upcoming` is still to act, and `dead` died (anywhere in the order,
 * losing any turn it had left).
 */
export type TurnOrderState = 'done' | 'active' | 'upcoming' | 'dead';

/** One row of the turn tracker: a combatant's initiative this round and where it stands. */
export interface TurnOrderEntry extends InitiativeEntry {
	name: string;
	classId: string;
	state: TurnOrderState;
	/** The class's small image, or null when none is served, as on the combatant panels. */
	smallImageUrl: string | null;
	/** What the medallion shows when there is no image, or it fails to load. */
	placeholder: { initials: string; tint: string };
	/** The hover text: `describeInitiativeRoll`. */
	tooltip: string;
}

/** The turn tracker column: a "Round N" caption over this round's turn order. */
export interface TurnTracker {
	caption: string;
	entries: TurnOrderEntry[];
}

/** What the turn tracker reads from a view. */
export type TurnOrderView = Pick<BattleView, 'turnNumber' | 'activeIndex' | 'initiative' | 'combatants'>;

/**
 * Where a combatant's panel sits: the enemy row across the top, or the
 * own-status + ally cluster above the hand. Slots count left-to-right within
 * the region in seat order, living combatants only.
 */
export type PanelRegionKind = 'enemy-row' | 'own-cluster';

export interface PanelRegion {
	kind: PanelRegionKind;
	slot: number;
}

export interface PanelStatus {
	name: string;
	amount: number;
	/** Turns left before it wears off (the status's duration). */
	turns: number;
	/** The chip text: "poison 3", "taunted by Hero", or for Vulnerable "Fire Vulnerable 2 (2 turns)". */
	label: string;
	/** What it does in numbers, for a status that has a hover tooltip (Vulnerable): "Takes +50% fire damage". */
	tooltip?: string;
	/** The name of the combatant who applied it, for a status that has a source (Taunt). */
	taunter?: string;
}

/** A class trait as a panel shows it: its authored name, its generated rules text, and whether it has fired. */
export interface PanelTrait {
	name: string;
	text: string;
	/** A one-shot trait that has fired this battle. */
	spent: boolean;
}

export interface CombatantPanel {
	/** Seat index into `BattleView.combatants`; targeting and floats key off it. */
	index: number;
	id: string;
	name: string;
	/** Whether this combatant is this seat. */
	isOwn: boolean;
	/** The class it plays as, resolved by `classId` from bundled content; the raw id when unknown. */
	className: string;
	/** The class's energy name ("Energy" when it has none). */
	energyName: string;
	/** The class's small image, or null when none is served: the placeholder shows without a request. */
	smallImageUrl: string | null;
	/** What the medallion shows when there is no image, or it fails to load. */
	placeholder: { initials: string; tint: string };
	hp: number;
	maxHp: number;
	block: number;
	energy: number;
	maxEnergy: number;
	statuses: PanelStatus[];
	/** Its class's trait; null when the class has none or is unknown. */
	trait: PanelTrait | null;
	deckCount: number;
	discardCount: number;
	region: PanelRegion;
}

/**
 * The most recently played card id per combatant, keyed by combatant index — the
 * center play area's content. Client-side event history only: derived from
 * played `CardPlayed` events, never from server state.
 */
export type LastPlayedCards = Readonly<Record<number, string>>;

export const NO_LAST_PLAYED_CARDS: LastPlayedCards = Object.freeze({});

/** A die a combatant rolled: its size, Hit number, the face it showed, and whether it hit. */
export interface DieRoll {
	sides: number;
	hitsOn: number;
	value: number;
	success: boolean;
}

/**
 * Each combatant's latest roll, keyed by combatant index, until that combatant
 * plays another card — the center play area's result die. Client-side event
 * history only, like `LastPlayedCards`: derived from played `DieRolled` and
 * `CardPlayed` events, never from server state.
 */
export type LastRolls = Readonly<Record<number, DieRoll>>;

export const NO_LAST_ROLLS: LastRolls = Object.freeze({});

/**
 * The result die on a center play slot: the die's glyph, green for a hit and
 * red for a miss, showing the face value, captioned "4+ hit" or "4+ miss".
 */
export interface ResultDie extends DieRoll {
	glyph: DieGlyph;
	caption: string;
}

/**
 * One combatant's slot in the center play area: empty until that combatant
 * plays a card, then its most recently played card, drawn as a card face, and
 * the die that card rolled once it rolls.
 */
export type CenterPlaySlot =
	| { kind: 'empty'; combatantIndex: number; combatantName: string }
	| {
		kind: 'played'; combatantIndex: number; combatantName: string; cardId: string;
		/** The card's catalog definition; null for an unknown card. */
		card: CardDefinition | null;
		/** Display name, or the card id when unknown. */
		cardName: string;
		/** Short effect summary (`describeEffects`); empty for an unknown card. */
		summary: string;
		/** Full rules text for the hover tooltip (`describeCardDetails`); empty for an unknown card. */
		details: string;
		/** A Chance card's die badge; null for any other card, or an unknown one. */
		badge: DieBadge | null;
		/** The roll since this card was played; null before it rolls, or for a card with no Roll. */
		roll: ResultDie | null;
	};

/**
 * One staged slot as the strip shows it: the staged card with its owner, combo
 * key, and the turn it expires (`stagedTurn + combo.expiresAfterTurn`).
 */
export interface ComboSlotState {
	ownerName: string;
	cardName: string;
	key: ComboKey;
	expiryTurn: number;
}

/** One hand card row (play or stage) as its control shows it. */
export interface HandRowState {
	/** The row's cost from the card definition; null for an unknown card. */
	cost: number | null;
	/** Whether the server lists this row among the card's available rows. */
	playable: boolean;
	/**
	 * Why the row can't be played: the server's `unavailableReasons` value, or
	 * 'out_of_turn' when it gives none (no valid action for the card, e.g. off
	 * turn). Null when playable.
	 */
	disabledReason: RejectReason | null;
}

export interface HandCardState {
	/** Index into the seat's hand; intents key off it. */
	cardIndex: number;
	cardId: string;
	/** The card's catalog definition; null for an unknown card. */
	card: CardDefinition | null;
	/** Display name, or the card id when unknown. */
	name: string;
	/** Short effect summary (`describeEffects`), one line per face range; empty for an unknown card. */
	summary: string;
	/** Full rules text for the hover tooltip (`describeCardDetails`); empty for an unknown card. */
	details: string;
	/** A line explaining why the card can't be played for a reason the player can act on (Taunted, Disarmed); empty otherwise. */
	disabledNote: string;
	/** A Chance card's die badge; null for any other card, or an unknown one. */
	badge: DieBadge | null;
	rows: Record<CardRow, HandRowState>;
	hovered: boolean;
	selected: boolean;
}

/** The die-shaped glyph a die size draws as. */
export type DieGlyph = 'triangle' | 'square' | 'diamond' | 'hexagon';

/**
 * A Chance card's die badge, over the art's top-right corner: the die's glyph
 * carrying the Hit number ("4+"), with the die size ("d6") and the success
 * odds ("50%") underneath.
 */
export interface DieBadge {
	sides: number;
	hitsOn: number;
	/** The chance to hit as a whole percent, rounded. */
	odds: number;
	glyph: DieGlyph;
}

/** Which hand card, by index, the pointer is over and which is selected. */
export interface HandInteraction {
	hoveredIndex: number | null;
	selectedIndex: number | null;
}

export const NO_HAND_INTERACTION: HandInteraction = Object.freeze({ hoveredIndex: null, selectedIndex: null });

export interface HandCardsInput {
	view: BattleView;
	seat: number;
	validActions: readonly ValidAction[];
	cards: ReadonlyMap<string, CardDefinition>;
	interaction: HandInteraction;
}

export interface BattleViewModelInput {
	view: BattleView;
	turnMsRemaining: number | null;
	seat: number;
	/** Tracked via `recordLastPlayedCard`. */
	lastPlayedCards: LastPlayedCards;
	/** Tracked via `recordLastRoll`. */
	lastRolls: LastRolls;
	/** Catalog for staged and hand card names, costs, and expiry offsets. */
	cards: ReadonlyMap<string, CardDefinition>;
	/** Classes, for each panel's class name, energy name, and image. */
	classes: ReadonlyMap<string, CanonicalClass>;
	/** The server's per-card valid actions for this seat's hand. */
	validActions: readonly ValidAction[];
	/** Tracked via `setHoveredCard` / `setSelectedCard`. */
	handInteraction: HandInteraction;
	/** The `vulnerablePercentPerStack` setting, for Vulnerable tooltips; the rules default when absent. */
	vulnerablePercentPerStack?: number | undefined;
}

export interface BattleViewModel {
	turn: TurnState;
	/** One panel per living combatant, in seat order. */
	panels: CombatantPanel[];
	/** One entry per `BattleView.comboSlots` slot, in order; none when nothing is staged. */
	comboSlots: ComboSlotState[];
	/** This round's turn order, highest initiative first. */
	turnTracker: TurnTracker;
	lastPlayedCards: LastPlayedCards;
	/** One center play slot per combatant index, in seat order. */
	centerPlay: CenterPlaySlot[];
	/** The seat's hand cards, in hand order. */
	hand: HandCardState[];
}

/** The whole screen's view-model for one authoritative commit. */
export function computeBattleViewModel(input: BattleViewModelInput): BattleViewModel {
	return {
		turn: computeTurnState(input.view, input.seat, input.turnMsRemaining),
		panels: computeCombatantPanels(input.view, input.seat, input.classes, input.vulnerablePercentPerStack),
		comboSlots: computeComboSlots(input.view, input.cards),
		turnTracker: computeTurnTracker(input.view, input.classes),
		lastPlayedCards: input.lastPlayedCards,
		centerPlay: computeCenterPlaySlots(input.view, input.lastPlayedCards, input.cards, input.lastRolls),
		hand: computeHandCards({ view: input.view, seat: input.seat, validActions: input.validActions, cards: input.cards, interaction: input.handInteraction })
	};
}

export function computeTurnState(view: BattleView, seat: number, turnMsRemaining: number | null): TurnState {
	const activeName = view.combatants[view.activeIndex]?.name ?? 'unknown';
	const secondsRemaining = turnMsRemaining !== null ? Math.ceil(turnMsRemaining / 1000) : null;
	const isOwnTurn = view.activeIndex === seat;
	return {
		turnNumber: view.turnNumber,
		activeName,
		isOwnTurn,
		secondsRemaining,
		headerText: `Round ${view.turnNumber} — ${activeName}'s turn`
			+ (secondsRemaining !== null ? ` (${secondsRemaining}s left)` : ''),
		canEndTurn: isOwnTurn && view.phase === 'MAIN' && view.winnerTeam === null
	};
}

/** The turn tracker: this round's turn order under a "Round N" caption. */
export function computeTurnTracker(view: TurnOrderView, classes: ReadonlyMap<string, CanonicalClass>): TurnTracker {
	return { caption: `Round ${view.turnNumber}`, entries: computeTurnOrder(view, classes) };
}

/**
 * This round's turn order, one entry per `initiative` entry in initiative
 * order. The living before the active entry are done and those after it
 * upcoming; the dead are dead wherever they sit. With no active entry in the
 * order (a round rolled whose first turn has not started) every living entry
 * is upcoming. Pure, like the rest of the view-model: a reconnecting client's
 * fresh view shows the current round as is.
 */
export function computeTurnOrder(view: TurnOrderView, classes: ReadonlyMap<string, CanonicalClass>): TurnOrderEntry[] {
	const activePosition = view.initiative.findIndex(entry => entry.combatantIndex === view.activeIndex);
	return view.initiative.map((entry, position): TurnOrderEntry => {
		const combatant = view.combatants[entry.combatantIndex];
		const name = combatant?.name ?? `Combatant ${entry.combatantIndex}`;
		const classId = combatant?.classId ?? '';
		const klass = classes.get(classId);
		const state: TurnOrderState = !combatant?.alive ? 'dead'
			: position === activePosition ? 'active'
				: activePosition >= 0 && position < activePosition ? 'done' : 'upcoming';
		return {
			combatantIndex: entry.combatantIndex, roll: entry.roll, bonus: entry.bonus, total: entry.total,
			name, classId, state,
			smallImageUrl: classImageUrl(klass?.smallImage),
			placeholder: classPlaceholder({ id: classId, name: klass?.name ?? classId }),
			tooltip: describeInitiativeRoll(name, entry)
		};
	});
}

/** One initiative roll as the tracker's tooltip reads it: "Warden — d20 13 + 4 = 17", a negative bonus as "− 2". */
export function describeInitiativeRoll(name: string, entry: Pick<InitiativeEntry, 'roll' | 'bonus' | 'total'>): string {
	return `${name} — d20 ${entry.roll} ${entry.bonus < 0 ? '−' : '+'} ${Math.abs(entry.bonus)} = ${entry.total}`;
}

/**
 * Folds one played event into the turn tracker's view, so the tracker follows
 * a batch as it plays rather than waiting for the commit: `InitiativeRolled`
 * replaces the order and round with nobody active yet, `TurnStarted` marks its
 * actor active, and `ActorDied` marks its combatant dead. Any other event
 * returns `view` as is.
 */
export function applyPlayedEventToTurnOrder<V extends TurnOrderView>(view: V, played: PlayedEvent): V {
	const event = played.event as { type?: unknown; turnNumber?: unknown; activeIndex?: unknown; combatantIndex?: unknown; order?: unknown } | null;
	if (!event || typeof event !== 'object') return view;
	if (event.type === 'InitiativeRolled' && typeof event.turnNumber === 'number' && Array.isArray(event.order)) {
		return { ...view, turnNumber: event.turnNumber, activeIndex: -1, initiative: event.order as InitiativeEntry[] };
	}
	if (event.type === 'TurnStarted' && typeof event.turnNumber === 'number' && typeof event.activeIndex === 'number') {
		return { ...view, turnNumber: event.turnNumber, activeIndex: event.activeIndex };
	}
	if (event.type === 'ActorDied' && typeof event.combatantIndex === 'number') {
		const { combatantIndex } = event;
		return { ...view, combatants: view.combatants.map((combatant, index) => index === combatantIndex ? { ...combatant, alive: false } : combatant) };
	}
	return view;
}

/**
 * Panel data for every living combatant, split by team: the seat's own team
 * (itself plus any coop ally) goes to the own-status cluster, everyone else to
 * the enemy row. A seat with no combatant has no team, so all are enemies.
 * Each panel resolves its class by the opaque `classId`.
 */
export function computeCombatantPanels(view: BattleView, seat: number, classes: ReadonlyMap<string, CanonicalClass>, vulnerablePercentPerStack = defaultVulnerablePercentPerStack(undefined)): CombatantPanel[] {
	const ownTeam = view.combatants[seat]?.team ?? -1;
	const nextSlot: Record<PanelRegionKind, number> = { 'enemy-row': 0, 'own-cluster': 0 };
	const panels: CombatantPanel[] = [];
	view.combatants.forEach((combatant, index) => {
		if (!combatant.alive) return;
		const kind: PanelRegionKind = combatant.team === ownTeam ? 'own-cluster' : 'enemy-row';
		const klass = classes.get(combatant.classId);
		const className = klass?.name ?? combatant.classId;
		panels.push({
			index,
			id: combatant.id,
			name: combatant.name,
			isOwn: index === seat,
			className,
			energyName: klass ? energyNameOf(klass) : 'Energy',
			smallImageUrl: classImageUrl(klass?.smallImage),
			placeholder: classPlaceholder({ id: combatant.classId, name: className }),
			hp: combatant.hp,
			maxHp: combatant.maxHp,
			block: combatant.block,
			energy: combatant.energy,
			maxEnergy: combatant.maxEnergy,
			statuses: Object.entries(combatant.statuses).map(([name, value]) => {
				const taunter = name === 'taunt' && value.source !== undefined ? view.combatants[value.source]?.name : undefined;
				return panelStatus(name, value, taunter, vulnerablePercentPerStack);
			}),
			trait: klass?.trait && klass.traitName !== undefined
				? { name: klass.traitName, text: describeTrait(klass.trait), spent: combatant.traitSpent === true }
				: null,
			deckCount: combatant.deckCount,
			discardCount: combatant.discard.length,
			region: { kind, slot: nextSlot[kind]++ }
		});
	});
	return panels;
}

/** A status as its panel chip shows it. A status with no amount, such as disarm, reads as its name alone. */
function panelStatus(name: string, status: Status, taunter: string | undefined, vulnerablePercentPerStack: number): PanelStatus {
	const { amount, duration: turns } = status;
	const tag = vulnerableTag(name);
	if (tag !== undefined) {
		const label = `${vulnerableLabel(tag)} ${amount} (${plural(turns, 'turn')})`;
		const tooltip = `Takes +${amount * vulnerablePercentPerStack}% ${tag === 'damage' ? '' : `${tag} `}damage`;
		return { name, amount, turns, label, tooltip };
	}
	if (taunter !== undefined) return { name, amount, turns, label: `taunted by ${taunter}`, taunter };
	return { name, amount, turns, label: amount === 0 ? name : `${name} ${amount}` };
}

/** "Fire Vulnerable", or "Vulnerable to all damage" for the derived `damage` tag. */
function vulnerableLabel(tag: CardTag): string {
	return sentenceCase(vulnerableName(tag, 'Vulnerable'));
}

/** Vulnerable named by its tag, `word` naming the status: "fire vulnerable", or "vulnerable to all damage" for the derived `damage` tag. */
function vulnerableName(tag: CardTag, word = 'vulnerable'): string {
	return tag === 'damage' ? `${word} to ${tagLabel(tag)}` : `${tag} ${word}`;
}

/**
 * The combo strip, slot by slot. An unknown owner shows as '?', an unknown
 * card by its id with no expiry offset.
 */
export function computeComboSlots(view: BattleView, cards: ReadonlyMap<string, CardDefinition>): ComboSlotState[] {
	return view.comboSlots.map(slot => {
		const card = cards.get(slot.cardId);
		return {
			ownerName: view.combatants[slot.ownerIndex]?.name ?? '?',
			cardName: card?.name ?? slot.cardId,
			key: slot.key,
			expiryTurn: slot.stagedTurn + (card?.combo?.expiresAfterTurn ?? 0)
		};
	});
}

/**
 * The seat's hand, card by card in hand order, with per-row playability from
 * the server's valid actions and the tracked hover/selection. A seat whose
 * combatant carries no hand has no hand cards.
 */
export function computeHandCards(input: HandCardsInput): HandCardState[] {
	const { view, seat, validActions, cards, interaction } = input;
	const own = view.combatants[seat];
	const ids = own && Array.isArray(own.hand) ? own.hand : [];
	return ids.map((cardId, cardIndex) => {
		const card = cards.get(cardId) ?? null;
		const action = validActions.find(a => a.cardIndex === cardIndex);
		const rowState = (row: CardRow, cost: number | undefined): HandRowState => {
			const playable = !!action && action.availableRows.includes(row);
			return {
				cost: cost ?? null,
				playable,
				disabledReason: playable ? null : action?.unavailableReasons[row] ?? 'out_of_turn'
			};
		};
		const rows = { action: rowState('action', card?.actionCost), stage: rowState('stage', card?.actionCost) };
		return {
			cardIndex,
			cardId,
			card,
			name: card?.name ?? cardId,
			summary: card ? describeEffects(card) : '',
			details: card ? describeCardDetails(card) : '',
			disabledNote: card ? disabledNoteOf(card, rows) : '',
			badge: badgeOf(card),
			rows,
			hovered: interaction.hoveredIndex === cardIndex,
			selected: interaction.selectedIndex === cardIndex
		};
	});
}

/** The readable reason for a row's status-imposed block, shown under the card's rules text; empty for any other reason. */
export function describeDisabledReason(reason: RejectReason | null): string {
	switch (reason) {
		case 'taunted': return 'Taunted: cannot play attack-all';
		case 'disarmed': return 'Disarmed: cannot play damage cards';
		default: return '';
	}
}

function disabledNoteOf(_card: CardDefinition, rows: Record<CardRow, HandRowState>): string {
	return describeDisabledReason(rows.action.disabledReason) || describeDisabledReason(rows.stage.disabledReason);
}

/**
 * A short human-readable effect summary for one canonical card: its
 * `describeEffectLines`, one per line.
 */
export function describeEffects(card: CardDefinition): string {
	return describeEffectLines(card).join('\n');
}

/**
 * A card's effect summary, line by line. An action list reads its
 * unconditional effects first; a Chance card then reads its Roll by face
 * range, the success range ("4–6: Deal 12", or "6: Deal 20" when only the top
 * face hits) and then the failure range when it has a failure branch ("1–3:
 * Lose 3 HP"). A card with a combo version then reads condition and combo
 * effect on one line. Each effect list reads in sentence case.
 */
export function describeEffectLines(card: CardDefinition): string[] {
	const lines: string[] = [];
	const unconditional = card.action.filter(effect => effect.kind !== 'roll');
	if (unconditional.length > 0) lines.push(describeEffectList(unconditional));
	const roll = rollOf(card);
	if (roll) {
		lines.push(`${faceRange(roll.hitsOn, roll.sides)}: ${describeEffectList(roll.success)}`);
		if (roll.failure) lines.push(`${faceRange(1, roll.hitsOn - 1)}: ${describeEffectList(roll.failure)}`);
	}
	if (card.combo) {
		const parts: string[] = [];
		const { conditions = [], effect } = card.combo;
		if (conditions.length > 0) parts.push(`Requires: ${conditions.map(describeCondition).join(', ')}`);
		parts.push(`Combo: ${describeEffectList([effect])}`);
		lines.push(parts.join(' · '));
	}
	return lines;
}

/** The die badge for a Roll. */
export function dieBadge(roll: RollEffect): DieBadge {
	return { sides: roll.sides, hitsOn: roll.hitsOn, odds: Math.round(hitChance(roll.sides, roll.hitsOn) * 100), glyph: dieGlyph(roll.sides) };
}

/** d4 triangle, d6 square, d8 diamond, larger dice hexagonal. */
export function dieGlyph(sides: number): DieGlyph {
	if (sides === 4) return 'triangle';
	if (sides === 6) return 'square';
	if (sides === 8) return 'diamond';
	return 'hexagon';
}

/** A Chance card's badge; null for any other card, or none. */
function badgeOf(card: CardDefinition | null): DieBadge | null {
	const roll = rollOf(card);
	return roll ? dieBadge(roll) : null;
}

/** Die faces `low` to `high` inclusive, as "4–6", or just "6" for one face. */
function faceRange(low: number, high: number): string {
	return low === high ? `${low}` : `${low}–${high}`;
}

/** An effect list in sentence case: "Lose 2 HP, draw 3". */
function describeEffectList(effects: readonly Effect[]): string {
	return sentenceCase(effects.map(describeEffect).join(', '));
}

function describeCondition(condition: StagingCondition): string {
	switch (condition.type) {
		case 'selfHpBelow': return `below ${Math.round(condition.threshold * 100)}% HP`;
		case 'didNotDefendLastTurn': return 'did not defend last turn';
	}
}

/** One effect, in lower case. */
function describeEffect(effect: Effect): string {
	switch (effect.kind) {
		case 'damage': return `deal ${effect.amount}`;
		case 'defend': return `block ${effect.amount}`;
		case 'heal': return `heal ${effect.amount}`;
		case 'draw': return `draw ${effect.amount}`;
		case 'poison': return `poison ${effect.amount}`;
		case 'strength': return `strength ${effect.amount}`;
		case 'frail': return `frail ${effect.amount}`;
		case 'disarm': return `disarm ${effect.duration} ${effect.duration === 1 ? 'turn' : 'turns'}`;
		case 'taunt': return `taunt ${effect.duration} ${effect.duration === 1 ? 'turn' : 'turns'}`;
		case 'tauntAll': return `taunt all ${effect.duration} ${effect.duration === 1 ? 'turn' : 'turns'}`;
		case 'vulnerable': return `${vulnerableName(effect.tag)} ${effect.amount} for ${plural(effect.duration, 'turn')}`;
		case 'shieldTeam': return `shield team ${effect.amount}`;
		case 'defendOther': return `block an ally ${effect.amount}`;
		case 'damageAll': return `deal ${effect.amount} to all enemies`;
		case 'loseHp': return `lose ${effect.amount} HP`;
		// Never reached from a card's action list, which reads its Roll by face range.
		case 'roll': return `roll d${effect.sides}, ${effect.hitsOn}+`;
	}
}

/**
 * A card's full rules text for its hover tooltip, one section per line, each
 * only when the card has it: its action row with each effect as a sentence
 * worded for the target the rules resolve it against (a Roll in place, by
 * face range), its combo version, whether it exhausts, then a glossary line
 * for each status it uses.
 */
export function describeCardDetails(card: CardDefinition): string {
	const sections: string[] = [];
	sections.push(`Action (${card.actionCost} energy): ${card.action.map(effectSentence).join(' ')}`);
	if (card.combo) sections.push(`Combo (stage for ${card.actionCost} energy): ${describeComboDetails(card.combo)}`);
	if (card.exhaust) sections.push('Exhaust — removed for the rest of the battle once played.');
	sections.push(...statusesOf(card).map(status => STATUS_GLOSSARY[status]));
	return sections.join('\n');
}

type StatusKind = Extract<Effect, { kind: 'poison' | 'strength' | 'frail' | 'disarm' | 'taunt' | 'vulnerable' }>['kind'];

/** What each status does, as the rules' status behaviours and play gate apply it. */
const STATUS_GLOSSARY: Readonly<Record<StatusKind, string>> = {
	poison: 'Poison: at the start of each of its turns, a poisoned combatant loses HP equal to its poison, ignoring block.',
	strength: 'Strength: a combatant with strength deals that much extra damage with each hit from a melee card.',
	frail: 'Frail: a frail combatant gains that much less block from each block effect, and gives an ally that much less; team shields are unaffected.',
	disarm: 'Disarm: a disarmed combatant can\'t play cards that deal damage, on either row, until it wears off at the end of its own turns.',
	taunt: 'Taunt: a taunted combatant\'s enemy-aimed effects must target whoever taunted it, and it can\'t play cards that damage all enemies, until it wears off at the end of its own turns. It ends early if the taunter dies.',
	vulnerable: 'Vulnerable: a vulnerable combatant takes extra damage from hits by cards with that tag, more for each stack, until it wears off at the end of its own turns. Vulnerable to all damage applies to every hit.'
};

/** Each status a card's effects apply, anywhere on the card, once, in the order it first appears. */
function statusesOf(card: CardDefinition): StatusKind[] {
	const statuses = allEffects(card).map(effect => (effect.kind === 'tauntAll' ? 'taunt' : effect.kind)).filter((kind): kind is StatusKind => kind in STATUS_GLOSSARY);
	return [...new Set(statuses)];
}

/**
 * A combo version in full. Expiry follows the rules' slot expiry: a slot staged
 * with `expiresAfterTurn` E survives through E more rounds and expires as the
 * last of them ends, then plays the card's action at the staged target.
 */
function describeComboDetails(combo: NonNullable<CardDefinition['combo']>): string {
	const { key, conditions = [], effect, expiresAfterTurn } = combo;
	const sentences = ['Stage it instead of playing it.'];
	if (conditions.length > 0) sentences.push(`Requires: ${conditions.map(describeCondition).join(', ')}.`);
	sentences.push(`If it pairs with another ${key} card, an ally's or your own staged earlier this turn: ${effectPhrase(effect)}.`);
	const roundEnd = expiresAfterTurn === 0 ? 'this round' : expiresAfterTurn === 1 ? 'next round' : `the round ${expiresAfterTurn} rounds from now`;
	sentences.push(`If it expires unpaired at the end of ${roundEnd}, it plays its action.`);
	return sentences.join(' ');
}

/** One effect as a sentence: its phrase, sentence-cased, with a full stop. */
function effectSentence(effect: Effect): string {
	return `${sentenceCase(effectPhrase(effect))}.`;
}

function sentenceCase(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "1 card", "2 cards". */
function plural(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** One effect in full, in lower case, worded for where it lands (see `applyEffect` in the rules). */
function effectPhrase(effect: Effect): string {
	switch (effect.kind) {
		case 'damage': return `deal ${effect.amount} damage to an enemy`;
		case 'damageAll': return `deal ${effect.amount} damage to all enemies`;
		case 'defend': return `gain ${effect.amount} block`;
		case 'defendOther': return `give an ally ${effect.amount} block`;
		case 'shieldTeam': return `give every ally, you included, ${effect.amount} block`;
		case 'heal': return `heal ${effect.amount} HP`;
		case 'draw': return `draw ${plural(effect.amount, 'card')}`;
		case 'loseHp': return `lose ${effect.amount} HP`;
		case 'poison': return `apply ${effect.amount} poison to an enemy for ${plural(effect.duration, 'turn')}`;
		case 'strength': return `gain ${effect.amount} strength for ${plural(effect.duration, 'turn')}`;
		case 'frail': return `gain ${effect.amount} frail for ${plural(effect.duration, 'turn')}`;
		case 'disarm': return `disarm an enemy for ${plural(effect.duration, 'turn')}`;
		case 'taunt': return `taunt an enemy for ${plural(effect.duration, 'turn')}`;
		case 'tauntAll': return `taunt all enemies for ${plural(effect.duration, 'turn')}`;
		case 'vulnerable': return `make the target vulnerable to ${tagLabel(effect.tag)} (${effect.amount}) for ${plural(effect.duration, 'turn')}`;
		case 'roll': {
			const success = `on ${faceRange(effect.hitsOn, effect.sides)}, ${phraseList(effect.success)}`;
			const failure = effect.failure?.length ? `; on ${faceRange(1, effect.hitsOn - 1)}, ${phraseList(effect.failure)}` : '';
			return `roll a d${effect.sides} (${dieBadge(effect).odds}%): ${success}${failure}`;
		}
	}
}

/** A Roll branch's effects as one clause: "deal 12 damage to an enemy, gain 2 block and draw 1 card". */
function phraseList(effects: readonly Effect[]): string {
	const phrases = effects.map(effectPhrase);
	return phrases.length <= 1 ? phrases.join('') : `${phrases.slice(0, -1).join(', ')} and ${phrases.at(-1)}`;
}

/** Points at a hand card by index, or at none; selection is left as is. */
export function setHoveredCard(state: HandInteraction, cardIndex: number | null): HandInteraction {
	return { ...state, hoveredIndex: cardIndex };
}

/** Selects a hand card by index, or none; hover is left as is. */
export function setSelectedCard(state: HandInteraction, cardIndex: number | null): HandInteraction {
	return { ...state, selectedIndex: cardIndex };
}

/**
 * Targeting mode: idle, or waiting for the player to pick one of a selected
 * card row's valid targets (combatant indices, as `CombatantPanel.index`).
 */
export type TargetingState =
	| { isTargeting: false }
	| { isTargeting: true; cardIndex: number; row: CardRow; validTargets: readonly number[] };

export const NOT_TARGETING: TargetingState = Object.freeze({ isTargeting: false });

/** A targeting transition's next state, plus the intent it submits, if any. */
export interface TargetingTransition {
	state: TargetingState;
	intent: PlayCardIntent | null;
}

/**
 * Selects a hand card row to play. More than one valid target enters
 * targeting mode; otherwise the play submits directly, against the only
 * target when there is one.
 */
export function selectCardToPlay(validActions: readonly ValidAction[], cardIndex: number, row: CardRow): TargetingTransition {
	const targets = validActions.find(a => a.cardIndex === cardIndex)?.targetIndices[row] ?? [];
	if (targets.length > 1) return { state: { isTargeting: true, cardIndex, row, validTargets: targets }, intent: null };
	const target = targets[0];
	return {
		state: NOT_TARGETING,
		intent: target === undefined ? { kind: 'PLAY_CARD', cardIndex, row } : { kind: 'PLAY_CARD', cardIndex, row, targetIndex: target }
	};
}

/**
 * Picks a combatant while targeting: a valid target submits the pending play
 * and leaves targeting; any other index cancels without submitting.
 */
export function chooseTarget(state: TargetingState, targetIndex: number): TargetingTransition {
	if (!state.isTargeting || !state.validTargets.includes(targetIndex)) return { state: NOT_TARGETING, intent: null };
	return { state: NOT_TARGETING, intent: { kind: 'PLAY_CARD', cardIndex: state.cardIndex, row: state.row, targetIndex } };
}

/**
 * Whether a hand card can be picked up and dragged: exactly when its action
 * row is playable, since a drop only ever plays the action row.
 */
export function isDragEligible(card: HandCardState): boolean {
	return card.rows.action.playable;
}

/**
 * Starting a drag on any hand card cancels click-then-click targeting without
 * submitting, the same as clicking elsewhere.
 */
export function startCardDrag(): TargetingTransition {
	return { state: NOT_TARGETING, intent: null };
}

/** Where a dragged hand card is dropped: a combatant panel, or the combo strip. */
export type DropTarget =
	| { kind: 'panel'; combatantIndex: number }
	| { kind: 'combo-strip' };

/**
 * Where a dragged hand card can be dropped to play, in order: the panels of
 * its valid targets when its action row plays — or the seat's own panel when
 * that row has no targets — then the combo strip when its stage row plays.
 */
export function validDropTargets(validActions: readonly ValidAction[], cardIndex: number, seat: number): DropTarget[] {
	const action = validActions.find(a => a.cardIndex === cardIndex);
	return action ? dropTargetsOf(action, seat) : [];
}

function dropTargetsOf(action: ValidAction, seat: number): DropTarget[] {
	const targets: DropTarget[] = [];
	if (action.availableRows.includes('action')) {
		const panels = action.targetIndices.action.length === 0 ? [seat] : action.targetIndices.action;
		for (const combatantIndex of panels) targets.push({ kind: 'panel', combatantIndex });
	}
	if (action.availableRows.includes('stage')) targets.push({ kind: 'combo-strip' });
	return targets;
}

/**
 * The play a dragged hand card's drop submits, or null for an invalid drop
 * (`target` null is anywhere without a destination). Valid drops are
 * `validDropTargets`; the drop location decides the row and target: the
 * combo strip stages the stage row, a target panel plays the action row
 * against it, and the own panel plays an untargeted action row.
 */
export function resolveCardDrop(validActions: readonly ValidAction[], cardIndex: number, target: DropTarget | null, seat: number): PlayCardIntent | null {
	const action = validActions.find(a => a.cardIndex === cardIndex);
	if (!action || target === null || !dropTargetsOf(action, seat).some(valid => sameDropTarget(valid, target))) return null;
	if (target.kind === 'combo-strip') return { kind: 'PLAY_CARD', cardIndex, row: 'stage' };
	return action.targetIndices.action.length === 0 ? { kind: 'PLAY_CARD', cardIndex, row: 'action' } : { kind: 'PLAY_CARD', cardIndex, row: 'action', targetIndex: target.combatantIndex };
}

/** Whether two drop targets (or none) are the same place. */
export function sameDropTarget(a: DropTarget | null, b: DropTarget | null): boolean {
	if (a === null || b === null) return a === b;
	if (a.kind === 'panel') return b.kind === 'panel' && a.combatantIndex === b.combatantIndex;
	return a.kind === b.kind;
}

/**
 * Which target the aim line points at: the hovered target when it is one of
 * `validTargets`, else the first valid target, or none when there are none
 * (as when neither targeting nor dragging).
 */
export function snapAimTarget(validTargets: readonly DropTarget[], hovered: DropTarget | null): DropTarget | null {
	return validTargets.find(valid => sameDropTarget(valid, hovered)) ?? validTargets[0] ?? null;
}

/**
 * Folds one played event into the last-played-card history: a `CardPlayed`
 * overwrites that combatant's entry; any other event returns `state` as is.
 */
export function recordLastPlayedCard(state: LastPlayedCards, played: PlayedEvent): LastPlayedCards {
	const event = played.event as { type?: unknown; combatantIndex?: unknown; cardId?: unknown } | null;
	if (!event || typeof event !== 'object' || event.type !== 'CardPlayed') return state;
	if (typeof event.combatantIndex !== 'number' || typeof event.cardId !== 'string') return state;
	return { ...state, [event.combatantIndex]: event.cardId };
}

/**
 * Folds one played event into the roll history: a `DieRolled` records the
 * roll against its combatant, and a `CardPlayed` clears that combatant's roll;
 * any other event, or a `CardPlayed` by a combatant with no roll, returns
 * `state` as is.
 */
export function recordLastRoll(state: LastRolls, played: PlayedEvent): LastRolls {
	const event = played.event as { type?: unknown; combatantIndex?: unknown; sides?: unknown; hitsOn?: unknown; value?: unknown; success?: unknown } | null;
	if (!event || typeof event !== 'object' || typeof event.combatantIndex !== 'number') return state;
	const { combatantIndex } = event;
	if (event.type === 'CardPlayed') {
		if (!(combatantIndex in state)) return state;
		const next: Record<number, DieRoll> = { ...state };
		delete next[combatantIndex];
		return next;
	}
	if (event.type !== 'DieRolled') return state;
	const { sides, hitsOn, value, success } = event;
	if (typeof sides !== 'number' || typeof hitsOn !== 'number' || typeof value !== 'number' || typeof success !== 'boolean') return state;
	return { ...state, [combatantIndex]: { sides, hitsOn, value, success } };
}

/**
 * Folds one played event into the drawn combatant panels, so a hit moves its
 * target's panel as it lands rather than at the next commit: a `DamageDealt`
 * lowers the panel at `targetIndex` — `hp` by `amount` (the HP lost) and
 * `block` by `blocked` (the block consumed), each clamped at 0. Any other
 * event, or a target with no panel, returns `panels` as is.
 */
export function applyPlayedEventToPanels(panels: CombatantPanel[], played: PlayedEvent): CombatantPanel[] {
	const event = played.event as { type?: unknown; targetIndex?: unknown; amount?: unknown; blocked?: unknown } | null;
	if (!event || typeof event !== 'object' || event.type !== 'DamageDealt' || typeof event.targetIndex !== 'number') return panels;
	const { targetIndex } = event;
	if (!panels.some(panel => panel.index === targetIndex)) return panels;
	const amount = typeof event.amount === 'number' ? event.amount : 0;
	const blocked = typeof event.blocked === 'number' ? event.blocked : 0;
	return panels.map(panel => panel.index === targetIndex
		? { ...panel, hp: Math.max(0, panel.hp - amount), block: Math.max(0, panel.block - blocked) }
		: panel);
}

/**
 * The center play area: one persistent slot per combatant index, dead or
 * alive, showing its last played card from `lastPlayedCards` and its roll
 * since, from `lastRolls`.
 */
export function computeCenterPlaySlots(view: BattleView, lastPlayedCards: LastPlayedCards, cards: ReadonlyMap<string, CardDefinition>, lastRolls: LastRolls): CenterPlaySlot[] {
	return view.combatants.map((combatant, combatantIndex) => {
		const cardId = lastPlayedCards[combatantIndex];
		if (cardId === undefined) return { kind: 'empty', combatantIndex, combatantName: combatant.name };
		const card = cards.get(cardId) ?? null;
		const roll = lastRolls[combatantIndex];
		return {
			kind: 'played', combatantIndex, combatantName: combatant.name, cardId, card, cardName: card?.name ?? cardId,
			summary: card ? describeEffects(card) : '',
			details: card ? describeCardDetails(card) : '',
			badge: badgeOf(card),
			roll: roll ? resultDie(roll) : null
		};
	});
}

function resultDie(roll: DieRoll): ResultDie {
	return { ...roll, glyph: dieGlyph(roll.sides), caption: `${roll.hitsOn}+ ${roll.success ? 'hit' : 'miss'}` };
}

/** The combatant panel a visual effect lands on. */
export interface EffectTarget {
	/** Seat index, as `CombatantPanel.index`. */
	index: number;
	region: PanelRegion;
}

/**
 * One visual effect a played event asks the renderer for, as plain data: an
 * event log entry, or a float over a combatant panel ('damage' for dealt
 * damage, 'effect' for any other amount). Emission only; how a request
 * animates is the renderer's concern.
 */
export type VisualEffectRequest =
	| { kind: 'log'; text: string }
	| { kind: 'float'; tone: 'damage' | 'effect'; text: string; target: EffectTarget };

/** A float request: text over one combatant panel. */
export type FloatEffect = Extract<VisualEffectRequest, { kind: 'float' }>;

/**
 * The visual effects one played event triggers, in order: always its log
 * entry, then a float when the event carries an amount and its target — by
 * `targetIndex`, else by `targetId` — has a panel. Damage floats `-amount`,
 * the HP lost (the rules already net it of block), or 'blocked' when block
 * absorbed the whole hit; any other amount floats `+amount`. HP loss floats
 * like damage, on its own player's panel. `names` are the combatant names by
 * seat index, for log lines that name who acted. A trait acting floats over
 * its owner: 'immune' for a negated hit, '+N block' for opening block.
 */
export function computeVisualEffects(played: PlayedEvent, panels: readonly CombatantPanel[], names: readonly string[] = []): VisualEffectRequest[] {
	const effects: VisualEffectRequest[] = [{ kind: 'log', text: `#${played.batchIndex}.${played.index} ${describeEvent(played.event, names)}` }];
	const event = played.event as { type?: string; targetIndex?: number; combatantIndex?: number; kind?: string; amount?: number; blocked?: number; targetId?: string } | null;
	if (!event || typeof event !== 'object' || typeof event.amount !== 'number') return effects;
	const panel = typeof event.targetIndex === 'number'
		? panels.find(p => p.index === event.targetIndex)
		: typeof event.targetId === 'string' ? panels.find(p => p.id === event.targetId)
			: event.type === 'TraitTriggered' ? panels.find(p => p.index === event.combatantIndex) : undefined;
	if (!panel) return effects;
	const target: EffectTarget = { index: panel.index, region: panel.region };
	if (event.type === 'TraitTriggered') {
		effects.push({ kind: 'float', tone: 'effect', text: event.kind === 'firstDamageImmunity' ? 'immune' : `+${event.amount} block`, target });
	} else if (event.type === 'DamageDealt') {
		if (event.amount > 0) effects.push({ kind: 'float', tone: 'damage', text: `-${event.amount}`, target });
		else if (typeof event.blocked === 'number' && event.blocked > 0) effects.push({ kind: 'float', tone: 'damage', text: 'blocked', target });
	} else {
		effects.push({ kind: 'float', tone: 'effect', text: `+${event.amount}`, target });
	}
	return effects;
}

/** One log line for a played event; `names` are the combatant names by seat index. */
function describeEvent(event: unknown, names: readonly string[]): string {
	const e = event as { type?: string; amount?: number; cardIds?: unknown; cause?: unknown; targetIndex?: unknown; combatantIndex?: unknown; turnNumber?: unknown; order?: unknown } | null;
	if (!e || typeof e !== 'object') return String(event);
	const nameOf = (index: number): string => names[index] ?? `Combatant ${index}`;
	if (e.type === 'HandDiscarded' && Array.isArray(e.cardIds)) return `HandDiscarded (${e.cardIds.length})`;
	if (e.type === 'DamageDealt' && e.cause === 'hpLoss' && typeof e.targetIndex === 'number' && typeof e.amount === 'number') {
		return `${nameOf(e.targetIndex)} loses ${e.amount} HP`;
	}
	if (e.type === 'InitiativeRolled' && typeof e.turnNumber === 'number' && Array.isArray(e.order)) {
		const order = e.order as InitiativeEntry[];
		return `Round ${e.turnNumber} — ${order.map(entry => `${nameOf(entry.combatantIndex)} ${entry.total}`).join(', ')}`;
	}
	if (e.type === 'TraitTriggered' && typeof e.combatantIndex === 'number' && typeof e.amount === 'number') {
		const { kind } = e as { kind?: unknown };
		return kind === 'firstDamageImmunity'
			? `${nameOf(e.combatantIndex)} ignores ${e.amount} damage (trait)`
			: `${nameOf(e.combatantIndex)} starts with ${e.amount} block (trait)`;
	}
	if (e.type === 'DieRolled' && typeof e.combatantIndex === 'number') {
		const roll = e as unknown as DieRoll;
		return `${nameOf(e.combatantIndex)}: d${roll.sides} → ${roll.value} (${roll.hitsOn}+) ${roll.success ? 'HIT' : 'MISS'}`;
	}
	return typeof e.amount === 'number' ? `${e.type} (${e.amount})` : String(e.type ?? event);
}
