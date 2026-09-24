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
import type { BattleStage } from './battle-screen.js';
import type { CombatantPanel, FloatEffect, TurnState } from './battle-view-model.js';
import { fitStage, LOGICAL_HEIGHT, LOGICAL_WIDTH, MAX_ENEMY_SLOTS, panelRect, REGIONS } from './stage-layout.js';

const FONT = 'sans-serif';
const TEXT = '#eee';
const MUTED = '#aaa';
const FLOAT_TONES: Record<FloatEffect['tone'], string> = { damage: '#ff6b6b', effect: '#7ad97a' };

export function createKonvaBattleStage(container: HTMLDivElement, win: Window): BattleStage {
	const stage = new Konva.Stage({ container, width: win.innerWidth, height: win.innerHeight });

	// Bottom to top: chrome (backdrop + header), then the five regions.
	const chrome = new Konva.Layer({ listening: false });
	const enemyRow = new Konva.Layer();
	const centerPlay = new Konva.Layer();
	const synergyStrip = new Konva.Layer();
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

	function onClick(handler: (combatantIndex: number | null) => void): void {
		stage.off('click tap');
		stage.on('click tap', event => {
			const panel = event.target === stage ? undefined : event.target.findAncestor('.panel', true);
			handler(panel ? (panel.getAttr('combatantIndex') as number) : null);
		});
	}

	return { renderTurn, renderPanels, showFloat, onClick };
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
			fill: 'rgba(20, 20, 28, 0.85)',
			stroke: panel.isOwn ? '#d8b24a' : '#3a3a4a', strokeWidth: panel.isOwn ? 3 : 1
		}),
		text({ y: 12, text: `${panel.name}${panel.isOwn ? ' (you)' : ''}`, fontSize: 18, fontStyle: 'bold' }),
		text({ y: 42, text: `HP ${panel.hp}/${panel.maxHp}   Block ${panel.block}` }),
		text({ y: 66, text: `Energy ${panel.energy}/${panel.maxEnergy}` }),
		text({ y: 90, text: statuses === '' ? '' : `Status: ${statuses}`, fontSize: 14, fill: MUTED, height: 34, ellipsis: true, wrap: 'word' }),
		text({ y: rect.height - 22, text: `deck ${panel.deckCount} · discard ${panel.discardCount}`, fontSize: 12, fill: MUTED, align: 'right' })
	);
	return group;
}
