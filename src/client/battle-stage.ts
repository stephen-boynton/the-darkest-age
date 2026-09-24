/**
 * Konva rendering of the battle stage (battle-screen-konva-rendering epic).
 * A `Konva.Stage` at the fixed logical resolution from `stage-layout.ts`,
 * scaled to fit the window and refitted on resize, with one layer per region
 * plus a chrome layer. Maps view-model data onto nodes and reports clicks;
 * every state decision stays with the battle screen.
 *
 * Deliberately not unit-tested (Konva cannot render under jsdom without a
 * native canvas binding); the data it draws is covered by the view-model tests.
 */
import Konva from 'konva';
import type { CardRow } from '../rules/types.js';
import { NO_HAND_INPUT, type BattleStage, type HandInput } from './battle-screen.js';
import type { CenterPlaySlot, CombatantPanel, FloatEffect, HandCardState, SynergySlotState, TurnState } from './battle-view-model.js';
import { createCardArtNodes, type CardArtNodes } from './konva-card-art.js';
import { centerPlaySlotRect, fitStage, HAND_CARD_WIDTH, handCardRect, LOGICAL_HEIGHT, LOGICAL_WIDTH, MAX_ENEMY_SLOTS, panelRect, REGIONS, synergySlotRect, type Rect } from './stage-layout.js';

const FONT = 'sans-serif';
const TEXT = '#eee';
const MUTED = '#aaa';
const GOLD = '#d8b24a';
const STROKE = '#3a3a4a';
const HOVER_STROKE = '#6a6a84';
const PANEL_FILL = 'rgba(20, 20, 28, 0.85)';
const CARD_FILL = '#16161d';
const CARD_HOVER_FILL = '#20202a';
const ROW_FILL = '#2c2c3c';
const ROW_DISABLED_FILL = '#1c1c24';
/** Synergy slot tint per colour; an unknown colour falls back to the plain stroke. */
const SYNERGY_COLOURS: Record<string, { stroke: string; fill: string }> = {
	red: { stroke: '#c0392b', fill: 'rgba(192, 57, 43, 0.22)' },
	blue: { stroke: '#2980b9', fill: 'rgba(41, 128, 185, 0.22)' },
	green: { stroke: '#27ae60', fill: 'rgba(39, 174, 96, 0.22)' }
};
const FLOAT_TONES: Record<FloatEffect['tone'], string> = { damage: '#ff6b6b', effect: '#7ad97a' };
/** How far the card being played rises out of the hand. */
const SELECTED_LIFT = 14;
const HAND_ROW_WIDTH = HAND_CARD_WIDTH - 12;
const HAND_ROW_HEIGHT = 22;

export function createKonvaBattleStage(container: HTMLDivElement, win: Window): BattleStage {
	const stage = new Konva.Stage({ container, width: win.innerWidth, height: win.innerHeight });

	// Bottom to top: chrome (backdrop + header), then the five regions.
	const chrome = new Konva.Layer({ listening: false });
	const enemyRow = new Konva.Layer();
	const centerPlay = new Konva.Layer({ listening: false });
	const synergyStrip = new Konva.Layer({ listening: false });
	const ownCluster = new Konva.Layer();
	const hand = new Konva.Layer();
	stage.add(chrome, enemyRow, centerPlay, synergyStrip, ownCluster, hand);

	chrome.add(new Konva.Rect({ x: 0, y: 0, width: LOGICAL_WIDTH, height: LOGICAL_HEIGHT, fill: '#0b0b10' }));
	const header = new Konva.Text({
		...REGIONS.header, text: '', fontFamily: FONT, fontSize: 20, fontStyle: 'bold',
		fill: TEXT, align: 'center', verticalAlign: 'middle'
	});
	chrome.add(header);

	function fit(): void {
		const { scale, offsetX, offsetY } = fitStage(win.innerWidth, win.innerHeight);
		stage.size({ width: win.innerWidth, height: win.innerHeight });
		stage.scale({ x: scale, y: scale });
		stage.position({ x: offsetX, y: offsetY });
	}
	fit();
	win.addEventListener('resize', fit);

	const cardArt = createCardArtNodes();
	let handInput: HandInput = NO_HAND_INPUT;

	/** The drawn panel group per combatant index, where its floats attach. */
	let panelGroups = new Map<number, Konva.Group>();

	function renderTurn(turn: TurnState): void {
		header.text(turn.headerText);
	}

	function renderPanels(panels: readonly CombatantPanel[]): void {
		enemyRow.destroyChildren();
		ownCluster.destroyChildren();
		panelGroups = new Map();
		const shown = panels.filter(panel => panel.region.kind !== 'enemy-row' || panel.region.slot < MAX_ENEMY_SLOTS);
		const slotCounts = { 'enemy-row': 0, 'own-cluster': 0 };
		for (const panel of shown) slotCounts[panel.region.kind]++;
		for (const panel of shown) {
			const group = panelNode(panel, slotCounts[panel.region.kind]);
			panelGroups.set(panel.index, group);
			(panel.region.kind === 'enemy-row' ? enemyRow : ownCluster).add(group);
		}
		enemyRow.batchDraw();
		ownCluster.batchDraw();
	}

	function showFloat(float: FloatEffect): void {
		const group = panelGroups.get(float.target.index);
		if (!group) return;
		const stacked = group.find('.float').length;
		group.add(new Konva.Text({
			name: 'float', text: float.text, x: group.width() - 90, y: 8 + stacked * 26, width: 80, align: 'right',
			fontFamily: FONT, fontSize: 22, fontStyle: 'bold', fill: FLOAT_TONES[float.tone]
		}));
		group.getLayer()?.batchDraw();
	}

	function renderCenterPlay(slots: readonly CenterPlaySlot[]): void {
		centerPlay.destroyChildren();
		slots.forEach((slot, slotIndex) => centerPlay.add(centerPlaySlotNode(slot, centerPlaySlotRect(slotIndex, slots.length), cardArt)));
		centerPlay.batchDraw();
	}

	function renderSynergyStrip(slots: readonly SynergySlotState[]): void {
		synergyStrip.destroyChildren();
		slots.forEach((slot, slotIndex) => synergyStrip.add(synergySlotNode(slot, synergySlotRect(slotIndex, slots.length))));
		synergyStrip.batchDraw();
	}

	function renderHand(cards: readonly HandCardState[], inputBlocked: boolean): void {
		hand.destroyChildren();
		container.style.cursor = '';
		const draw: HandDraw = { cardCount: cards.length, inputBlocked, cardArt, input: handInput, container };
		for (const card of cards) hand.add(handCardNode(card, draw));
		hand.batchDraw();
	}

	function onHandInput(handlers: HandInput): void {
		handInput = handlers;
	}

	function onClick(handler: (combatantIndex: number | null) => void): void {
		stage.off('click tap');
		stage.on('click tap', event => {
			// Hand clicks are hand input only; they never choose or cancel a target.
			if (event.target !== stage && event.target.getLayer() === hand) return;
			const panel = event.target === stage ? undefined : event.target.findAncestor('.panel', true);
			handler(panel ? (panel.getAttr('combatantIndex') as number) : null);
		});
	}

	return { renderTurn, renderPanels, showFloat, renderCenterPlay, renderSynergyStrip, renderHand, onClick, onHandInput };
}

function panelNode(panel: CombatantPanel, slotCount: number): Konva.Group {
	const rect = panelRect(panel.region, slotCount);
	const group = new Konva.Group({ name: 'panel', x: rect.x, y: rect.y, width: rect.width, height: rect.height });
	group.setAttr('combatantIndex', panel.index);
	const text = (config: Konva.TextConfig): Konva.Text => new Konva.Text({ fontFamily: FONT, fill: TEXT, fontSize: 16, x: 12, width: rect.width - 24, ...config });
	const statuses = panel.statuses.map(status => `${status.name} ${status.amount}`).join(', ');

	group.add(
		new Konva.Rect({
			width: rect.width, height: rect.height, cornerRadius: 8,
			fill: PANEL_FILL,
			stroke: panel.isOwn ? GOLD : STROKE, strokeWidth: panel.isOwn ? 3 : 1
		}),
		text({ y: 12, text: `${panel.name}${panel.isOwn ? ' (you)' : ''}`, fontSize: 18, fontStyle: 'bold' }),
		text({ y: 42, text: `HP ${panel.hp}/${panel.maxHp}   Block ${panel.block}` }),
		text({ y: 66, text: `Energy ${panel.energy}/${panel.maxEnergy}` }),
		text({ y: 90, text: statuses === '' ? '' : `Status: ${statuses}`, fontSize: 14, fill: MUTED, height: 34, ellipsis: true, wrap: 'word' }),
		text({ y: rect.height - 22, text: `deck ${panel.deckCount} · discard ${panel.discardCount}`, fontSize: 12, fill: MUTED, align: 'right' })
	);
	return group;
}

/**
 * A combatant's last played card: its name above the card's art and name, or
 * a dashed placeholder under the name until it plays a card.
 */
function centerPlaySlotNode(slot: CenterPlaySlot, rect: Rect, cardArt: CardArtNodes): Konva.Group {
	const group = new Konva.Group({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
	const text = (config: Konva.TextConfig): Konva.Text => new Konva.Text({
		fontFamily: FONT, fill: TEXT, x: 6, width: rect.width - 12, height: 18, align: 'center', wrap: 'none', ellipsis: true, ...config
	});
	const card = { x: 0, y: 24, width: rect.width, height: rect.height - 24 };
	group.add(text({ y: 2, text: slot.combatantName, fontSize: 14, fontStyle: 'bold', fill: MUTED }));
	if (slot.kind === 'empty') {
		group.add(new Konva.Rect({ ...card, cornerRadius: 8, stroke: STROKE, strokeWidth: 1, dash: [6, 4] }));
		return group;
	}
	const artHeight = card.height - 40;
	const artWidth = Math.min(card.width - 16, artHeight * 0.625);
	group.add(
		new Konva.Rect({ ...card, cornerRadius: 8, fill: CARD_FILL, stroke: STROKE, strokeWidth: 1 }),
		cardArt(slot.card, { x: (rect.width - artWidth) / 2, y: card.y + 8, width: artWidth, height: artHeight }),
		text({ y: card.y + card.height - 26, text: slot.cardName, fontSize: 13, fontStyle: 'bold' })
	);
	return group;
}

/** A staged slot tinted by its colour, or a dashed placeholder when empty. */
function synergySlotNode(slot: SynergySlotState, rect: Rect): Konva.Group {
	const group = new Konva.Group({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
	const text = (config: Konva.TextConfig): Konva.Text => new Konva.Text({
		fontFamily: FONT, fill: TEXT, x: 10, width: rect.width - 20, align: 'center', wrap: 'none', ellipsis: true, ...config
	});
	if (slot.kind === 'empty') {
		group.add(
			new Konva.Rect({ width: rect.width, height: rect.height, cornerRadius: 6, stroke: STROKE, strokeWidth: 1, dash: [6, 4] }),
			text({ y: 0, height: rect.height, text: '—', fontSize: 16, fill: MUTED, verticalAlign: 'middle' })
		);
		return group;
	}
	const tint = SYNERGY_COLOURS[slot.colour] ?? { stroke: STROKE, fill: PANEL_FILL };
	group.add(
		new Konva.Rect({ width: rect.width, height: rect.height, cornerRadius: 6, fill: tint.fill, stroke: tint.stroke, strokeWidth: 3 }),
		text({ y: 8, text: `${slot.ownerName}: ${slot.cardName}`, fontSize: 15, fontStyle: 'bold' }),
		text({ y: 30, text: `${slot.colour} · expires turn ${slot.expiryTurn}`, fontSize: 13, fill: MUTED })
	);
	return group;
}

/** What every hand card draw shares. */
interface HandDraw {
	cardCount: number;
	/** Draws every row disabled. */
	inputBlocked: boolean;
	cardArt: CardArtNodes;
	input: HandInput;
	/** Where the pointer cursor is set over enabled rows. */
	container: HTMLDivElement;
}

function handCardNode(card: HandCardState, draw: HandDraw): Konva.Group {
	const rect = handCardRect(card.cardIndex, draw.cardCount);
	const group = new Konva.Group({ x: rect.x, y: rect.y - (card.selected ? SELECTED_LIFT : 0), width: rect.width, height: rect.height });
	const text = (config: Konva.TextConfig): Konva.Text => new Konva.Text({ fontFamily: FONT, fill: TEXT, x: 6, width: rect.width - 12, align: 'center', listening: false, ...config });
	const artWidth = 60;

	group.add(
		new Konva.Rect({
			width: rect.width, height: rect.height, cornerRadius: 8,
			fill: card.hovered ? CARD_HOVER_FILL : CARD_FILL,
			stroke: card.selected ? GOLD : card.hovered ? HOVER_STROKE : STROKE, strokeWidth: card.selected ? 3 : 1
		}),
		text({ y: 6, text: card.name, fontSize: 13, fontStyle: 'bold', height: 16, ellipsis: true, wrap: 'none' }),
		draw.cardArt(card.card, { x: (rect.width - artWidth) / 2, y: 26, width: artWidth, height: 96 }),
		text({ y: 128, text: card.summary, fontSize: 11, fill: MUTED, height: 40, ellipsis: true, wrap: 'word' }),
		rowNode(card, 'action', 172, draw),
		rowNode(card, 'synergy', 198, draw)
	);
	group.on('mouseenter', () => draw.input.enter(card.cardIndex));
	group.on('mouseleave', () => draw.input.leave(card.cardIndex));
	return group;
}

function rowNode(card: HandCardState, row: CardRow, y: number, draw: HandDraw): Konva.Group {
	const state = card.rows[row];
	const enabled = state.playable && !draw.inputBlocked;
	const width = HAND_ROW_WIDTH;
	const group = new Konva.Group({ x: 6, y, width, height: HAND_ROW_HEIGHT, opacity: enabled ? 1 : 0.4 });
	const label = row === 'action' ? `Play action (${state.cost ?? '?'})` : `Stage synergy (${state.cost ?? '?'})`;
	group.add(
		new Konva.Rect({ width, height: HAND_ROW_HEIGHT, cornerRadius: 4, fill: enabled ? ROW_FILL : ROW_DISABLED_FILL, stroke: HOVER_STROKE, strokeWidth: 1 }),
		new Konva.Text({ width, height: HAND_ROW_HEIGHT, text: label, fontFamily: FONT, fontSize: 11, fill: TEXT, align: 'center', verticalAlign: 'middle', listening: false })
	);
	group.on('click tap', () => draw.input.play(card.cardIndex, row));
	if (enabled) {
		group.on('mouseenter', () => { draw.container.style.cursor = 'pointer'; });
		group.on('mouseleave', () => { draw.container.style.cursor = ''; });
	}
	return group;
}
