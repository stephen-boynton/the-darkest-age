/**
 * Konva rendering of the battle stage (battle-screen-konva-rendering epic).
 * A `Konva.Stage` at the fixed logical resolution from `stage-layout.ts`,
 * scaled to fit the window and refitted on resize, with a backdrop layer, one
 * layer per region, a chrome layer, and a drag layer (aim line and dragged
 * card) on top. Maps view-model data onto nodes, plays feedback tweens, and
 * reports clicks, drags, and the drop target under the pointer; every state
 * decision stays with the battle screen.
 *
 * Deliberately not unit-tested (Konva cannot render under jsdom without a
 * native canvas binding); the data it draws is covered by the view-model tests.
 */
import Konva from 'konva';
import type { CardRow, ComboKey } from '../rules/types.js';
import { NO_HAND_INPUT, type AimLine, type BattleStage, type ChromeState, type EndBanner, type HandBlock, type HandInput } from './battle-screen.js';
import { isDragEligible, type CenterPlaySlot, type DieBadge, type DieGlyph, type ResultDie, type CombatantPanel, type DropTarget, type FloatEffect, type HandCardState, type ComboSlotState, type TurnOrderEntry, type TurnState, type TurnTracker } from './battle-view-model.js';
import { createCardArtNodes, type CardArtNodes } from './konva-card-art.js';
import { centerPlaySlotRect, CHROME, END_BANNER, fitStage, HAND_CARD_WIDTH, handCardRect, LOGICAL_HEIGHT, LOGICAL_WIDTH, MAX_ENEMY_SLOTS, panelRect, REGIONS, comboSlotRect, TRACKER, type Rect } from './stage-layout.js';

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
const ROW_HOVER_FILL = '#3c3c50';
/** How faint a control draws while disabled. */
const DISABLED_OPACITY = 0.4;
/** Combo slot tint per combo key. */
const COMBO_TINTS: Record<ComboKey, { stroke: string; fill: string }> = {
	strike: { stroke: '#c0392b', fill: 'rgba(192, 57, 43, 0.22)' }
};
const FLOAT_TONES: Record<FloatEffect['tone'], string> = { damage: '#ff6b6b', effect: '#7ad97a' };
/** A Chance card's die badge, and the result die its roll shows: green for a hit, red for a miss. */
const DIE = { fill: '#ecdfb8', text: '#111', stroke: '#111', hit: '#2e9e4f', miss: '#c0392b', captionFill: 'rgba(0, 0, 0, 0.7)' };
/** Each die glyph as a regular polygon: how many sides, and its turn (a d6 square sits flat; a d8 diamond stands on a point). */
const DIE_GLYPHS: Record<DieGlyph, { sides: number; rotation: number }> = {
	triangle: { sides: 3, rotation: 0 },
	square: { sides: 4, rotation: 45 },
	diamond: { sides: 4, rotation: 0 },
	hexagon: { sides: 6, rotation: 30 }
};
/*
 * Event feedback tweens, in seconds. Each must finish well inside the event
 * batch animator's shortest per-event hold (`EVENT_MS` in event-batch-animator.ts) so events never
 * overlap their feedback.
 */
/** How far a float rises while it fades out, and how long that takes. */
const FLOAT_RISE = 36;
const FLOAT_SECONDS = 0.5;
/** A panel's reaction: a tone-coloured flash fading out, plus a sideways shake on damage. */
const REACTION_FLASH_OPACITY = 0.35;
const REACTION_SECONDS = 0.3;
const REACTION_SHAKE = 8;
/** How long a changed HP bar takes to slide its fill to the new value. */
const BAR_SECONDS = 0.4;
/** The HP bar runs the panel's full width, under the HP and block counts. */
const BAR = { x: 12, y: 76, height: 10, track: '#2a2a36', hp: '#c0392b' };
/** One energy pip per max energy, filled up to the current energy, after the energy name. */
const PIP = { y: 99, radius: 8, spacing: 22, gap: 12, fill: '#2980b9', stroke: '#111' };
/**
 * The class medallion overhangs the panel's top-left corner. It rises only as
 * far as the header's bottom edge, so it never covers the turn header.
 */
const MEDALLION = { x: -8, y: REGIONS.header.y + REGIONS.header.height - REGIONS.enemyRow.y, size: 60, stroke: '#111' };
/** Where the title block starts, clear of the medallion. */
const TITLE_X = 62;
/**
 * The turn tracker column: a caption over up to `rows` rows, each a class
 * medallion with the initiative total beside it. Done rows dim, dead rows grey
 * out under a strike, and the active row's medallion wears a gold ring.
 */
const TURN_TRACKER = {
	captionHeight: 20, rows: 8, medallion: 34, ringGap: 3,
	doneOpacity: 0.45, deadOpacity: 0.35, deadVeil: 'rgba(40, 40, 48, 0.7)', strike: '#888',
	activeFill: 'rgba(216, 178, 74, 0.14)'
};
const TRACKER_ROW_HEIGHT = (TRACKER.height - TURN_TRACKER.captionHeight) / TURN_TRACKER.rows;
/** The gap between the tracker column and the hover tooltip beside it. */
const TRACKER_TOOLTIP_GAP = 6;
/** A card's hover tooltip: its full rules text wrapped to a fixed width, clear of the card and the stage edges. */
const CARD_TOOLTIP = { width: 260, gap: 8, margin: 8, padding: 8, fontSize: 13, lineHeight: 1.3 };
/** How far the card being played rises out of the hand. */
const SELECTED_LIFT = 14;
const HAND_ROW_WIDTH = HAND_CARD_WIDTH - 12;
const HAND_ROW_HEIGHT = 22;
/** How far the pointer moves before a press on a hand card becomes a drag, so row clicks survive a shaky trackpad. */
const DRAG_DISTANCE = 6;
/** The lift a dragged card shows: a slight scale-up and a soft drop shadow. */
const DRAG_LIFT_SCALE = 1.05;
const DRAG_SHADOW = { shadowColor: '#000', shadowBlur: 18, shadowOffsetX: 0, shadowOffsetY: 8, shadowOpacity: 0.6 };
/** How long an invalid drop takes to slide back to its hand slot, in seconds. */
const DRAG_RETURN_SECONDS = 0.2;
const AIM_LINE = { stroke: GOLD, fill: GOLD, strokeWidth: 4, pointerLength: 16, pointerWidth: 16, dash: [14, 8], opacity: 0.9, lineCap: 'round' as const };
/** The whole hand fades while animation-locked. */
const LOCKED_HAND_OPACITY = 0.55;
const EVENT_LOG_FONT_SIZE = 12;
const EVENT_LOG_LINE_HEIGHT = 1.3;
/** How many log entries fit the log's corner; older entries scroll off the top. */
const EVENT_LOG_VISIBLE_LINES = Math.floor(CHROME.eventLog.height / (EVENT_LOG_FONT_SIZE * EVENT_LOG_LINE_HEIGHT));

export function createKonvaBattleStage(container: HTMLDivElement, win: Window): BattleStage {
	const stage = new Konva.Stage({ container, width: win.innerWidth, height: win.innerHeight });

	// Bottom to top: backdrop (with the header), the five regions, the turn
	// tracker (its tooltip overhangs the regions to its right), the chrome
	// (leave, end turn, event log, notice), the card tooltip, the aim line and
	// the hand card being dragged, then the end banner over everything.
	const backdrop = new Konva.Layer({ listening: false });
	const enemyRow = new Konva.Layer();
	// Listening only for its played cards' hover tooltips; it has no click handlers.
	const centerPlay = new Konva.Layer();
	const comboStrip = new Konva.Layer({ listening: false });
	const ownCluster = new Konva.Layer();
	const tracker = new Konva.Layer();
	const hand = new Konva.Layer();
	const chrome = new Konva.Layer();
	const tooltipLayer = new Konva.Layer({ listening: false });
	const dragLayer = new Konva.Layer();
	const bannerLayer = new Konva.Layer({ visible: false });
	stage.add(backdrop, enemyRow, centerPlay, comboStrip, ownCluster, tracker, hand, chrome, tooltipLayer, dragLayer, bannerLayer);
	const cardTooltip = cardTooltipNode();
	tooltipLayer.add(cardTooltip);
	// Added first, so a card lifted onto the drag layer draws over it.
	const aimArrow = new Konva.Arrow({ ...AIM_LINE, points: [], visible: false, listening: false });
	dragLayer.add(aimArrow);

	backdrop.add(new Konva.Rect({ x: 0, y: 0, width: LOGICAL_WIDTH, height: LOGICAL_HEIGHT, fill: '#0b0b10' }));
	const header = new Konva.Text({
		...REGIONS.header, text: '', fontFamily: FONT, fontSize: 20, fontStyle: 'bold',
		fill: TEXT, align: 'center', verticalAlign: 'middle'
	});
	backdrop.add(header);

	let endTurnHandler = (): void => {};
	const endTurn = endTurnNode(container, () => endTurnHandler());
	const eventLog = new Konva.Text({
		...CHROME.eventLog, text: '', fontFamily: FONT, fontSize: EVENT_LOG_FONT_SIZE, lineHeight: EVENT_LOG_LINE_HEIGHT,
		fill: MUTED, verticalAlign: 'bottom', wrap: 'none', ellipsis: true, listening: false
	});
	const notice = new Konva.Label({ y: CHROME.notice.y, visible: false, listening: false });
	notice.add(
		new Konva.Tag({ fill: PANEL_FILL, stroke: GOLD, strokeWidth: 1, cornerRadius: 6 }),
		new Konva.Text({ text: '', height: CHROME.notice.height, padding: 9, fontFamily: FONT, fontSize: 18, fontStyle: 'bold', fill: GOLD, verticalAlign: 'middle' })
	);
	let leaveHandler = (): void => {};
	let returnHandler = (): void => {};
	const leave = buttonNode(container, CHROME.leave, 'Leave', 16, () => leaveHandler());
	chrome.add(endTurn.group, eventLog, notice, leave);

	// The end banner: a scrim over the whole board (it takes every click, so
	// nothing under it is reachable), a panel, and Return to lobby.
	const bannerTitle = new Konva.Text({ ...END_BANNER.panel, y: END_BANNER.panel.y + 36, height: 60, text: '', fontFamily: FONT, fontSize: 36, fontStyle: 'bold', fill: GOLD, align: 'center', verticalAlign: 'middle', wrap: 'none', ellipsis: true, listening: false });
	const bannerDetail = new Konva.Text({ ...END_BANNER.panel, y: END_BANNER.panel.y + 104, height: 30, text: '', fontFamily: FONT, fontSize: 18, fill: MUTED, align: 'center', listening: false });
	bannerLayer.add(
		new Konva.Rect({ x: 0, y: 0, width: LOGICAL_WIDTH, height: LOGICAL_HEIGHT, fill: 'rgba(0, 0, 0, 0.6)' }),
		new Konva.Rect({ ...END_BANNER.panel, cornerRadius: 12, fill: PANEL_FILL, stroke: GOLD, strokeWidth: 2, listening: false }),
		bannerTitle,
		bannerDetail,
		buttonNode(container, END_BANNER.button, 'Return to lobby', 20, () => returnHandler())
	);

	function fit(): void {
		const { scale, offsetX, offsetY } = fitStage(win.innerWidth, win.innerHeight);
		stage.size({ width: win.innerWidth, height: win.innerHeight });
		stage.scale({ x: scale, y: scale });
		stage.position({ x: offsetX, y: offsetY });
	}
	fit();
	win.addEventListener('resize', fit);

	const cardArt = createCardArtNodes();
	const medallions = createMedallionNodes();
	let handInput: HandInput = NO_HAND_INPUT;

	/** The drawn panel group per combatant index, where its floats attach. */
	let panelGroups = new Map<number, Konva.Group>();
	/** The HP each panel's bar last showed, by combatant id, so a change tweens from there. */
	let drawnBars = new Map<string, PanelBars>();

	/** The hand as last drawn, redrawn once a dragged card settles. */
	let lastHand: { cards: readonly HandCardState[]; block: HandBlock } = { cards: [], block: 'open' };
	/**
	 * The hand card being dragged or returning to its slot. It lives on the
	 * drag layer until it settles, so hand redraws skip it rather than destroy it.
	 */
	let dragging: { cardIndex: number; node: Konva.Group } | null = null;
	/** The aim line as the screen last set it; its ends follow the drawn nodes. */
	let aim: AimLine | null = null;
	let pointerTargetHandler: (target: DropTarget | null) => void = () => {};

	/**
	 * Shows a card's rules text above the card at `anchor`, centred on it but
	 * kept within the stage's width, or below the card when there is no room
	 * above. Nothing shows for empty text.
	 */
	function showCardTooltip(text: string, anchor: Rect): void {
		if (text === '') return hideCardTooltip();
		cardTooltip.getText().text(text);
		const { width, height } = cardTooltip.size();
		const x = Math.min(Math.max(anchor.x + anchor.width / 2 - width / 2, CARD_TOOLTIP.margin), LOGICAL_WIDTH - width - CARD_TOOLTIP.margin);
		const above = anchor.y - CARD_TOOLTIP.gap - height;
		cardTooltip.position({ x, y: above >= CARD_TOOLTIP.margin ? above : anchor.y + anchor.height + CARD_TOOLTIP.gap });
		cardTooltip.visible(true);
		tooltipLayer.batchDraw();
	}

	function hideCardTooltip(): void {
		if (!cardTooltip.visible()) return;
		cardTooltip.visible(false);
		tooltipLayer.batchDraw();
	}

	const tooltip: CardTooltip = { show: showCardTooltip, hide: hideCardTooltip };

	function renderTurn(turn: TurnState): void {
		header.text(turn.headerText);
	}

	/**
	 * Redraws the tracker column: the caption, then one row per entry in order,
	 * each showing its roll in a tooltip beside the column while hovered.
	 */
	function renderTurnTracker(next: TurnTracker): void {
		tracker.destroyChildren();
		if (next.entries.length === 0) {
			tracker.batchDraw();
			return;
		}
		tracker.add(new Konva.Text({
			x: TRACKER.x, y: TRACKER.y, width: TRACKER.width, height: TURN_TRACKER.captionHeight, text: next.caption,
			fontFamily: FONT, fontSize: 13, fontStyle: 'bold', fill: GOLD, align: 'center', verticalAlign: 'middle', wrap: 'none', listening: false
		}));
		const tooltip = trackerTooltipNode();
		next.entries.slice(0, TURN_TRACKER.rows).forEach((entry, position) => {
			const row = trackerRowNode(entry, TRACKER.y + TURN_TRACKER.captionHeight + position * TRACKER_ROW_HEIGHT, medallions);
			row.on('mouseenter', () => {
				tooltip.getText().text(entry.tooltip);
				tooltip.position({ x: TRACKER.x + TRACKER.width + TRACKER_TOOLTIP_GAP, y: row.y() + TRACKER_ROW_HEIGHT / 2 });
				tooltip.visible(true);
				tracker.batchDraw();
			});
			row.on('mouseleave', () => {
				tooltip.visible(false);
				tracker.batchDraw();
			});
			tracker.add(row);
		});
		// Added last, so it draws over the rows below the hovered one.
		tracker.add(tooltip);
		tracker.batchDraw();
	}

	function renderPanels(panels: readonly CombatantPanel[]): void {
		// A status tooltip belongs to a panel about to be destroyed.
		hideCardTooltip();
		enemyRow.destroyChildren();
		ownCluster.destroyChildren();
		panelGroups = new Map();
		const shown = panels.filter(panel => panel.region.kind !== 'enemy-row' || panel.region.slot < MAX_ENEMY_SLOTS);
		const slotCounts = { 'enemy-row': 0, 'own-cluster': 0 };
		for (const panel of shown) slotCounts[panel.region.kind]++;
		const previousBars = drawnBars;
		drawnBars = new Map();
		for (const panel of shown) {
			const { group, fills } = panelNode(panel, slotCounts[panel.region.kind], previousBars.get(panel.id), medallions, tooltip);
			panelGroups.set(panel.index, group);
			drawnBars.set(panel.id, panelBars(panel));
			(panel.region.kind === 'enemy-row' ? enemyRow : ownCluster).add(group);
			// Tweened once on their layer, which the tween redraws.
			for (const { fill, width } of fills) {
				if (fill.width() !== width) new Konva.Tween({ node: fill, duration: BAR_SECONDS, easing: Konva.Easings.EaseInOut, width }).play();
			}
		}
		enemyRow.batchDraw();
		ownCluster.batchDraw();
		drawAimLine();
	}

	/** A float rises and fades out over its panel, and the panel reacts. */
	function showFloat(float: FloatEffect): void {
		const group = panelGroups.get(float.target.index);
		if (!group) return;
		const stacked = group.find('.float').length;
		const y = 8 + stacked * 26;
		const text = new Konva.Text({
			name: 'float', text: float.text, x: group.width() - 90, y, width: 80, align: 'right',
			fontFamily: FONT, fontSize: 22, fontStyle: 'bold', fill: FLOAT_TONES[float.tone], listening: false
		});
		group.add(text);
		new Konva.Tween({
			node: text, duration: FLOAT_SECONDS, easing: Konva.Easings.EaseOut,
			y: y - FLOAT_RISE, opacity: 0,
			onFinish: () => text.destroy()
		}).play();
		reactPanel(group, float.tone);
	}

	function reactPanel(group: Konva.Group, tone: FloatEffect['tone']): void {
		const flash = new Konva.Rect({
			width: group.width(), height: group.height(), cornerRadius: 8,
			fill: FLOAT_TONES[tone], opacity: REACTION_FLASH_OPACITY, listening: false
		});
		group.add(flash);
		new Konva.Tween({
			node: flash, duration: REACTION_SECONDS, easing: Konva.Easings.EaseOut, opacity: 0,
			onFinish: () => flash.destroy()
		}).play();
		if (tone !== 'damage') return;
		// Shaken from its laid-out spot, so back-to-back hits never drift it.
		const restX = group.getAttr('restX') as number;
		group.x(restX + REACTION_SHAKE);
		new Konva.Tween({ node: group, duration: REACTION_SECONDS, easing: Konva.Easings.ElasticEaseOut, x: restX }).play();
	}

	function renderCenterPlay(slots: readonly CenterPlaySlot[]): void {
		// The hovered card's node is about to go; pointer enter re-fires on its replacement.
		hideCardTooltip();
		centerPlay.destroyChildren();
		slots.forEach((slot, slotIndex) => centerPlay.add(centerPlaySlotNode(slot, centerPlaySlotRect(slotIndex, slots.length), cardArt, tooltip)));
		centerPlay.batchDraw();
	}

	function renderComboStrip(slots: readonly ComboSlotState[]): void {
		comboStrip.destroyChildren();
		slots.forEach((slot, slotIndex) => comboStrip.add(comboSlotNode(slot, comboSlotRect(slotIndex, slots.length))));
		comboStrip.batchDraw();
	}

	function renderHand(cards: readonly HandCardState[], block: HandBlock): void {
		lastHand = { cards, block };
		// The hovered card's node is about to go; pointer enter re-fires on its replacement.
		hideCardTooltip();
		hand.destroyChildren();
		if (!endTurn.isHovered() && !dragging) container.style.cursor = '';
		hand.opacity(block === 'locked' ? LOCKED_HAND_OPACITY : 1);
		const draw: HandDraw = { cardCount: cards.length, inputBlocked: block !== 'open', cardArt, input: handInput, container, tooltip };
		for (const card of cards) {
			if (card.cardIndex === dragging?.cardIndex) continue;
			const node = handCardNode(card, draw);
			// Only a card whose action row plays can be lifted at all; locked,
			// nothing can.
			if (block !== 'locked' && isDragEligible(card)) makeDraggable(node, card.cardIndex);
			hand.add(node);
		}
		hand.batchDraw();
		drawAimLine();
	}

	/**
	 * Lifting moves the card onto the drag layer before the screen hears of
	 * it, since the screen may redraw the hand. A drop resolves the panel under
	 * the pointer; one the screen rejects slides back to its hand slot.
	 */
	function makeDraggable(node: Konva.Group, cardIndex: number): void {
		node.draggable(true);
		node.dragDistance(DRAG_DISTANCE);
		node.on('dragstart', () => {
			dragging = { cardIndex, node };
			hideCardTooltip();
			node.moveTo(dragLayer);
			const { width, height } = node.size();
			node.scale({ x: DRAG_LIFT_SCALE, y: DRAG_LIFT_SCALE });
			node.position({ x: node.x() - width * (DRAG_LIFT_SCALE - 1) / 2, y: node.y() - height * (DRAG_LIFT_SCALE - 1) / 2 });
			node.findOne('.card-face')?.setAttrs(DRAG_SHADOW);
			container.style.cursor = 'grabbing';
			// The lifted card leaves the hand, so it no longer counts as hovered.
			handInput.leave(cardIndex);
			handInput.dragStart(cardIndex);
			dragLayer.batchDraw();
		});
		node.on('dragmove', () => {
			reportPointerTarget();
			drawAimLine();
		});
		node.on('dragend', () => {
			// Settled or sliding back, the card can't be grabbed again until redrawn.
			node.draggable(false);
			const pointer = stage.getRelativePointerPosition();
			if (handInput.drop(cardIndex, pointer ? dropTargetAt(pointer) : null)) {
				settleDrag();
				return;
			}
			// The slot in the hand as last drawn, which may have changed mid-drag.
			const slot = handCardRect(cardIndex, lastHand.cards.length);
			new Konva.Tween({
				node, duration: DRAG_RETURN_SECONDS, easing: Konva.Easings.EaseOut,
				x: slot.x, y: slot.y, scaleX: 1, scaleY: 1,
				onFinish: settleDrag
			}).play();
		});
	}

	/** Drops the dragged card's node and redraws the hand with it back in its slot, unlifted. */
	function settleDrag(): void {
		dragging?.node.destroy();
		dragging = null;
		dragLayer.batchDraw();
		renderHand(lastHand.cards, lastHand.block);
	}

	function renderAimLine(next: AimLine | null): void {
		aim = next;
		drawAimLine();
	}

	/**
	 * Draws the aim line from the top edge of its card — the dragged node, or
	 * the card in its hand slot — to the centre of its target, hidden when
	 * either end isn't drawn.
	 */
	function drawAimLine(): void {
		const from = aim ? aimSource(aim.cardIndex) : null;
		const to = aim ? aimTargetPoint(aim.target) : null;
		aimArrow.visible(!!from && !!to);
		if (from && to) aimArrow.points([from.x, from.y, to.x, to.y]);
		dragLayer.batchDraw();
	}

	function aimSource(cardIndex: number): Point | null {
		if (dragging?.cardIndex === cardIndex) {
			const { node } = dragging;
			return { x: node.x() + node.width() * node.scaleX() / 2, y: node.y() };
		}
		const card = lastHand.cards.find(c => c.cardIndex === cardIndex);
		if (!card) return null;
		const slot = handCardRect(cardIndex, lastHand.cards.length);
		return { x: slot.x + slot.width / 2, y: slot.y - (card.selected ? SELECTED_LIFT : 0) };
	}

	function aimTargetPoint(target: DropTarget): Point | null {
		const rect = target.kind === 'combo-strip' ? REGIONS.comboStrip : panelRectOf(target.combatantIndex);
		return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
	}

	function panelRectOf(combatantIndex: number): Rect | null {
		const group = panelGroups.get(combatantIndex);
		return group ? { ...group.position(), ...group.size() } : null;
	}

	/** Reports the drop target under the pointer; the screen ignores repeats. */
	function reportPointerTarget(): void {
		const pointer = stage.getRelativePointerPosition();
		pointerTargetHandler(pointer ? dropTargetAt(pointer) : null);
	}

	/** The drawn panel, or the combo strip, under a stage-space point, if any. */
	function dropTargetAt(point: Point): DropTarget | null {
		for (const combatantIndex of panelGroups.keys()) {
			if (contains(panelRectOf(combatantIndex)!, point)) return { kind: 'panel', combatantIndex };
		}
		return contains(REGIONS.comboStrip, point) ? { kind: 'combo-strip' } : null;
	}

	function renderChrome(state: ChromeState): void {
		endTurn.setEnabled(state.endTurnEnabled);
		notice.visible(state.notice !== null);
		notice.getText().text(state.notice ?? '');
		notice.x((CHROME.notice.width - notice.width()) / 2);
		chrome.batchDraw();
	}

	function renderEventLog(lines: readonly string[]): void {
		eventLog.text(lines.slice(-EVENT_LOG_VISIBLE_LINES).join('\n'));
		chrome.batchDraw();
	}

	function onEndTurn(handler: () => void): void {
		endTurnHandler = handler;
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

	function onPointerTarget(handler: (target: DropTarget | null) => void): void {
		pointerTargetHandler = handler;
	}

	function renderEndBanner(banner: EndBanner | null): void {
		bannerLayer.visible(banner !== null);
		bannerTitle.text(banner?.title ?? '');
		bannerDetail.text(banner?.detail ?? '');
		bannerLayer.batchDraw();
	}

	function onLeave(handler: () => void): void {
		leaveHandler = handler;
	}

	function onReturnToLobby(handler: () => void): void {
		returnHandler = handler;
	}
	// Konva holds back stage pointer events mid-drag; the dragged card reports then.
	stage.on('mousemove touchmove', reportPointerTarget);
	// Nothing hovers once the pointer leaves or a finger lifts.
	stage.on('mouseleave touchend', () => pointerTargetHandler(null));

	return { renderTurn, renderTurnTracker, renderPanels, showFloat, renderCenterPlay, renderComboStrip, renderHand, onClick, onHandInput, renderChrome, renderEventLog, onEndTurn, renderAimLine, onPointerTarget, renderEndBanner, onLeave, onReturnToLobby };
}

/** A stage-space point, in logical pixels. */
interface Point {
	x: number;
	y: number;
}

function contains(rect: Rect, point: Point): boolean {
	return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
}

interface EndTurnNode {
	group: Konva.Group;
	setEnabled(enabled: boolean): void;
	/** Whether the pointer rests on it, so it owns the container's cursor. */
	isHovered(): boolean;
}

/**
 * The end-turn control, built once and restyled in place so its pointer
 * handlers survive redraws. Clicks always report; the screen decides whether
 * they count.
 */
function endTurnNode(container: HTMLDivElement, click: () => void): EndTurnNode {
	const { x, y, width, height } = CHROME.endTurn;
	const group = new Konva.Group({ x, y, width, height });
	const button = new Konva.Rect({ width, height, cornerRadius: 8, stroke: GOLD, strokeWidth: 2 });
	group.add(
		button,
		new Konva.Text({ width, height, text: 'End Turn', fontFamily: FONT, fontSize: 20, fontStyle: 'bold', fill: TEXT, align: 'center', verticalAlign: 'middle', listening: false })
	);
	let enabled = false;
	let hovered = false;
	const restyle = (): void => {
		group.opacity(enabled ? 1 : DISABLED_OPACITY);
		button.fill(enabled ? (hovered ? ROW_HOVER_FILL : ROW_FILL) : ROW_DISABLED_FILL);
		if (hovered) container.style.cursor = enabled ? 'pointer' : '';
	};
	const hover = (next: boolean): void => {
		hovered = next;
		if (!hovered) container.style.cursor = '';
		restyle();
		group.getLayer()?.batchDraw();
	};
	group.on('click tap', click);
	group.on('mouseenter', () => hover(true));
	group.on('mouseleave', () => hover(false));
	restyle();
	return {
		group,
		setEnabled(next) {
			enabled = next;
			restyle();
		},
		isHovered: () => hovered
	};
}

/** A plain always-enabled button, built once so its handlers survive redraws. */
function buttonNode(container: HTMLDivElement, rect: Rect, label: string, fontSize: number, click: () => void): Konva.Group {
	const group = new Konva.Group({ ...rect });
	const button = new Konva.Rect({ width: rect.width, height: rect.height, cornerRadius: 8, fill: ROW_FILL, stroke: GOLD, strokeWidth: 2 });
	group.add(
		button,
		new Konva.Text({ width: rect.width, height: rect.height, text: label, fontFamily: FONT, fontSize, fontStyle: 'bold', fill: TEXT, align: 'center', verticalAlign: 'middle', listening: false })
	);
	group.on('click tap', click);
	group.on('mouseenter', () => { button.fill(ROW_HOVER_FILL); container.style.cursor = 'pointer'; group.getLayer()?.batchDraw(); });
	group.on('mouseleave', () => { button.fill(ROW_FILL); container.style.cursor = ''; group.getLayer()?.batchDraw(); });
	return group;
}

/** The values a panel's HP bar shows. */
interface PanelBars {
	hp: number;
	maxHp: number;
}

function panelBars(panel: CombatantPanel): PanelBars {
	return { hp: panel.hp, maxHp: panel.maxHp };
}

/** A bar's fill width for `value` out of `max`, clamped to a bar `width` wide. */
function barFillWidth(width: number, value: number, max: number): number {
	return max > 0 ? width * Math.min(1, Math.max(0, value / max)) : 0;
}

/** A bar fill as drawn, and the width it should end at. */
interface BarFill {
	fill: Konva.Rect;
	width: number;
}

/**
 * A combatant's panel: its class medallion over the top-left corner, the seat
 * name with the class name beneath, HP and block over a full-width HP bar,
 * energy as pips under the class's energy name, statuses, its class trait
 * and the pile counts. Hovering the statuses shows the tooltip of any that
 * has one (Vulnerable's bonus). The HP fill draws at the `previous` value, if any, for the caller
 * to tween to its current width; with none it draws at its current width.
 */
function panelNode(panel: CombatantPanel, slotCount: number, previous: PanelBars | undefined, medallions: MedallionNodes, tooltip: CardTooltip): { group: Konva.Group; fills: BarFill[] } {
	const rect = panelRect(panel.region, slotCount);
	const group = new Konva.Group({ name: 'panel', x: rect.x, y: rect.y, width: rect.width, height: rect.height });
	group.setAttr('combatantIndex', panel.index);
	group.setAttr('restX', rect.x);
	const text = (config: Konva.TextConfig): Konva.Text => new Konva.Text({ fontFamily: FONT, fill: TEXT, fontSize: 16, x: 12, width: rect.width - 24, ...config });
	const statuses = panel.statuses.map(status => status.label).join(', ');
	const statusTooltip = panel.statuses.flatMap(status => (status.tooltip === undefined ? [] : [`${status.label}: ${status.tooltip}`])).join('\n');
	const statusText = text({ y: 118, text: statuses === '' ? '' : `Status: ${statuses}`, fontSize: 12, fill: MUTED, wrap: 'none', ellipsis: true });
	if (statusTooltip !== '') {
		statusText.on('mouseenter', () => tooltip.show(statusTooltip, { x: rect.x + statusText.x(), y: rect.y + statusText.y(), width: statusText.width(), height: statusText.height() }));
		statusText.on('mouseleave', () => tooltip.hide());
	}

	group.add(
		new Konva.Rect({
			width: rect.width, height: rect.height, cornerRadius: 8,
			fill: PANEL_FILL,
			stroke: panel.isOwn ? GOLD : STROKE, strokeWidth: panel.isOwn ? 3 : 1
		}),
		medallions(panel, MEDALLION.x, MEDALLION.y, MEDALLION.size),
		text({ x: TITLE_X, width: rect.width - TITLE_X - 12, y: 10, text: `${panel.name}${panel.isOwn ? ' (you)' : ''}`, fontSize: 18, fontStyle: 'bold', wrap: 'none', ellipsis: true }),
		text({ x: TITLE_X, width: rect.width - TITLE_X - 12, y: 31, text: panel.className, fontSize: 13, fontStyle: 'italic', fill: GOLD, wrap: 'none', ellipsis: true }),
		text({ y: 56, text: `HP ${panel.hp}/${panel.maxHp}`, fontSize: 14 }),
		text({ y: 56, text: `Block ${panel.block}`, fontSize: 14, align: 'right' }),
		statusText,
		text({ y: rect.height - 20, text: `deck ${panel.deckCount} · discard ${panel.discardCount}`, fontSize: 12, fill: MUTED, align: 'right' }),
		// The trait's name, left of the pile counts; a fired one-shot trait dims and says so.
		text({
			y: rect.height - 20, width: (rect.width - 24) * 0.55, text: panel.trait ? `${panel.trait.name}${panel.trait.spent ? ' (spent)' : ''}` : '',
			fontSize: 12, fontStyle: 'bold', fill: panel.trait?.spent ? MUTED : GOLD, opacity: panel.trait?.spent ? 0.6 : 1, wrap: 'none', ellipsis: true
		})
	);
	// Sized to its text, so the pips start right after the energy name.
	const energyLabel = new Konva.Text({ x: 12, y: 92, text: panel.energyName, fontFamily: FONT, fill: TEXT, fontSize: 14 });
	group.add(energyLabel);
	const pipsX = 12 + energyLabel.width() + PIP.gap + PIP.radius;
	for (let i = 0; i < panel.maxEnergy; i++) {
		group.add(new Konva.Circle({ x: pipsX + i * PIP.spacing, y: PIP.y, radius: PIP.radius, fill: i < panel.energy ? PIP.fill : BAR.track, stroke: PIP.stroke, strokeWidth: 1, listening: false }));
	}
	const barWidth = rect.width - 2 * BAR.x;
	const from = previous ?? panelBars(panel);
	const fills = [barNode(group, barWidth, BAR.hp, barFillWidth(barWidth, from.hp, from.maxHp), barFillWidth(barWidth, panel.hp, panel.maxHp))];
	return { group, fills };
}

/** Adds a bar's track and fill to a panel, the fill drawn at `fromWidth`. */
function barNode(group: Konva.Group, barWidth: number, colour: string, fromWidth: number, width: number): BarFill {
	const fill = new Konva.Rect({ x: BAR.x, y: BAR.y, width: fromWidth, height: BAR.height, cornerRadius: 3, fill: colour, listening: false });
	group.add(new Konva.Rect({ x: BAR.x, y: BAR.y, width: barWidth, height: BAR.height, cornerRadius: 3, fill: BAR.track, listening: false }), fill);
	return { fill, width };
}

/** What a class medallion draws from: a combatant panel, or a turn tracker row. */
type Medallion = Pick<CombatantPanel, 'smallImageUrl' | 'placeholder'>;

/** Builds a class medallion at a position and diameter. */
type MedallionNodes = (medallion: Medallion, x: number, y: number, size: number) => Konva.Group;

/**
 * Class medallions: a round small image, or the class placeholder (a tinted
 * circle with its initials). The placeholder draws first; a served image
 * replaces it once loaded, and a failed load leaves it in place, so the swap
 * happens exactly once. Loads are shared per URL, so redraws never reload.
 */
function createMedallionNodes(): MedallionNodes {
	const loads = new Map<string, Promise<HTMLImageElement | null>>();

	function load(url: string): Promise<HTMLImageElement | null> {
		let pending = loads.get(url);
		if (!pending) {
			pending = new Promise(resolve => {
				const image = new Image();
				image.onload = () => resolve(image);
				image.onerror = () => resolve(null);
				image.src = url;
			});
			loads.set(url, pending);
		}
		return pending;
	}

	return (medallion, x, y, size) => {
		const radius = size / 2;
		const group = new Konva.Group({ x, y, listening: false });
		group.add(
			new Konva.Circle({ x: radius, y: radius, radius, fill: medallion.placeholder.tint, stroke: MEDALLION.stroke, strokeWidth: 2 }),
			new Konva.Text({ width: size, height: size, text: medallion.placeholder.initials, fontFamily: FONT, fontSize: size * 0.36, fontStyle: 'bold', fill: 'rgba(255, 255, 255, 0.75)', align: 'center', verticalAlign: 'middle' })
		);
		if (medallion.smallImageUrl === null) return group;
		void load(medallion.smallImageUrl).then(image => {
			// The panel or tracker may have been redrawn (and this node destroyed) meanwhile.
			const layer = group.getLayer();
			if (!image || !layer) return;
			const clipped = new Konva.Group({ clipFunc: context => { context.arc(radius, radius, radius, 0, Math.PI * 2, false); } });
			clipped.add(new Konva.Image({ image, width: size, height: size }));
			group.destroyChildren();
			group.add(clipped, new Konva.Circle({ x: radius, y: radius, radius, stroke: MEDALLION.stroke, strokeWidth: 2 }));
			layer.batchDraw();
		});
		return group;
	};
}

/**
 * One turn tracker row: the class medallion with the initiative total beside
 * it. Active wears a gold ring on a faint gold row; done dims; dead greys the
 * medallion under a veil and strikes the row through.
 */
function trackerRowNode(entry: TurnOrderEntry, y: number, medallions: MedallionNodes): Konva.Group {
	const { medallion: size, ringGap } = TURN_TRACKER;
	const height = TRACKER_ROW_HEIGHT;
	const group = new Konva.Group({
		x: TRACKER.x, y, width: TRACKER.width, height,
		opacity: entry.state === 'done' ? TURN_TRACKER.doneOpacity : entry.state === 'dead' ? TURN_TRACKER.deadOpacity : 1
	});
	const medallionX = 6;
	const medallionY = (height - size) / 2;
	const radius = size / 2;
	group.add(
		// The row's hit area, so the tooltip shows over the whole row.
		new Konva.Rect({ width: TRACKER.width, height, cornerRadius: 6, fill: entry.state === 'active' ? TURN_TRACKER.activeFill : 'rgba(0, 0, 0, 0)' }),
		medallions(entry, medallionX, medallionY, size),
		new Konva.Text({
			x: medallionX + size + 4, y: 0, width: TRACKER.width - medallionX - size - 8, height, text: `${entry.total}`,
			fontFamily: FONT, fontSize: 18, fontStyle: 'bold', fill: entry.state === 'dead' ? MUTED : entry.state === 'active' ? GOLD : TEXT,
			align: 'center', verticalAlign: 'middle', wrap: 'none', listening: false
		})
	);
	if (entry.state === 'active') {
		group.add(new Konva.Circle({ x: medallionX + radius, y: medallionY + radius, radius: radius + ringGap, stroke: GOLD, strokeWidth: 3, listening: false }));
	}
	if (entry.state === 'dead') {
		group.add(
			new Konva.Circle({ x: medallionX + radius, y: medallionY + radius, radius, fill: TURN_TRACKER.deadVeil, listening: false }),
			new Konva.Line({ points: [2, height / 2, TRACKER.width - 2, height / 2], stroke: TURN_TRACKER.strike, strokeWidth: 2, listening: false })
		);
	}
	return group;
}

/** The tracker's hover tooltip, hidden until a row is hovered: its pointer rests on the row's right edge. */
function trackerTooltipNode(): Konva.Label {
	const label = new Konva.Label({ visible: false, listening: false });
	label.add(
		new Konva.Tag({ fill: PANEL_FILL, stroke: GOLD, strokeWidth: 1, cornerRadius: 4, pointerDirection: 'left', pointerWidth: 10, pointerHeight: 6 }),
		new Konva.Text({ text: '', padding: 7, fontFamily: FONT, fontSize: 13, fill: TEXT, wrap: 'none' })
	);
	return label;
}

/** Shows and hides the card hover tooltip; `show` takes the card's rules text and its stage-space rect. */
interface CardTooltip {
	show(text: string, anchor: Rect): void;
	hide(): void;
}

/** The card hover tooltip, hidden until a card is hovered: rules text wrapped on a gold-edged panel. */
function cardTooltipNode(): Konva.Label {
	const label = new Konva.Label({ visible: false, listening: false });
	label.add(
		new Konva.Tag({ fill: PANEL_FILL, stroke: GOLD, strokeWidth: 1, cornerRadius: 4 }),
		new Konva.Text({ text: '', width: CARD_TOOLTIP.width, padding: CARD_TOOLTIP.padding, fontFamily: FONT, fontSize: CARD_TOOLTIP.fontSize, lineHeight: CARD_TOOLTIP.lineHeight, fill: TEXT, wrap: 'word' })
	);
	return label;
}

/**
 * A combatant's last played card: its name above the card's art and name, or
 * a dashed placeholder under the name until it plays a card. Hovering a played
 * card shows its rules text.
 */
function centerPlaySlotNode(slot: CenterPlaySlot, rect: Rect, cardArt: CardArtNodes, tooltip: CardTooltip): Konva.Group {
	const group = new Konva.Group({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, listening: slot.kind === 'played' });
	const text = (config: Konva.TextConfig): Konva.Text => new Konva.Text({
		fontFamily: FONT, fill: TEXT, x: 6, width: rect.width - 12, height: 18, align: 'center', wrap: 'none', ellipsis: true, ...config
	});
	const card = { x: 0, y: 24, width: rect.width, height: rect.height - 24 };
	group.add(text({ y: 2, text: slot.combatantName, fontSize: 14, fontStyle: 'bold', fill: MUTED }));
	if (slot.kind === 'empty') {
		group.add(new Konva.Rect({ ...card, cornerRadius: 8, stroke: STROKE, strokeWidth: 1, dash: [6, 4] }));
		return group;
	}
	const summaryHeight = 30;
	const artHeight = card.height - 40 - summaryHeight;
	const artWidth = Math.min(card.width - 16, artHeight * 0.625);
	const art = { x: (rect.width - artWidth) / 2, y: card.y + 8, width: artWidth, height: artHeight };
	group.add(
		new Konva.Rect({ ...card, cornerRadius: 8, fill: CARD_FILL, stroke: STROKE, strokeWidth: 1 }),
		cardArt(slot.card, art),
		text({ y: art.y + art.height + 2, text: slot.summary, fontSize: 9, fill: MUTED, height: summaryHeight, wrap: 'word' }),
		text({ y: card.y + card.height - 26, text: slot.cardName, fontSize: 13, fontStyle: 'bold' })
	);
	if (slot.badge) group.add(dieBadgeNode(slot.badge, art));
	if (slot.roll) group.add(resultDieNode(slot.roll, art));
	group.on('mouseenter', () => tooltip.show(slot.details, { x: rect.x, y: rect.y + card.y, width: card.width, height: card.height }));
	group.on('mouseleave', () => tooltip.hide());
	return group;
}

/** A staged slot tinted by its combo key. */
function comboSlotNode(slot: ComboSlotState, rect: Rect): Konva.Group {
	const group = new Konva.Group({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
	const text = (config: Konva.TextConfig): Konva.Text => new Konva.Text({
		fontFamily: FONT, fill: TEXT, x: 10, width: rect.width - 20, align: 'center', wrap: 'none', ellipsis: true, ...config
	});
	const tint = COMBO_TINTS[slot.key];
	group.add(
		new Konva.Rect({ width: rect.width, height: rect.height, cornerRadius: 6, fill: tint.fill, stroke: tint.stroke, strokeWidth: 3 }),
		text({ y: 8, text: `${slot.ownerName}: ${slot.cardName}`, fontSize: 15, fontStyle: 'bold' }),
		text({ y: 30, text: `${slot.key} · expires turn ${slot.expiryTurn}`, fontSize: 13, fill: MUTED })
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
	tooltip: CardTooltip;
}

function handCardNode(card: HandCardState, draw: HandDraw): Konva.Group {
	const rect = handCardRect(card.cardIndex, draw.cardCount);
	const group = new Konva.Group({ x: rect.x, y: rect.y - (card.selected ? SELECTED_LIFT : 0), width: rect.width, height: rect.height });
	const text = (config: Konva.TextConfig): Konva.Text => new Konva.Text({ fontFamily: FONT, fill: TEXT, x: 6, width: rect.width - 12, align: 'center', listening: false, ...config });
	const artWidth = 60;
	const art = { x: (rect.width - artWidth) / 2, y: 26, width: artWidth, height: 96 };

	group.add(
		new Konva.Rect({
			name: 'card-face', width: rect.width, height: rect.height, cornerRadius: 8,
			fill: card.hovered ? CARD_HOVER_FILL : CARD_FILL,
			stroke: card.selected ? GOLD : card.hovered ? HOVER_STROKE : STROKE, strokeWidth: card.selected ? 3 : 1
		}),
		text({ y: 6, text: card.name, fontSize: 13, fontStyle: 'bold', height: 16, ellipsis: true, wrap: 'none' }),
		draw.cardArt(card.card, art),
		text({ y: 128, text: card.summary, fontSize: 11, fill: MUTED, height: 40, ellipsis: true, wrap: 'word' }),
		rowNode(card, 'action', 172, draw)
	);
	// Only a card with a combo version has a stage row to show.
	if (card.card?.combo) group.add(rowNode(card, 'stage', 198, draw));
	if (card.badge) group.add(dieBadgeNode(card.badge, art));
	group.on('mouseenter', () => {
		// After the hover input, which may redraw the hand and hide the tooltip.
		draw.input.enter(card.cardIndex);
		draw.tooltip.show(card.disabledNote ? `${card.details}\n${card.disabledNote}` : card.details, { x: group.x(), y: group.y(), width: rect.width, height: rect.height });
	});
	group.on('mouseleave', () => {
		draw.input.leave(card.cardIndex);
		draw.tooltip.hide();
	});
	return group;
}

function rowNode(card: HandCardState, row: CardRow, y: number, draw: HandDraw): Konva.Group {
	const state = card.rows[row];
	const enabled = state.playable && !draw.inputBlocked;
	const width = HAND_ROW_WIDTH;
	const group = new Konva.Group({ x: 6, y, width, height: HAND_ROW_HEIGHT, opacity: enabled ? 1 : DISABLED_OPACITY });
	const label = row === 'action' ? `Play action (${state.cost ?? '?'})` : `Stage combo (${state.cost ?? '?'})`;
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

/** A die-shaped glyph centred on its group's origin, `radius` to its corners. */
function dieGlyphNode(glyph: DieGlyph, radius: number, fill: string): Konva.RegularPolygon {
	const { sides, rotation } = DIE_GLYPHS[glyph];
	return new Konva.RegularPolygon({ sides, rotation, radius, fill, stroke: DIE.stroke, strokeWidth: 1.5 });
}

/**
 * A Chance card's die badge over the art's top-right corner: the glyph
 * carrying the Hit number, with the die size and odds underneath.
 */
function dieBadgeNode(badge: DieBadge, art: Rect): Konva.Group {
	const radius = 15;
	const group = new Konva.Group({ x: art.x + art.width, y: art.y + 4, listening: false });
	const label = (y: number, content: string, fontSize: number, fill: string, fontStyle = 'normal'): Konva.Text => new Konva.Text({
		x: -radius - 8, y, width: 2 * radius + 16, text: content, fontFamily: FONT, fontSize, fontStyle, fill, align: 'center', wrap: 'none'
	});
	group.add(
		dieGlyphNode(badge.glyph, radius, DIE.fill),
		label(-6, `${badge.hitsOn}+`, 12, DIE.text, 'bold'),
		new Konva.Rect({ x: -radius - 2, y: radius + 1, width: 2 * radius + 4, height: 24, cornerRadius: 3, fill: DIE.captionFill }),
		label(radius + 3, `d${badge.sides}`, 10, TEXT, 'bold'),
		label(radius + 14, `${badge.odds}%`, 9, GOLD)
	);
	return group;
}

/** The roll's result die over the middle of the played card's art: the face value on a hit-green or miss-red glyph, captioned. */
function resultDieNode(roll: ResultDie, art: Rect): Konva.Group {
	const radius = 24;
	const group = new Konva.Group({ x: art.x + art.width / 2, y: art.y + art.height / 2 - 6, listening: false });
	const label = (y: number, content: string, fontSize: number, fill: string): Konva.Text => new Konva.Text({
		x: -art.width / 2, y, width: art.width, text: content, fontFamily: FONT, fontSize, fontStyle: 'bold', fill, align: 'center', wrap: 'none'
	});
	group.add(
		dieGlyphNode(roll.glyph, radius, roll.success ? DIE.hit : DIE.miss),
		label(-9, `${roll.value}`, 18, TEXT),
		new Konva.Rect({ x: -30, y: radius + 2, width: 60, height: 16, cornerRadius: 3, fill: DIE.captionFill }),
		label(radius + 5, roll.caption, 11, roll.success ? DIE.hit : DIE.miss)
	);
	return group;
}
