/**
 * Battle screen presentation (ticket 06). The full-window canvas surface is
 * composed from server-provided authoritative views only: a turn header,
 * enemy and ally panels, the synergy strip, the hand, and an end-turn
 * control. Card art keeps the existing card-view/art-serving seam with its
 * defined fallback behavior; effect summaries and expiry turns are read from
 * the shared canonical content catalog for rendering only.
 *
 * Presentation only: no rules resolver, no session, no battle simulation.
 * Every player intent leaves through one injected callback, and the document
 * is injected so component tests run headless under node:test with jsdom.
 * Input is ignored while the event-batch animator holds the presentation
 * lock; event playback drives the event log and floating damage numbers.
 */
import type { BattleView } from '../session/battle-session.js';
import type { CardDefinition, CardRow, Intent, ValidAction } from '../rules/types.js';
import type { PlayedEvent } from './event-batch-animator.js';
import { createHandElement, type CardElementOptions } from './card-view.js';
import { chooseTarget, computeBattleViewModel, computeHandCards, computeTurnState, NO_HAND_INTERACTION, NO_LAST_PLAYED_CARDS, NOT_TARGETING, recordLastPlayedCard, selectCardToPlay, setHoveredCard, setSelectedCard, type BattleViewModel, type CombatantPanel, type HandCardState, type HandInteraction, type HandRowState, type PanelRegionKind, type SynergySlotState, type TargetingState, type TargetingTransition, type TurnState } from './battle-view-model.js';

export interface BattleScreenOptions {
	doc: Document;
	/** Shared canonical content, used for card names, costs, and summaries. */
	cards: ReadonlyMap<string, CardDefinition>;
	/** The single exit for player intents; ignored while animation-locked. */
	onIntent: (intent: Intent) => void;
}

export interface BattleScreen {
	/** The screen's top-level element; the host appends it to the page. */
	root: HTMLElement;
	/** Commits one authoritative update after the animator finished its batch. */
	commit(view: BattleView, validActions: readonly ValidAction[], turnMsRemaining: number | null, seat: number): void;
	/** Renders one playing event: log line plus floating damage/effect numbers. */
	showEvent(played: PlayedEvent): void;
	/** Ticks the header's remaining turn time between commits (presentation only). */
	updateTurnTime(msRemaining: number | null): void;
	/** Toggles the animation lock; locked means every input is ignored. */
	setLocked(locked: boolean): void;
	isTargeting(): boolean;
	/** Leaves targeting mode without submitting anything. */
	cancelTargeting(): void;
}

export function createBattleScreen(options: BattleScreenOptions): BattleScreen {
	const { doc, cards, onIntent } = options;

	const root = doc.createElement('div');
	root.id = 'battle-screen';

	// --- static structure ---

	const header = doc.createElement('header');
	header.dataset.role = 'turn-header';
	root.append(header);

	const enemyRegion = doc.createElement('section');
	enemyRegion.id = 'enemy-panels';
	const synergyStrip = doc.createElement('section');
	synergyStrip.id = 'synergy-strip';
	synergyStrip.dataset.role = 'synergy-strip';
	const allyRegion = doc.createElement('section');
	allyRegion.id = 'ally-panels';
	root.append(enemyRegion, synergyStrip, allyRegion);

	const handRegion = doc.createElement('section');
	handRegion.id = 'hand-panel';
	const endTurn = doc.createElement('button');
	endTurn.type = 'button';
	endTurn.dataset.role = 'end-turn';
	endTurn.textContent = 'End Turn';
	endTurn.disabled = true;
	root.append(handRegion, endTurn);

	const eventLog = doc.createElement('ol');
	eventLog.id = 'event-log';
	eventLog.dataset.role = 'event-log';
	root.append(eventLog);

	// --- mutable screen state ---

	let locked = false;
	let seat = 0;
	let targeting: TargetingState = NOT_TARGETING;
	let lastPlayedCards = NO_LAST_PLAYED_CARDS;
	let handInteraction: HandInteraction = NO_HAND_INTERACTION;

	/** Every interactive control, disabled while locked, targeting, or not actionable. */
	function refreshInputEnabled(): void {
		const blocked = locked || targeting.isTargeting;
		endTurn.disabled = blocked || !current?.model.turn.canEndTurn;
		for (const button of Array.from(root.querySelectorAll('button[data-role="play"]'))) {
			(button as HTMLButtonElement).disabled = blocked || !handRow(Number((button.closest('[data-card-index]') as HTMLElement).dataset.cardIndex), (button as HTMLElement).dataset.row as CardRow)?.playable;
		}
	}

	let current: {
		view: BattleView;
		validActions: readonly ValidAction[];
		model: BattleViewModel;
	} | null = null;

	function handRow(cardIndex: number, row: CardRow): HandRowState | undefined {
		return current?.model.hand[cardIndex]?.rows[row];
	}

	/** Applies a hover/selection transition and re-derives the hand's flags. */
	function updateHandInteraction(next: HandInteraction): void {
		handInteraction = next;
		if (!current) return;
		current.model.hand = computeHandCards({ view: current.view, seat, validActions: current.validActions, cards, interaction: handInteraction });
	}

	// --- commit (authoritative view projection) ---

	function commit(view: BattleView, validActions: readonly ValidAction[], turnMsRemaining: number | null, seatIndex: number): void {
		seat = seatIndex;
		// A new hand invalidates hover and selection indices.
		handInteraction = NO_HAND_INTERACTION;
		const model = computeBattleViewModel({ view, turnMsRemaining, seat, lastPlayedCards, cards, validActions, handInteraction });
		current = { view, validActions, model };
		targeting = NOT_TARGETING;
		renderTargetingHint();

		renderHeader(model.turn);
		renderSynergyStrip(model.synergySlots);
		renderPanels(model.panels);
		renderHand(model.hand);
		renderTurnEndState(view);
		refreshInputEnabled();
	}

	function renderHeader(turn: TurnState): void {
		header.textContent = turn.headerText;
	}

	/** Battle-over projection: when the battle ended, only the outcome shows. */
	function renderTurnEndState(view: BattleView): void {
		const existing = root.querySelector('[data-role="battle-over"]');
		if (view.winnerTeam === null) {
			existing?.remove();
			return;
		}
		if (existing) return;
		const note = doc.createElement('p');
		note.dataset.role = 'battle-over';
		note.textContent = view.winnerTeam === -1 ? 'Battle over — mutual defeat' : `Battle over — team ${view.winnerTeam} wins`;
		root.append(note);
	}

	// --- panels and synergy strip ---

	function panelFor(combatant: CombatantPanel): HTMLElement {
		const panel = doc.createElement('article');
		panel.dataset.combatantId = combatant.id;
		panel.dataset.combatantIndex = String(combatant.index);
		panel.dataset.own = String(combatant.isOwn);
		panel.className = combatant.isOwn ? 'combatant own' : 'combatant';

		const name = doc.createElement('h3');
		name.textContent = `${combatant.name}${combatant.isOwn ? ' (you)' : ''}`;
		const stats = doc.createElement('p');
		stats.textContent = `HP ${combatant.hp}/${combatant.maxHp}`
			+ ` · block ${combatant.block} · energy ${combatant.energy}/${combatant.maxEnergy}`
			+ ` · deck ${combatant.deckCount} · discard ${combatant.discardCount}`;
		const statuses = combatant.statuses.map(status => `${status.name} ${status.amount}`).join(', ');
		const statusLine = doc.createElement('p');
		statusLine.dataset.role = 'statuses';
		statusLine.textContent = statuses === '' ? '' : `status: ${statuses}`;
		panel.append(name, stats, statusLine);
		return panel;
	}

	function renderPanels(panels: CombatantPanel[]): void {
		const regions: Record<PanelRegionKind, HTMLElement> = { 'enemy-row': enemyRegion, 'own-cluster': allyRegion };
		enemyRegion.replaceChildren();
		allyRegion.replaceChildren();
		for (const panel of panels) regions[panel.region.kind].append(panelFor(panel));
	}

	function renderSynergyStrip(slots: SynergySlotState[]): void {
		synergyStrip.replaceChildren();
		for (const slot of slots) {
			const slotEl = doc.createElement('div');
			slotEl.dataset.role = 'synergy-slot';
			if (slot.kind === 'empty') {
				slotEl.dataset.empty = 'true';
				slotEl.textContent = '—';
			} else {
				slotEl.dataset.colour = slot.colour;
				slotEl.textContent = `${slot.ownerName}: ${slot.cardName} (${slot.colour}, expires turn ${slot.expiryTurn})`;
			}
			synergyStrip.append(slotEl);
		}
	}

	// --- hand ---

	function renderHand(handCards: HandCardState[]): void {
		const cardOptions: CardElementOptions[] = handCards.map(handCard => ({
			card: { id: handCard.cardId, name: handCard.name },
			art: handCard.card ?? undefined
		}));
		const hand = createHandElement(doc, cardOptions);

		for (const handCard of handCards) {
			const { cardIndex } = handCard;
			const item = hand.children[cardIndex] as HTMLElement;
			item.dataset.cardIndex = String(cardIndex);
			item.addEventListener('pointerenter', () => updateHandInteraction(setHoveredCard(handInteraction, cardIndex)));
			item.addEventListener('pointerleave', () => {
				if (handInteraction.hoveredIndex === cardIndex) updateHandInteraction(setHoveredCard(handInteraction, null));
			});
			const row = doc.createElement('div');
			row.className = 'card-row';
			row.append(
				rowButton(handCard, 'action'),
				rowButton(handCard, 'synergy')
			);
			const summary = doc.createElement('p');
			summary.className = 'card-summary';
			summary.textContent = handCard.summary;
			item.append(summary, row);
		}
		handRegion.replaceChildren(hand);
	}

	function rowButton(handCard: HandCardState, row: CardRow): HTMLButtonElement {
		const state = handCard.rows[row];
		const button = doc.createElement('button');
		button.type = 'button';
		button.dataset.role = 'play';
		button.dataset.row = row;
		button.textContent = row === 'action' ? `Play action (${state.cost ?? '?'})` : `Stage synergy (${state.cost ?? '?'})`;
		button.disabled = true;
		if (state.disabledReason !== null) button.dataset.reason = state.disabledReason;
		button.addEventListener('click', () => selectCard(handCard.cardIndex, row));
		return button;
	}

	// --- targeting and intent submission ---

	function selectCard(cardIndex: number, row: CardRow): void {
		if (locked || !handRow(cardIndex, row)?.playable || !current) return;
		applyTargeting(selectCardToPlay(current.validActions, cardIndex, row));
	}

	/**
	 * Adopts a targeting transition: the selected hand card follows the pending
	 * play and the hint follows targeting. A resulting intent is submitted with
	 * the controls left as they are until the next commit; otherwise the
	 * controls follow targeting.
	 */
	function applyTargeting({ state, intent }: TargetingTransition): void {
		targeting = state;
		updateHandInteraction(setSelectedCard(handInteraction, state.isTargeting ? state.cardIndex : null));
		renderTargetingHint();
		if (intent) submit(intent);
		else refreshInputEnabled();
	}

	function renderTargetingHint(): void {
		const existing = root.querySelector('[data-role="targeting-hint"]');
		if (!targeting.isTargeting) {
			existing?.remove();
			return;
		}
		if (existing) return;
		const hint = doc.createElement('p');
		hint.dataset.role = 'targeting-hint';
		hint.textContent = 'Choose a target (tap elsewhere to cancel)';
		root.append(hint);
	}

	function cancelTargeting(): void {
		if (targeting.isTargeting) applyTargeting({ state: NOT_TARGETING, intent: null });
	}

	function submit(intent: Intent): void {
		if (locked) return;
		onIntent(intent);
	}

	// --- event feedback ---

	function showEvent(played: PlayedEvent): void {
		lastPlayedCards = recordLastPlayedCard(lastPlayedCards, played);
		const item = doc.createElement('li');
		item.textContent = `#${played.batchIndex}.${played.index} ${describeEvent(played.event)}`;
		eventLog.append(item);
		while (eventLog.children.length > 50) eventLog.firstChild?.remove();

		const event = played.event as { type?: string; targetIndex?: number; amount?: number; blocked?: number; targetId?: string } | null;
		if (!event || typeof event !== 'object' || typeof event.amount !== 'number') return;
		const index = typeof event.targetIndex === 'number' ? event.targetIndex : undefined;
		const byId = index === undefined && typeof event.targetId === 'string'
			? Array.from(root.querySelectorAll('[data-combatant-id]')).find(el => (el as HTMLElement).dataset.combatantId === event.targetId)
			: undefined;
		const panel = index !== undefined ? root.querySelector(`[data-combatant-index="${index}"]`) : byId;
		if (!panel) return;
		const float = doc.createElement('span');
		float.dataset.role = 'float';
		if (event.type === 'DamageDealt') {
			const blocked = typeof event.blocked === 'number' ? event.blocked : 0;
			const unblocked = Math.max(0, event.amount - blocked);
			float.textContent = unblocked > 0 ? `-${unblocked}` : 'blocked';
		} else {
			float.textContent = `+${event.amount}`;
		}
		float.className = `float ${event.type === 'DamageDealt' ? 'damage' : 'effect'}`;
		panel.append(float);
	}

	function describeEvent(event: unknown): string {
		const e = event as { type?: string; amount?: number } | null;
		if (!e || typeof e !== 'object') return String(event);
		return typeof e.amount === 'number' ? `${e.type} (${e.amount})` : String(e.type ?? event);
	}

	function updateTurnTime(msRemaining: number | null): void {
		if (!current) return;
		current.model.turn = computeTurnState(current.view, seat, msRemaining);
		renderHeader(current.model.turn);
	}

	// --- locking and wiring ---

	function setLocked(next: boolean): void {
		locked = next;
		if (locked) cancelTargeting();
		refreshInputEnabled();
		handRegion.classList.toggle('input-locked', locked);
	}

	// While targeting, tapping a combatant panel chooses it (a non-target
	// cancels) and tapping anywhere else but the hand cancels; the play
	// controls must not immediately undo targeting.
	root.addEventListener('click', event => {
		if (!targeting.isTargeting) return;
		const target = event.target as Element | null;
		if (target?.closest('#hand-panel')) return;
		const panel = target?.closest<HTMLElement>('[data-combatant-index]');
		applyTargeting(panel ? chooseTarget(targeting, Number(panel.dataset.combatantIndex)) : { state: NOT_TARGETING, intent: null });
	});

	endTurn.addEventListener('click', () => submit({ kind: 'END_TURN' }));

	return { root, commit, showEvent, updateTurnTime, setLocked, isTargeting: () => targeting.isTargeting, cancelTargeting };
}
