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
import type { BattleView, PublicCombatantView } from '../session/battle-session.js';
import type { CardDefinition, Effect, Intent, ValidAction } from '../rules/types.js';
import type { PlayedEvent } from './event-batch-animator.js';
import { createHandElement, type CardElementOptions } from './card-view.js';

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

/** A short human-readable effect summary for one canonical card. */
export function describeEffects(card: CardDefinition): string {
	const parts: string[] = [];
	if (card.action) parts.push(card.action.map(describeEffect).join(', '));
	if (card.synergy) parts.push(`synergy: ${describeEffect(card.synergy.effect)}`);
	return parts.join(' · ');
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
	}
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
	let targeting: { cardIndex: number; row: 'action' | 'synergy'; targets: number[] } | null = null;

	/** Every interactive control, disabled while locked or not actionable. */
	function refreshInputEnabled(): void {
		endTurn.disabled = locked || !current || current.view.activeIndex !== seat || current.view.phase !== 'MAIN' || current.view.winnerTeam !== null;
		for (const button of Array.from(root.querySelectorAll('button[data-role="play"]'))) {
			(button as HTMLButtonElement).disabled = locked || !isRowAvailable(Number((button.closest('[data-card-index]') as HTMLElement).dataset.cardIndex), (button as HTMLElement).dataset.row as 'action' | 'synergy');
		}
	}

	let current: {
		view: BattleView;
		validActions: readonly ValidAction[];
	} | null = null;

	function isRowAvailable(cardIndex: number, row: string): boolean {
		const action = current?.validActions.find(a => a.cardIndex === cardIndex);
		return !!action && action.availableRows.includes(row as 'action' | 'synergy');
	}

	// --- commit (authoritative view projection) ---

	function commit(view: BattleView, validActions: readonly ValidAction[], turnMsRemaining: number | null, seatIndex: number): void {
		seat = seatIndex;
		current = { view, validActions };
		targeting = null;
		root.querySelector('[data-role="targeting-hint"]')?.remove();

		renderHeader(view, turnMsRemaining);
		renderSynergyStrip(view);
		renderPanels(view);
		renderHand(view);
		renderTurnEndState(view);
		refreshInputEnabled();
	}

	function renderHeader(view: BattleView, turnMsRemaining: number | null): void {
		const active = view.combatants[view.activeIndex];
		const seconds = turnMsRemaining !== null ? Math.ceil(turnMsRemaining / 1000) : null;
		header.textContent = `Turn ${view.turnNumber} — ${active ? active.name : 'unknown'}'s turn`
			+ (seconds !== null ? ` (${seconds}s left)` : '');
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

	function panelFor(view: BattleView, index: number): HTMLElement {
		const combatant = view.combatants[index] as PublicCombatantView;
		const panel = doc.createElement('article');
		panel.dataset.combatantId = combatant.id;
		panel.dataset.combatantIndex = String(index);
		panel.dataset.own = String(index === seat);
		panel.className = index === seat ? 'combatant own' : 'combatant';

		const name = doc.createElement('h3');
		name.textContent = `${combatant.name}${index === seat ? ' (you)' : ''}`;
		const stats = doc.createElement('p');
		stats.textContent = `HP ${combatant.hp}/${combatant.maxHp}`
			+ ` · block ${combatant.block} · energy ${combatant.energy}/${combatant.maxEnergy}`
			+ ` · deck ${combatant.deckCount} · discard ${combatant.discard.length}`;
		const statuses = Object.entries(combatant.statuses)
			.map(([key, value]) => `${key} ${value.amount}`).join(', ');
		const statusLine = doc.createElement('p');
		statusLine.dataset.role = 'statuses';
		statusLine.textContent = statuses === '' ? '' : `status: ${statuses}`;
		panel.append(name, stats, statusLine);
		return panel;
	}

	function renderPanels(view: BattleView): void {
		enemyRegion.replaceChildren();
		allyRegion.replaceChildren();
		const ownTeam = view.combatants[seat]?.team ?? -1;
		for (let index = 0; index < view.combatants.length; index++) {
			const combatant = view.combatants[index];
			if (!combatant || !combatant.alive) continue;
			const panel = panelFor(view, index);
			if (combatant.team === ownTeam) allyRegion.append(panel);
			else enemyRegion.append(panel);
		}
	}

	function renderSynergyStrip(view: BattleView): void {
		synergyStrip.replaceChildren();
		for (const slot of view.synergySlots) {
			const slotEl = doc.createElement('div');
			slotEl.dataset.role = 'synergy-slot';
			if (!slot) {
				slotEl.dataset.empty = 'true';
				slotEl.textContent = '—';
			} else {
				const card = cards.get(slot.cardId);
				const expiry = slot.stagedTurn + (card?.synergy?.expiresAfterTurn ?? 0);
				slotEl.dataset.colour = slot.colour;
				slotEl.textContent = `${view.combatants[slot.ownerIndex]?.name ?? '?'}: ${card?.name ?? slot.cardId} (${slot.colour}, expires turn ${expiry})`;
			}
			synergyStrip.append(slotEl);
		}
	}

	// --- hand ---

	function handCardIds(view: BattleView): string[] {
		const own = view.combatants[seat];
		return own && 'hand' in own && Array.isArray(own.hand) ? own.hand : [];
	}

	function renderHand(view: BattleView): void {
		const ids = handCardIds(view);
		const cardOptions: CardElementOptions[] = ids.map(id => ({
			card: { id, name: cards.get(id)?.name ?? id },
			art: cards.get(id)
		}));
		const hand = createHandElement(doc, cardOptions);

		ids.forEach((id, cardIndex) => {
			const card = cards.get(id);
			const item = hand.children[cardIndex] as HTMLElement;
			item.dataset.cardIndex = String(cardIndex);
			const row = doc.createElement('div');
			row.className = 'card-row';
			row.append(
				rowButton(cardIndex, 'action', card),
				rowButton(cardIndex, 'synergy', card)
			);
			const summary = doc.createElement('p');
			summary.className = 'card-summary';
			summary.textContent = card ? describeEffects(card) : '';
			item.append(summary, row);
		});
		handRegion.replaceChildren(hand);
	}

	function rowButton(cardIndex: number, row: 'action' | 'synergy', card?: CardDefinition): HTMLButtonElement {
		const button = doc.createElement('button');
		button.type = 'button';
		button.dataset.role = 'play';
		button.dataset.row = row;
		button.textContent = row === 'action' ? `Play action (${card?.actionCost ?? '?'})` : `Stage synergy (${card?.synergyCost ?? '?'})`;
		button.disabled = true;
		button.dataset.reason = current?.validActions.find(a => a.cardIndex === cardIndex)?.unavailableReasons[row] ?? 'out_of_turn';
		button.addEventListener('click', () => selectCard(cardIndex, row));
		return button;
	}

	// --- targeting and intent submission ---

	function selectCard(cardIndex: number, row: 'action' | 'synergy'): void {
		if (locked || !isRowAvailable(cardIndex, row)) return;
		const targets = current?.validActions.find(a => a.cardIndex === cardIndex)?.targetIndices ?? [];
		if (targets.length > 1) {
			targeting = { cardIndex, row, targets };
			enterTargetingMode();
			return;
		}
		const target = targets.length > 0 ? targets[0] : undefined;
		submit(target === undefined
			? { kind: 'PLAY_CARD', cardIndex, row }
			: { kind: 'PLAY_CARD', cardIndex, row, targetIndex: target });
	}

	function enterTargetingMode(): void {
		const hint = doc.createElement('p');
		hint.dataset.role = 'targeting-hint';
		hint.textContent = 'Choose a target (tap elsewhere to cancel)';
		root.append(hint);
		for (const index of targeting?.targets ?? []) {
			const panel = root.querySelector(`[data-combatant-index="${index}"]`);
			if (!panel) continue;
			panel.addEventListener('click', () => chooseTarget(index), { once: true });
		}
		refreshTargeting();
	}

	function refreshTargeting(): void {
		const active = targeting !== null;
		for (const button of Array.from(root.querySelectorAll('button[data-role="play"]'))) (button as HTMLButtonElement).disabled = active || locked;
		endTurn.disabled = endTurn.disabled || active;
	}

	function chooseTarget(index: number): void {
		const pending = targeting;
		if (!pending || !pending.targets.includes(index)) return;
		targeting = null;
		root.querySelector('[data-role="targeting-hint"]')?.remove();
		submit({ kind: 'PLAY_CARD', cardIndex: pending.cardIndex, row: pending.row, targetIndex: index });
	}

	function cancelTargeting(): void {
		if (!targeting) return;
		targeting = null;
		root.querySelector('[data-role="targeting-hint"]')?.remove();
		refreshTargeting();
		refreshInputEnabled();
	}

	function submit(intent: Intent): void {
		if (locked) return;
		onIntent(intent);
	}

	// --- event feedback ---

	function showEvent(played: PlayedEvent): void {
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
		renderHeader(current.view, msRemaining);
	}

	// --- locking and wiring ---

	function setLocked(next: boolean): void {
		locked = next;
		if (locked) cancelTargeting();
		refreshTargeting();
		refreshInputEnabled();
		handRegion.classList.toggle('input-locked', locked);
	}

	// Tapping anywhere that is not a target panel and not the hand cancels
	// targeting mode; the play controls must not immediately undo targeting.
	root.addEventListener('click', event => {
		if (!targeting) return;
		const target = event.target as Element | null;
		if (target?.closest('#hand-panel')) return;
		const panel = target?.closest('[data-combatant-index]');
		if (!panel || !targeting.targets.includes(Number((panel as HTMLElement).dataset.combatantIndex))) cancelTargeting();
	});

	endTurn.addEventListener('click', () => submit({ kind: 'END_TURN' }));

	return { root, commit, showEvent, updateTurnTime, setLocked, isTargeting: () => targeting !== null, cancelTargeting };
}
