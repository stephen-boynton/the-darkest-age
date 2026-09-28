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
import type { CardDefinition, CardRow, Effect, Intent, RejectReason, StagingCondition, ValidAction } from '../rules/types.js';
import type { PlayedEvent } from './event-batch-animator.js';
import { classImageUrl } from '../content/art.js';
import { classPlaceholder, energyNameOf, type CanonicalClass } from '../content/classes.js';

type PlayCardIntent = Extract<Intent, { kind: 'PLAY_CARD' }>;

export interface TurnState {
	turnNumber: number;
	/** Display name of the active combatant, or 'unknown' when absent. */
	activeName: string;
	/** Whether the active combatant is this seat. */
	isOwnTurn: boolean;
	/** Remaining turn time rounded up to whole seconds; null when untimed. */
	secondsRemaining: number | null;
	/** The turn header line exactly as the screen shows it. */
	headerText: string;
	/** This seat's MAIN-phase turn of a battle that is not over. */
	canEndTurn: boolean;
}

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

/**
 * One combatant's slot in the center play area: empty until that combatant
 * plays a card, then its most recently played card.
 */
export type CenterPlaySlot =
	| { kind: 'empty'; combatantIndex: number; combatantName: string }
	| {
		kind: 'played'; combatantIndex: number; combatantName: string; cardId: string;
		/** The card's catalog definition; null for an unknown card. */
		card: CardDefinition | null;
		/** Display name, or the card id when unknown. */
		cardName: string;
	};

/**
 * One synergy slot as the strip shows it: empty, or the staged card with its
 * owner, colour, and the turn it expires (`stagedTurn + synergy.expiresAfterTurn`).
 */
export type SynergySlotState =
	| { kind: 'empty' }
	| { kind: 'staged'; ownerName: string; cardName: string; colour: string; expiryTurn: number };

/** One hand card row (action or synergy) as its play control shows it. */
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
	/** Short effect summary (`describeEffects`); empty for an unknown card. */
	summary: string;
	rows: Record<CardRow, HandRowState>;
	hovered: boolean;
	selected: boolean;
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
	/** Catalog for synergy and hand card names, costs, and expiry offsets. */
	cards: ReadonlyMap<string, CardDefinition>;
	/** Classes, for each panel's class name, energy name, and image. */
	classes: ReadonlyMap<string, CanonicalClass>;
	/** The server's per-card valid actions for this seat's hand. */
	validActions: readonly ValidAction[];
	/** Tracked via `setHoveredCard` / `setSelectedCard`. */
	handInteraction: HandInteraction;
}

export interface BattleViewModel {
	turn: TurnState;
	/** One panel per living combatant, in seat order. */
	panels: CombatantPanel[];
	/** One entry per `BattleView.synergySlots` slot, in order. */
	synergySlots: SynergySlotState[];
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
		panels: computeCombatantPanels(input.view, input.seat, input.classes),
		synergySlots: computeSynergySlots(input.view, input.cards),
		lastPlayedCards: input.lastPlayedCards,
		centerPlay: computeCenterPlaySlots(input.view, input.lastPlayedCards, input.cards),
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
		headerText: `Turn ${view.turnNumber} — ${activeName}'s turn`
			+ (secondsRemaining !== null ? ` (${secondsRemaining}s left)` : ''),
		canEndTurn: isOwnTurn && view.phase === 'MAIN' && view.winnerTeam === null
	};
}

/**
 * Panel data for every living combatant, split by team: the seat's own team
 * (itself plus any coop ally) goes to the own-status cluster, everyone else to
 * the enemy row. A seat with no combatant has no team, so all are enemies.
 * Each panel resolves its class by the opaque `classId`.
 */
export function computeCombatantPanels(view: BattleView, seat: number, classes: ReadonlyMap<string, CanonicalClass>): CombatantPanel[] {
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
			statuses: Object.entries(combatant.statuses).map(([name, value]) => ({ name, amount: value.amount })),
			deckCount: combatant.deckCount,
			discardCount: combatant.discard.length,
			region: { kind, slot: nextSlot[kind]++ }
		});
	});
	return panels;
}

/**
 * The synergy strip, slot by slot. An unknown owner shows as '?', an unknown
 * card by its id with no expiry offset.
 */
export function computeSynergySlots(view: BattleView, cards: ReadonlyMap<string, CardDefinition>): SynergySlotState[] {
	return view.synergySlots.map(slot => {
		if (!slot) return { kind: 'empty' };
		const card = cards.get(slot.cardId);
		return {
			kind: 'staged',
			ownerName: view.combatants[slot.ownerIndex]?.name ?? '?',
			cardName: card?.name ?? slot.cardId,
			colour: slot.colour,
			expiryTurn: slot.stagedTurn + (card?.synergy?.expiresAfterTurn ?? 0)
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
		return {
			cardIndex,
			cardId,
			card,
			name: card?.name ?? cardId,
			summary: card ? describeEffects(card) : '',
			rows: { action: rowState('action', card?.actionCost), synergy: rowState('synergy', card?.synergyCost) },
			hovered: interaction.hoveredIndex === cardIndex,
			selected: interaction.selectedIndex === cardIndex
		};
	});
}

/**
 * A short human-readable effect summary for one canonical card. A Synergy
 * card reads condition, then fallback, then combo effect.
 */
export function describeEffects(card: CardDefinition): string {
	const parts: string[] = [];
	if (card.action) parts.push(card.action.map(describeEffect).join(', '));
	if (card.synergy) {
		const { conditions = [], fallback = [], effect } = card.synergy;
		if (conditions.length > 0) parts.push(`Requires: ${conditions.map(describeCondition).join(', ')}`);
		if (fallback.length > 0) parts.push(`fallback: ${fallback.map(describeEffect).join(', ')}`);
		parts.push(`synergy: ${describeEffect(effect)}`);
	}
	return parts.join(' · ');
}

function describeCondition(condition: StagingCondition): string {
	switch (condition.type) {
		case 'selfHpBelow': return `below ${Math.round(condition.threshold * 100)}% HP`;
		case 'didNotDefendLastTurn': return 'did not defend last turn';
	}
}

function describeEffect(effect: Effect): string {
	switch (effect.kind) {
		case 'damage': return `deal ${effect.amount}`;
		case 'defend': return `block ${effect.amount}`;
		case 'heal': return `heal ${effect.amount}`;
		case 'draw': return `draw ${effect.amount}`;
		case 'poison': return `poison ${effect.amount}`;
		case 'strength': return `strength ${effect.amount}`;
		case 'frail': return `frail ${effect.amount}`;
		case 'shieldTeam': return `shield team ${effect.amount}`;
		case 'defendOther': return `block an ally ${effect.amount}`;
		case 'damageAll': return `deal ${effect.amount} to all enemies`;
		case 'loseHp': return `Lose ${effect.amount} HP`;
		// Placeholder until the Chance card face (ticket 20) reads the face ranges.
		case 'roll': return `roll d${effect.sides}, ${effect.hitsOn}+`;
	}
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
	const targets = validActions.find(a => a.cardIndex === cardIndex)?.targetIndices ?? [];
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

/** Where a dragged hand card is dropped: a combatant panel, or the synergy strip. */
export type DropTarget =
	| { kind: 'panel'; combatantIndex: number }
	| { kind: 'synergy-strip' };

/**
 * Where a dragged hand card can be dropped to play, in order: the panels of
 * its valid targets when its action row plays — or the seat's own panel when
 * that row has no targets — then the synergy strip when its synergy row plays.
 */
export function validDropTargets(validActions: readonly ValidAction[], cardIndex: number, seat: number): DropTarget[] {
	const action = validActions.find(a => a.cardIndex === cardIndex);
	return action ? dropTargetsOf(action, seat) : [];
}

function dropTargetsOf(action: ValidAction, seat: number): DropTarget[] {
	const targets: DropTarget[] = [];
	if (action.availableRows.includes('action')) {
		const panels = action.targetIndices.length === 0 ? [seat] : action.targetIndices;
		for (const combatantIndex of panels) targets.push({ kind: 'panel', combatantIndex });
	}
	if (action.availableRows.includes('synergy')) targets.push({ kind: 'synergy-strip' });
	return targets;
}

/**
 * The play a dragged hand card's drop submits, or null for an invalid drop
 * (`target` null is anywhere without a destination). Valid drops are
 * `validDropTargets`; the drop location decides the row and target: the
 * synergy strip stages the synergy row, a target panel plays the action row
 * against it, and the own panel plays an untargeted action row.
 */
export function resolveCardDrop(validActions: readonly ValidAction[], cardIndex: number, target: DropTarget | null, seat: number): PlayCardIntent | null {
	const action = validActions.find(a => a.cardIndex === cardIndex);
	if (!action || target === null || !dropTargetsOf(action, seat).some(valid => sameDropTarget(valid, target))) return null;
	if (target.kind === 'synergy-strip') return { kind: 'PLAY_CARD', cardIndex, row: 'synergy' };
	return action.targetIndices.length === 0 ? { kind: 'PLAY_CARD', cardIndex, row: 'action' } : { kind: 'PLAY_CARD', cardIndex, row: 'action', targetIndex: target.combatantIndex };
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
 * alive, showing its last played card from `lastPlayedCards`.
 */
export function computeCenterPlaySlots(view: BattleView, lastPlayedCards: LastPlayedCards, cards: ReadonlyMap<string, CardDefinition>): CenterPlaySlot[] {
	return view.combatants.map((combatant, combatantIndex) => {
		const cardId = lastPlayedCards[combatantIndex];
		if (cardId === undefined) return { kind: 'empty', combatantIndex, combatantName: combatant.name };
		const card = cards.get(cardId) ?? null;
		return { kind: 'played', combatantIndex, combatantName: combatant.name, cardId, card, cardName: card?.name ?? cardId };
	});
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
 * seat index, for log lines that name who acted.
 */
export function computeVisualEffects(played: PlayedEvent, panels: readonly CombatantPanel[], names: readonly string[] = []): VisualEffectRequest[] {
	const effects: VisualEffectRequest[] = [{ kind: 'log', text: `#${played.batchIndex}.${played.index} ${describeEvent(played.event, names)}` }];
	const event = played.event as { type?: string; targetIndex?: number; amount?: number; blocked?: number; targetId?: string } | null;
	if (!event || typeof event !== 'object' || typeof event.amount !== 'number') return effects;
	const panel = typeof event.targetIndex === 'number'
		? panels.find(p => p.index === event.targetIndex)
		: typeof event.targetId === 'string' ? panels.find(p => p.id === event.targetId) : undefined;
	if (!panel) return effects;
	const target: EffectTarget = { index: panel.index, region: panel.region };
	if (event.type === 'DamageDealt') {
		if (event.amount > 0) effects.push({ kind: 'float', tone: 'damage', text: `-${event.amount}`, target });
		else if (typeof event.blocked === 'number' && event.blocked > 0) effects.push({ kind: 'float', tone: 'damage', text: 'blocked', target });
	} else {
		effects.push({ kind: 'float', tone: 'effect', text: `+${event.amount}`, target });
	}
	return effects;
}

/** One log line for a played event; `names` are the combatant names by seat index. */
function describeEvent(event: unknown, names: readonly string[]): string {
	const e = event as { type?: string; amount?: number; cardIds?: unknown; cause?: unknown; targetIndex?: unknown } | null;
	if (!e || typeof e !== 'object') return String(event);
	if (e.type === 'HandDiscarded' && Array.isArray(e.cardIds)) return `HandDiscarded (${e.cardIds.length})`;
	if (e.type === 'DamageDealt' && e.cause === 'hpLoss' && typeof e.targetIndex === 'number' && typeof e.amount === 'number') {
		return `${names[e.targetIndex] ?? `Combatant ${e.targetIndex}`} loses ${e.amount} HP`;
	}
	return typeof e.amount === 'number' ? `${e.type} (${e.amount})` : String(e.type ?? event);
}
