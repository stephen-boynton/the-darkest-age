/**
 * Battle stage geometry: the one place that knows the stage's fixed logical
 * resolution, how it scales to the window, and where each region sits. Every
 * region is authored once against this logical canvas, which `fitStage`
 * guarantees fits the window — so no region can overflow off-screen.
 *
 * Pure numbers only: no Konva, no DOM.
 */
import type { PanelRegion, PanelRegionKind } from './battle-view-model.js';

/** The logical canvas every region is laid out on. */
export const LOGICAL_WIDTH = 1600;
export const LOGICAL_HEIGHT = 900;

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** How the logical canvas maps onto a window: one uniform scale, then centred. */
export interface StageFit {
	scale: number;
	offsetX: number;
	offsetY: number;
}

/**
 * The largest uniform scale at which the logical canvas fits the window,
 * centred so any aspect mismatch letterboxes evenly on both sides.
 */
export function fitStage(windowWidth: number, windowHeight: number): StageFit {
	const scale = Math.max(0, Math.min(windowWidth / LOGICAL_WIDTH, windowHeight / LOGICAL_HEIGHT));
	return {
		scale,
		offsetX: (windowWidth - LOGICAL_WIDTH * scale) / 2,
		offsetY: (windowHeight - LOGICAL_HEIGHT * scale) / 2
	};
}

/** Regions top to bottom, in logical pixels. */
export const REGIONS = {
	header: { x: 0, y: 0, width: LOGICAL_WIDTH, height: 44 },
	enemyRow: { x: 0, y: 48, width: LOGICAL_WIDTH, height: 150 },
	centerPlay: { x: 0, y: 206, width: LOGICAL_WIDTH, height: 214 },
	synergyStrip: { x: 0, y: 428, width: LOGICAL_WIDTH, height: 70 },
	ownCluster: { x: 0, y: 506, width: LOGICAL_WIDTH, height: 150 },
	hand: { x: 0, y: 664, width: LOGICAL_WIDTH, height: 236 }
} as const satisfies Record<string, Rect>;

export const MAX_ENEMY_SLOTS = 4;
const PANEL_WIDTH = 300;
const PANEL_GAP = 24;

const PANEL_REGION_RECTS: Record<PanelRegionKind, Rect> = {
	'enemy-row': REGIONS.enemyRow,
	'own-cluster': REGIONS.ownCluster
};

/**
 * Where one combatant panel sits: slots run left-to-right, the row of
 * `slotCount` panels centred in its region.
 */
export function panelRect(region: PanelRegion, slotCount: number): Rect {
	const area = PANEL_REGION_RECTS[region.kind];
	const rowWidth = slotCount * PANEL_WIDTH + Math.max(0, slotCount - 1) * PANEL_GAP;
	return {
		x: area.x + (area.width - rowWidth) / 2 + region.slot * (PANEL_WIDTH + PANEL_GAP),
		y: area.y,
		width: PANEL_WIDTH,
		height: area.height
	};
}

const SYNERGY_SLOT_WIDTH = 260;
const SYNERGY_SLOT_GAP = 16;
const SYNERGY_MARGIN = 24;

/**
 * Where one synergy slot sits: slots run left-to-right in slot order, the row
 * centred in the strip. Slots narrow evenly when too many to fit at full width.
 */
export function synergySlotRect(slotIndex: number, slotCount: number): Rect {
	const area = REGIONS.synergyStrip;
	const available = area.width - 2 * SYNERGY_MARGIN - Math.max(0, slotCount - 1) * SYNERGY_SLOT_GAP;
	const width = Math.min(SYNERGY_SLOT_WIDTH, available / Math.max(1, slotCount));
	const rowWidth = slotCount * width + Math.max(0, slotCount - 1) * SYNERGY_SLOT_GAP;
	return {
		x: area.x + (area.width - rowWidth) / 2 + slotIndex * (width + SYNERGY_SLOT_GAP),
		y: area.y + 6,
		width,
		height: area.height - 12
	};
}

export const HAND_CARD_WIDTH = 150;
export const HAND_CARD_HEIGHT = 224;
const HAND_CARD_GAP = 12;
const HAND_MARGIN = 24;

/**
 * Where one hand card sits: cards run left-to-right in hand order, the row
 * centred along the bottom edge. A hand too wide for the region overlaps its
 * cards evenly rather than overflowing.
 */
export function handCardRect(cardIndex: number, cardCount: number): Rect {
	const area = REGIONS.hand;
	const available = area.width - 2 * HAND_MARGIN;
	const naturalStep = HAND_CARD_WIDTH + HAND_CARD_GAP;
	const step = cardCount > 1 ? Math.min(naturalStep, (available - HAND_CARD_WIDTH) / (cardCount - 1)) : naturalStep;
	const rowWidth = HAND_CARD_WIDTH + Math.max(0, cardCount - 1) * step;
	return {
		x: area.x + (area.width - rowWidth) / 2 + cardIndex * step,
		y: area.y + area.height - HAND_CARD_HEIGHT - 6,
		width: HAND_CARD_WIDTH,
		height: HAND_CARD_HEIGHT
	};
}
