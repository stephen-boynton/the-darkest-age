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

/**
 * The chrome, anchored to the stage's corners clear of the regions' rows:
 * end turn bottom-right, the event log bottom-left beside the own cluster and
 * hand, the notice (the battle-over note) across the center play area, and
 * Leave at the right end of the turn header.
 */
export const CHROME = {
	leave: { x: LOGICAL_WIDTH - 16 - 96, y: 6, width: 96, height: 32 },
	endTurn: { x: LOGICAL_WIDTH - 16 - 200, y: LOGICAL_HEIGHT - 16 - 56, width: 200, height: 56 },
	eventLog: { x: 16, y: REGIONS.ownCluster.y, width: 240, height: LOGICAL_HEIGHT - 16 - REGIONS.ownCluster.y },
	notice: { x: 0, y: REGIONS.centerPlay.y + (REGIONS.centerPlay.height - 36) / 2, width: LOGICAL_WIDTH, height: 36 }
} as const satisfies Record<string, Rect>;

/**
 * The turn tracker's column down the left edge, in space no region uses: from
 * just under the header to just above the synergy strip, and left of both the
 * widest enemy row (4 panels, from x 164) and the widest center play row
 * (8 slots, from x 116). It holds a caption and up to 8 rows.
 */
export const TRACKER = { x: 16, y: REGIONS.enemyRow.y + 8, width: 84, height: REGIONS.synergyStrip.y - 8 - (REGIONS.enemyRow.y + 8) } as const satisfies Rect;

/** The end banner's panel, centered over the board, and its Return to lobby button. */
export const END_BANNER = {
	panel: { x: (LOGICAL_WIDTH - 760) / 2, y: (LOGICAL_HEIGHT - 240) / 2, width: 760, height: 240 },
	button: { x: (LOGICAL_WIDTH - 240) / 2, y: (LOGICAL_HEIGHT - 240) / 2 + 160, width: 240, height: 52 }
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

/** Spacing for a row of equal slots centred in its region. */
interface SlotRow {
	maxWidth: number;
	gap: number;
	margin: number;
}

/**
 * Where one slot of a row sits: slots run left-to-right, the row centred in
 * `area` and inset 6px top and bottom. Slots narrow evenly when too many to
 * fit at `maxWidth`.
 */
function slotRowRect(area: Rect, row: SlotRow, slotIndex: number, slotCount: number): Rect {
	const available = area.width - 2 * row.margin - Math.max(0, slotCount - 1) * row.gap;
	const width = Math.min(row.maxWidth, available / Math.max(1, slotCount));
	const rowWidth = slotCount * width + Math.max(0, slotCount - 1) * row.gap;
	return {
		x: area.x + (area.width - rowWidth) / 2 + slotIndex * (width + row.gap),
		y: area.y + 6,
		width,
		height: area.height - 12
	};
}

const CENTER_PLAY_ROW: SlotRow = { maxWidth: 150, gap: 24, margin: 24 };

/** Where one center play slot sits: one per combatant index, in seat order. */
export function centerPlaySlotRect(slotIndex: number, slotCount: number): Rect {
	return slotRowRect(REGIONS.centerPlay, CENTER_PLAY_ROW, slotIndex, slotCount);
}

const SYNERGY_ROW: SlotRow = { maxWidth: 260, gap: 16, margin: 24 };

/** Where one synergy slot sits, in slot order. */
export function synergySlotRect(slotIndex: number, slotCount: number): Rect {
	return slotRowRect(REGIONS.synergyStrip, SYNERGY_ROW, slotIndex, slotCount);
}

export const HAND_CARD_WIDTH = 150;
export const HAND_CARD_HEIGHT = 224;
const HAND_CARD_GAP = 12;
/** Keeps the hand clear of the event log and end-turn corners. */
const HAND_MARGIN = Math.max(CHROME.eventLog.x + CHROME.eventLog.width, LOGICAL_WIDTH - CHROME.endTurn.x) + 14;

/**
 * Where one hand card sits: cards run left-to-right in hand order, the row
 * centred along the bottom edge between the chrome corners. A hand too wide
 * for that span overlaps its cards evenly rather than overflowing.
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
