// Ticket 06: full canvas battle presentation — headless component tests
// for the battle screen (hand input, targeting, end turn, event feedback,
// animation locking). Pure view-model coverage lives in
// battle-view-model.test.ts and card art loading in card-image.test.ts; these
// tests only construct the screen.
//
// The screen is a pure presentation component over server-provided views that
// owns no DOM: everything it shows goes through the injected stage port — a
// fake here, since Konva cannot render under node — and every intent leaves
// through one injected callback.
// No rules resolver, no sockets, no invented battle state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBattleScreen, type AimLine, type BattleScreen, type BattleStage, type ChromeState, type EndBanner, type HandBlock, type HandInput, NO_HAND_INPUT } from '../src/client/battle-screen.js';
import type { CenterPlaySlot, CombatantPanel, DropTarget, FloatEffect, HandCardState, ComboSlotState, TurnState, TurnTracker } from '../src/client/battle-view-model.js';
import type { BattleView, OwnCombatantView } from '../src/session/battle-session.js';
import type { PlayedEvent } from '../src/client/event-batch-animator.js';
import type { CardRow, ValidAction, Intent } from '../src/rules/types.js';
import { cards, catalog, classes, combatant, makeView, ownHand, viewWithHand } from './battle-view-fixtures.js';

/**
 * Records what the screen draws on the stage; `click`, `play`, `enter`,
 * `leave`, `dragStart`, `drop` and `hover` stand in for stage hits on a panel
 * or elsewhere, a hand row, pointer movement over a hand card, dragging one,
 * and pointer movement over the drop targets.
 */
interface FakeStage extends BattleStage {
	turn: TurnState | null;
	tracker: TurnTracker | null;
	panels: readonly CombatantPanel[];
	floats: FloatEffect[];
	comboSlots: readonly ComboSlotState[];
	centerPlay: readonly CenterPlaySlot[];
	/** How many times the center play area was drawn. */
	centerPlayDraws: number;
	hand: readonly HandCardState[];
	handBlock: HandBlock;
	chrome: ChromeState | null;
	eventLog: readonly string[];
	aimLine: AimLine | null;
	banner: EndBanner | null;
	click(combatantIndex: number | null): void;
	/** The Leave button and the end banner's Return to lobby button. */
	leaveBattle(): void;
	returnToLobby(): void;
	play(cardIndex: number, row: CardRow): void;
	enter(cardIndex: number): void;
	leave(cardIndex: number): void;
	dragStart(cardIndex: number): void;
	/** Drops a dragged card on a panel or the combo strip, or elsewhere for null; true when the screen took it. */
	drop(cardIndex: number, target: DropTarget | null): boolean;
	endTurn(): void;
	hover(target: DropTarget | null): void;
}

function fakeStage(): FakeStage {
	let handler: (combatantIndex: number | null) => void = () => {};
	let hand: HandInput = NO_HAND_INPUT;
	let endTurn = () => {};
	let pointerTarget: (target: DropTarget | null) => void = () => {};
	let leave = () => {};
	let returnToLobby = () => {};
	const stage: FakeStage = {
		turn: null,
		tracker: null,
		panels: [],
		floats: [],
		comboSlots: [],
		centerPlay: [],
		centerPlayDraws: 0,
		hand: [],
		handBlock: 'open',
		chrome: null,
		eventLog: [],
		aimLine: null,
		banner: null,
		renderTurn: turn => { stage.turn = turn; },
		renderTurnTracker: tracker => { stage.tracker = tracker; },
		// Rendering panels redraws them from scratch, dropping any floats.
		renderPanels: panels => { stage.panels = panels; stage.floats = []; },
		showFloat: float => { stage.floats.push(float); },
		renderComboStrip: slots => { stage.comboSlots = slots; },
		renderCenterPlay: slots => { stage.centerPlay = slots; stage.centerPlayDraws++; },
		renderHand: (cards, block) => { stage.hand = cards; stage.handBlock = block; },
		onClick: next => { handler = next; },
		onHandInput: next => { hand = next; },
		renderChrome: chrome => { stage.chrome = chrome; },
		renderEventLog: lines => { stage.eventLog = lines; },
		onEndTurn: next => { endTurn = next; },
		renderAimLine: aim => { stage.aimLine = aim; },
		onPointerTarget: next => { pointerTarget = next; },
		renderEndBanner: banner => { stage.banner = banner; },
		onLeave: next => { leave = next; },
		onReturnToLobby: next => { returnToLobby = next; },
		click: combatantIndex => handler(combatantIndex),
		leaveBattle: () => leave(),
		returnToLobby: () => returnToLobby(),
		play: (cardIndex, row) => hand.play(cardIndex, row),
		enter: cardIndex => hand.enter(cardIndex),
		leave: cardIndex => hand.leave(cardIndex),
		dragStart: cardIndex => hand.dragStart(cardIndex),
		drop: (cardIndex, target) => hand.drop(cardIndex, target),
		endTurn: () => endTurn(),
		hover: target => pointerTarget(target)
	};
	return stage;
}

interface Harness {
	screen: BattleScreen;
	stage: FakeStage;
	intents: Intent[];
	/** Leave and Return to lobby clicks the screen passed on. */
	exits: string[];
}

function makeScreen(view: BattleView, validActions: ValidAction[] = []): Harness {
	const intents: Intent[] = [];
	const exits: string[] = [];
	const stage = fakeStage();
	const screen = createBattleScreen({
		cards, classes, stage,
		onIntent: intent => intents.push(intent),
		onLeave: () => exits.push('leave'),
		onReturnToLobby: () => exits.push('return')
	});
	screen.commit(view, validActions, 45_000, 0);
	return { screen, stage, intents, exits };
}

// --- stage ---

test('a commit draws the turn header and every combatant panel on the stage', () => {
	const { stage } = makeScreen(makeView(0));
	assert.equal(stage.turn?.headerText, "Round 2 — Hero's turn (45s left)");
	assert.deepEqual(stage.panels.map(panel => [panel.id, panel.region.kind]), [['hero', 'own-cluster'], ['goblin', 'enemy-row']]);
});

test('the turn header ticks on the stage between commits', () => {
	const { screen, stage } = makeScreen(makeView(0));
	screen.updateTurnTime(9_000);
	assert.equal(stage.turn?.headerText, "Round 2 — Hero's turn (9s left)");
});

test('a commit draws the combo strip on the stage, one entry per staged slot', () => {
	const card = cards.get('ember')!;
	const { stage } = makeScreen(makeView(0, {
		comboSlots: [{ cardId: card.id, ownerIndex: 1, key: 'strike', stagedTurn: 2 }]
	}));
	assert.deepEqual(stage.comboSlots, [
		{ ownerName: 'Goblin', cardName: card.name, key: 'strike', expiryTurn: 3 }
	]);
});

test('a commit draws one empty center play slot per combatant before any card is played', () => {
	const { stage } = makeScreen(makeView(0));
	assert.deepEqual(stage.centerPlay, [
		{ kind: 'empty', combatantIndex: 0, combatantName: 'Hero' },
		{ kind: 'empty', combatantIndex: 1, combatantName: 'Goblin' }
	]);
});

test('a played card shows in its combatant\'s center play slot as the event plays, and the next play replaces it', () => {
	const [first, second] = catalog.cards;
	const { screen, stage } = makeScreen(makeView(0));
	const cardPlayed = (combatantIndex: number, cardId: string) =>
		({ type: 'CardPlayed', combatantIndex, cardId, row: 'action', destination: 'discard' });
	screen.showEvent({ event: cardPlayed(1, first!.id), index: 0, batchIndex: 0 });
	assert.deepEqual(stage.centerPlay.map(slot => slot.kind === 'played' ? slot.cardId : null), [null, first!.id]);
	screen.showEvent({ event: cardPlayed(1, second!.id), index: 1, batchIndex: 0 });
	assert.deepEqual(stage.centerPlay.map(slot => slot.kind === 'played' ? slot.cardId : null), [null, second!.id]);
	// The slot persists across the next authoritative commit.
	screen.commit(makeView(0), [], null, 0);
	assert.deepEqual(stage.centerPlay.map(slot => slot.kind === 'played' ? slot.cardName : null), [null, second!.name]);
});

test('a roll shows its result die on the roller\'s center play slot as it plays, through the next commit, until the roller plays again', () => {
	const [first, second] = catalog.cards;
	const { screen, stage } = makeScreen(makeView(0));
	const cardPlayed = (cardId: string) => ({ type: 'CardPlayed', combatantIndex: 1, cardId, row: 'action', destination: 'discard' });
	const rollOf = () => stage.centerPlay.map(slot => slot.kind === 'played' ? slot.roll?.caption ?? null : null);
	screen.showEvent({ event: cardPlayed(first!.id), index: 0, batchIndex: 0 });
	screen.showEvent({ event: { type: 'DieRolled', combatantIndex: 1, cardId: first!.id, sides: 6, hitsOn: 4, value: 2, success: false }, index: 1, batchIndex: 0 });
	assert.deepEqual(rollOf(), [null, '4+ miss']);
	screen.commit(makeView(0), [], null, 0);
	assert.deepEqual(rollOf(), [null, '4+ miss']);
	screen.showEvent({ event: cardPlayed(second!.id), index: 0, batchIndex: 1 });
	assert.deepEqual(rollOf(), [null, null]);
});

test('events other than a played card leave the center play area undrawn', () => {
	const { screen, stage } = makeScreen(makeView(0));
	const draws = stage.centerPlayDraws;
	screen.showEvent({ event: { type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 7, blocked: 2, cause: 'damage' }, index: 0, batchIndex: 0 });
	assert.equal(stage.centerPlayDraws, draws);
});

// --- turn tracker ---

const trackerRows = (stage: FakeStage) => stage.tracker?.entries.map(entry => `${entry.name} ${entry.total} ${entry.state}`);

test('a commit draws the turn tracker in initiative order under its round caption', () => {
	const { stage } = makeScreen(makeView(1, {
		initiative: [{ combatantIndex: 0, roll: 15, bonus: 2, total: 17 }, { combatantIndex: 1, roll: 9, bonus: 0, total: 9 }]
	}));
	assert.equal(stage.tracker?.caption, 'Round 2');
	assert.deepEqual(trackerRows(stage), ['Hero 17 done', 'Goblin 9 active']);
	assert.equal(stage.tracker?.entries[0]!.tooltip, 'Hero — d20 15 + 2 = 17');
});

test('a played initiative roll reorders the tracker and logs the round, and the round\'s first turn start marks its actor', () => {
	const { screen, stage } = makeScreen(makeView(1));
	screen.showEvent({ event: {
		type: 'InitiativeRolled', turnNumber: 3,
		order: [{ combatantIndex: 1, roll: 16, bonus: 0, total: 16 }, { combatantIndex: 0, roll: 4, bonus: 0, total: 4 }]
	}, index: 2, batchIndex: 7 });
	assert.equal(stage.tracker?.caption, 'Round 3');
	assert.deepEqual(trackerRows(stage), ['Goblin 16 upcoming', 'Hero 4 upcoming']);
	assert.equal(stage.eventLog.at(-1), '#7.2 Round 3 — Goblin 16, Hero 4');
	// A double turn: Goblin acted last in round 2 and acts first in round 3.
	screen.showEvent({ event: { type: 'TurnStarted', turnNumber: 3, activeIndex: 1 }, index: 3, batchIndex: 7 });
	assert.deepEqual(trackerRows(stage), ['Goblin 16 active', 'Hero 4 upcoming']);
});

test('the next commit redraws the tracker from the authoritative view', () => {
	const { screen, stage } = makeScreen(makeView(0));
	screen.showEvent({ event: { type: 'ActorDied', combatantIndex: 1 }, index: 0, batchIndex: 0 });
	assert.deepEqual(trackerRows(stage), ['Hero 12 active', 'Goblin 7 dead']);
	screen.commit(makeView(1), [], null, 0);
	assert.deepEqual(trackerRows(stage), ['Hero 12 done', 'Goblin 7 active']);
});

test('a reconnecting client\'s first commit shows the current round\'s order as it stands', () => {
	const view = makeView(0, {
		turnNumber: 5, activeIndex: 2,
		initiative: [
			{ combatantIndex: 2, roll: 18, bonus: 0, total: 18 },
			{ combatantIndex: 1, roll: 11, bonus: 0, total: 11 },
			{ combatantIndex: 0, roll: 6, bonus: 4, total: 10 }
		],
		combatants: [
			combatant({ id: 'hero', name: 'Hero', team: 0 }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1, controller: 'ai', alive: false, hp: 0 }),
			combatant({ id: 'ally', name: 'Ally', team: 0 })
		]
	});
	const { stage } = makeScreen(view);
	assert.equal(stage.tracker?.caption, 'Round 5');
	assert.deepEqual(trackerRows(stage), ['Ally 18 active', 'Goblin 11 dead', 'Hero 10 upcoming']);
});

// --- hand ---

test('a commit draws the hand on the stage in hand order with names, summaries, and row costs', () => {
	const [first, second] = catalog.cards;
	const { stage } = makeScreen(viewWithHand([second!.id, first!.id]), [
		{ cardIndex: 1, availableRows: ['action'], unavailableReasons: { stage: 'row_unavailable' }, targetIndices: { action: [1], stage: [1] } }
	]);
	assert.deepEqual(stage.hand.map(card => [card.cardIndex, card.name]), [[0, second!.name], [1, first!.name]]);
	assert.notEqual(stage.hand[1]!.summary, '');
	assert.deepEqual(stage.hand[1]!.rows.action, { cost: first!.actionCost, playable: true, disabledReason: null });
	assert.equal(stage.hand[1]!.rows.stage.playable, false);
	assert.equal(stage.hand[0]!.rows.action.playable, false);
	assert.equal(stage.handBlock, 'open');
});

test('playing a single-target row on the stage submits the intent straight away', () => {
	const { screen, stage, intents } = makeScreen(viewWithHand([catalog.cards[0]!.id]), [
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [1], stage: [1] } }
	]);
	stage.play(0, 'action');
	assert.deepEqual(intents, [{ kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }]);
	assert.equal(screen.isTargeting(), false);
});

test('an unplayable row ignores clicks', () => {
	const { screen, stage, intents } = makeScreen(viewWithHand([catalog.cards[0]!.id]), [
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: { stage: 'row_unavailable' }, targetIndices: { action: [1], stage: [1] } }
	]);
	stage.play(0, 'stage');
	assert.deepEqual(intents, []);
	assert.equal(screen.isTargeting(), false);
});

test('pointer enter and leave on a hand card redraw it hovered and unhovered', () => {
	const { stage } = makeScreen(viewWithHand([catalog.cards[0]!.id, catalog.cards[1]!.id]));
	stage.enter(1);
	assert.deepEqual(stage.hand.map(card => card.hovered), [false, true]);
	// A stale leave from a card no longer hovered changes nothing.
	stage.leave(0);
	assert.deepEqual(stage.hand.map(card => card.hovered), [false, true]);
	stage.leave(1);
	assert.deepEqual(stage.hand.map(card => card.hovered), [false, false]);
});

test('a hovered hand card still unhovers when the pointer leaves it while locked', () => {
	const { screen, stage } = makeScreen(viewWithHand([catalog.cards[0]!.id]));
	stage.enter(0);
	screen.setLocked(true);
	stage.leave(0);
	assert.equal(stage.hand[0]!.hovered, false);
});

// --- targeting ---

const targetingCardIndex = () => {
	// Any card whose action targets enemies with more than one living enemy.
	const card = catalog.cards.find(c => (c.action ?? []).some(e => e.kind === 'damage'))!;
	return catalog.cards.indexOf(card);
};

function targetingSetup(): Harness {
	const cardIndex = targetingCardIndex();
	const cardId = catalog.cards[cardIndex]!.id;
	const view = makeView(0, {
		combatants: [
			{ ...ownHand([cardId]), energy: 9 } as OwnCombatantView,
			combatant({ id: 'goblin', name: 'Goblin', team: 1, controller: 'ai' }),
			combatant({ id: 'orc', name: 'Orc', team: 1, controller: 'ai' })
		]
	});
	const actions: ValidAction[] = [
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [1, 2], stage: [1, 2] } }
	];
	return makeScreen(view, actions);
}

test('the screen submits the target panel clicked on the stage', () => {
	const { screen, stage, intents } = targetingSetup();
	stage.play(0, 'action');
	assert.equal(screen.isTargeting(), true);
	stage.click(2);
	assert.deepEqual(intents, [{ kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }]);
	assert.equal(screen.isTargeting(), false);
	assert.equal(stage.chrome?.notice, null);
	// Controls stay disabled until the server's answer commits.
	assert.equal(stage.handBlock, 'targeting');
	assert.equal(stage.chrome?.endTurnEnabled, false);
});

test('the card being played is drawn selected while targeting, and hand input is blocked', () => {
	const { stage, intents } = targetingSetup();
	stage.play(0, 'action');
	assert.equal(stage.hand[0]!.selected, true);
	assert.equal(stage.handBlock, 'targeting');
	stage.play(0, 'action');
	assert.deepEqual(intents, []);
	stage.click(null);
	assert.equal(stage.hand[0]!.selected, false);
});

test('the screen cancels targeting when the stage is clicked away from any panel', () => {
	const { screen, stage, intents } = targetingSetup();
	stage.play(0, 'action');
	stage.click(null);
	assert.equal(screen.isTargeting(), false);
	assert.equal(stage.handBlock, 'open');
	assert.deepEqual(intents, []);
});

test('the screen cancels targeting when a non-target panel is clicked on the stage', () => {
	const { screen, stage, intents } = targetingSetup();
	stage.play(0, 'action');
	stage.click(0);
	assert.equal(screen.isTargeting(), false);
	assert.equal(stage.chrome?.notice, null);
	assert.deepEqual(intents, []);
});

const panel = (combatantIndex: number): DropTarget => ({ kind: 'panel', combatantIndex });
const COMBO_STRIP: DropTarget = { kind: 'combo-strip' };

// --- aim line ---

test('selecting a card with several targets draws an aim line to the first target instead of a hint', () => {
	const { stage } = targetingSetup();
	assert.equal(stage.aimLine, null);
	stage.play(0, 'action');
	assert.deepEqual(stage.aimLine, { cardIndex: 0, target: panel(1) });
	assert.equal(stage.chrome?.notice, null);
});

test('while targeting, the aim line snaps to a hovered target and falls back to the first on anything else', () => {
	const { stage } = targetingSetup();
	stage.play(0, 'action');
	stage.hover(panel(2));
	assert.deepEqual(stage.aimLine, { cardIndex: 0, target: panel(2) });
	stage.hover(panel(0));
	assert.deepEqual(stage.aimLine, { cardIndex: 0, target: panel(1) });
	stage.hover(panel(2));
	stage.hover(null);
	assert.deepEqual(stage.aimLine, { cardIndex: 0, target: panel(1) });
});

test('the aim line clears when a target is chosen or targeting is cancelled', () => {
	const { stage } = targetingSetup();
	stage.play(0, 'action');
	stage.click(2);
	assert.equal(stage.aimLine, null);
	const other = targetingSetup();
	other.stage.play(0, 'action');
	other.stage.click(null);
	assert.equal(other.stage.aimLine, null);
});

test('hovering draws no aim line while neither targeting nor dragging', () => {
	const { stage } = targetingSetup();
	stage.hover(panel(2));
	assert.equal(stage.aimLine, null);
});

test('dragging a card aims at its hovered valid drop, falls back like click targeting, and clears on drop', () => {
	const { stage } = targetingSetup();
	stage.dragStart(0);
	assert.deepEqual(stage.aimLine, { cardIndex: 0, target: panel(1) });
	stage.hover(panel(2));
	assert.deepEqual(stage.aimLine, { cardIndex: 0, target: panel(2) });
	stage.hover(panel(0));
	assert.deepEqual(stage.aimLine, { cardIndex: 0, target: panel(1) });
	stage.drop(0, null);
	assert.equal(stage.aimLine, null);
	stage.dragStart(0);
	stage.drop(0, panel(2));
	assert.equal(stage.aimLine, null);
});

test('dragging from click targeting re-aims from the dragged card', () => {
	const { stage } = makeScreen(viewWithHand([catalog.cards[0]!.id, catalog.cards[0]!.id]), [
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [1, 2], stage: [1, 2] } },
		{ cardIndex: 1, availableRows: ['action', 'stage'], unavailableReasons: {}, targetIndices: { action: [], stage: [] } }
	]);
	stage.play(0, 'action');
	stage.dragStart(1);
	assert.deepEqual(stage.aimLine, { cardIndex: 1, target: panel(0) });
	stage.hover(COMBO_STRIP);
	assert.deepEqual(stage.aimLine, { cardIndex: 1, target: COMBO_STRIP });
});

// --- drag-to-play ---

test('dropping a dragged card on a target panel submits its action row against that target', () => {
	const { stage, intents } = targetingSetup();
	stage.dragStart(0);
	assert.equal(stage.drop(0, panel(2)), true);
	assert.deepEqual(intents, [{ kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }]);
});

test('an untargeted card dropped on the own panel submits with no target, and elsewhere returns to hand', () => {
	const { stage, intents } = makeScreen(viewWithHand([catalog.cards[0]!.id]), [
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [], stage: [] } }
	]);
	stage.dragStart(0);
	assert.equal(stage.drop(0, panel(1)), false);
	assert.equal(stage.drop(0, null), false);
	assert.deepEqual(intents, []);
	stage.dragStart(0);
	assert.equal(stage.drop(0, panel(0)), true);
	assert.deepEqual(intents, [{ kind: 'PLAY_CARD', cardIndex: 0, row: 'action' }]);
});

test('a dragged card dropped on a non-target panel or empty space submits nothing', () => {
	const { stage, intents } = targetingSetup();
	stage.dragStart(0);
	assert.equal(stage.drop(0, panel(0)), false);
	assert.equal(stage.drop(0, null), false);
	assert.deepEqual(intents, []);
});

test('dropping a dragged card on the combo strip stages its stage row, and returns it when that row is unplayable', () => {
	const { stage, intents } = makeScreen(viewWithHand([catalog.cards[0]!.id, catalog.cards[0]!.id]), [
		{ cardIndex: 0, availableRows: ['action', 'stage'], unavailableReasons: {}, targetIndices: { action: [1], stage: [1] } },
		{ cardIndex: 1, availableRows: ['action'], unavailableReasons: { stage: 'insufficient_resource' }, targetIndices: { action: [1], stage: [1] } }
	]);
	stage.dragStart(1);
	assert.equal(stage.drop(1, COMBO_STRIP), false);
	assert.deepEqual(intents, []);
	stage.dragStart(0);
	assert.equal(stage.drop(0, COMBO_STRIP), true);
	assert.deepEqual(intents, [{ kind: 'PLAY_CARD', cardIndex: 0, row: 'stage' }]);
});

test('starting a drag cancels click-then-click targeting', () => {
	const { screen, stage, intents } = targetingSetup();
	stage.play(0, 'action');
	assert.equal(screen.isTargeting(), true);
	stage.dragStart(0);
	assert.equal(screen.isTargeting(), false);
	assert.equal(stage.hand[0]!.selected, false);
	assert.equal(stage.handBlock, 'open');
	assert.equal(stage.chrome?.notice, null);
	assert.deepEqual(intents, []);
});

test('drops are ignored while the presentation is animation-locked', () => {
	const { screen, stage, intents } = targetingSetup();
	screen.setLocked(true);
	stage.dragStart(0);
	assert.equal(stage.drop(0, panel(2)), false);
	assert.deepEqual(intents, []);
});

test('the stage shows who won once the battle is over, and nothing while it runs', () => {
	const { screen, stage } = makeScreen(makeView(0, { winnerTeam: 0 }));
	assert.equal(stage.chrome?.notice, 'Battle over — team 0 wins');
	screen.commit(makeView(0, { winnerTeam: -1 }), [], null, 0);
	assert.equal(stage.chrome?.notice, 'Battle over — mutual defeat');
	screen.commit(makeView(0), [], null, 0);
	assert.equal(stage.chrome?.notice, null);
});

// --- end turn ---

test('the end-turn control on the stage is enabled on your turn and submits the end-turn intent', () => {
	const { stage, intents } = makeScreen(makeView(0));
	assert.equal(stage.chrome?.endTurnEnabled, true);
	stage.endTurn();
	assert.deepEqual(intents, [{ kind: 'END_TURN' }]);
});

test('the end-turn control submits once and stays disabled until the next commit', () => {
	const { screen, stage, intents } = makeScreen(makeView(0));
	stage.endTurn();
	stage.endTurn();
	assert.deepEqual(intents, [{ kind: 'END_TURN' }]);
	assert.equal(stage.chrome?.endTurnEnabled, false);
	screen.commit(makeView(0), [], null, 0);
	assert.equal(stage.chrome?.endTurnEnabled, true);
});

test('the end-turn control is disabled and ignores clicks when the turn cannot be ended', () => {
	const { stage, intents } = makeScreen(makeView(0, { activeIndex: 1 }));
	assert.equal(stage.chrome?.endTurnEnabled, false);
	stage.endTurn();
	assert.deepEqual(intents, []);
});

// --- event feedback ---

test('the screen renders emitted log entries and stage floats, and clears floats on the next commit', () => {
	const { screen, stage } = makeScreen(makeView(0));
	screen.showEvent({ event: { type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 7, blocked: 2, cause: 'damage' }, index: 0, batchIndex: 3 });
	assert.deepEqual(stage.eventLog, ['#3.0 DamageDealt (7)']);
	assert.deepEqual(stage.floats.map(float => [float.target.index, float.tone, float.text]), [[0, 'damage', '-7']]);
	screen.commit(makeView(0), [], null, 0);
	assert.deepEqual(stage.floats, []);
});

function hit(targetIndex: number, amount: number, blocked: number, index = 0): PlayedEvent {
	return { event: { type: 'DamageDealt', sourceIndex: 1 - targetIndex, targetIndex, amount, blocked, cause: 'damage' }, index, batchIndex: 0 };
}

/** The hero at 30 HP with 4 block, against a goblin. */
function guardedHeroView(): BattleView {
	return makeView(0, { combatants: [combatant({ id: 'hero', name: 'Hero', team: 0, block: 4 }), makeView(0).combatants[1]!] });
}

function heroHpAndBlock(stage: FakeStage): [number, number] {
	const hero = stage.panels.find(panel => panel.index === 0)!;
	return [hero.hp, hero.block];
}

test('a played hit redraws its target panel with the HP and block it lost, before the next commit', () => {
	const { screen, stage } = makeScreen(guardedHeroView());
	screen.showEvent(hit(0, 5, 3));
	assert.deepEqual(heroHpAndBlock(stage), [25, 1]);
	assert.equal(stage.panels.find(panel => panel.index === 1)?.hp, 30);
});

test('a played hit still floats its damage on the redrawn panel', () => {
	const { screen, stage } = makeScreen(guardedHeroView());
	screen.showEvent(hit(0, 5, 3));
	assert.deepEqual(stage.floats.map(float => [float.target.index, float.text]), [[0, '-5']]);
});

test('a fully blocked hit lowers only the block', () => {
	const { screen, stage } = makeScreen(guardedHeroView());
	screen.showEvent(hit(0, 0, 4));
	assert.deepEqual(heroHpAndBlock(stage), [30, 0]);
	assert.deepEqual(stage.floats.map(float => float.text), ['blocked']);
});

test('several hits lower the panel cumulatively, one hit at a time', () => {
	const { screen, stage } = makeScreen(guardedHeroView());
	screen.showEvent(hit(0, 2, 4, 0));
	assert.deepEqual(heroHpAndBlock(stage), [28, 0]);
	screen.showEvent(hit(0, 6, 0, 1));
	assert.deepEqual(heroHpAndBlock(stage), [22, 0]);
});

test('a played card does not redraw the panels', () => {
	const { screen, stage } = makeScreen(makeView(0));
	const drawn = stage.panels;
	screen.showEvent({ event: { type: 'CardPlayed', combatantIndex: 1, cardId: catalog.cards[0]!.id, row: 'action', destination: 'discard' }, index: 0, batchIndex: 0 });
	assert.equal(stage.panels, drawn);
});

test('a killing hit leaves the drawn HP at 0, never below', () => {
	const { screen, stage } = makeScreen(makeView(0));
	screen.showEvent(hit(0, 45, 0));
	assert.deepEqual(heroHpAndBlock(stage), [0, 0]);
});

test('the next commit draws the authoritative panels over the hits played', () => {
	const { screen, stage } = makeScreen(guardedHeroView());
	screen.showEvent(hit(0, 5, 3));
	screen.commit(makeView(0, { combatants: [combatant({ id: 'hero', name: 'Hero', team: 0, hp: 27, block: 2 }), makeView(0).combatants[1]!] }), [], null, 0);
	assert.deepEqual(heroHpAndBlock(stage), [27, 2]);
});

test('the event log on the stage keeps only the 50 most recent entries', () => {
	const { screen, stage } = makeScreen(makeView(0));
	for (let index = 0; index < 52; index++) {
		screen.showEvent({ event: { type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 1, blocked: 0, cause: 'damage' }, index, batchIndex: 0 });
	}
	assert.equal(stage.eventLog.length, 50);
	assert.equal(stage.eventLog[0], '#0.2 DamageDealt (1)');
	assert.equal(stage.eventLog[49], '#0.51 DamageDealt (1)');
});

// --- animation locking ---

test('the hand draws locked and every input is ignored while the presentation is animation-locked', () => {
	const { screen, stage, intents } = makeScreen(viewWithHand([catalog.cards[0]!.id]), [
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [1], stage: [1] } }
	]);
	screen.setLocked(true);
	assert.equal(stage.handBlock, 'locked');
	assert.equal(stage.chrome?.endTurnEnabled, false);
	stage.endTurn();
	stage.play(0, 'action');
	stage.enter(0);
	assert.deepEqual(intents, []);
	assert.equal(stage.hand[0]!.hovered, false);
	screen.setLocked(false);
	assert.equal(stage.handBlock, 'open');
	assert.equal(stage.chrome?.endTurnEnabled, true);
	stage.endTurn();
	assert.deepEqual(intents, [{ kind: 'END_TURN' }]);
});

// --- battle end, leave, and a new battle ---

test('the end banner covers the board, locks every input, and Return to lobby passes on', () => {
	const { screen, stage, intents, exits } = targetingSetup();
	screen.showEndBanner({ title: 'Victory', detail: '7 turns' });
	assert.deepEqual(stage.banner, { title: 'Victory', detail: '7 turns' });
	assert.equal(stage.handBlock, 'locked');
	assert.equal(stage.chrome?.endTurnEnabled, false);
	stage.play(0, 'action');
	stage.endTurn();
	assert.equal(stage.drop(0, { kind: 'panel', combatantIndex: 1 }), false);
	assert.deepEqual(intents, []);
	// A commit arriving under the banner keeps input locked.
	screen.setLocked(false);
	assert.equal(stage.handBlock, 'locked');
	stage.returnToLobby();
	assert.deepEqual(exits, ['return']);
});

test('the Leave button passes on to the caller, which confirms it', () => {
	const { stage, exits } = makeScreen(makeView(0));
	stage.leaveBattle();
	assert.deepEqual(exits, ['leave']);
});

test('reset clears the previous battle: event log, center play, aim, and banner', () => {
	const { screen, stage } = makeScreen(makeView(0));
	screen.showEvent({ event: { type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 7, blocked: 2, cause: 'damage' }, index: 0, batchIndex: 0 });
	screen.showEndBanner({ title: 'Defeat', detail: '3 turns' });
	assert.ok(stage.eventLog.length > 0);
	screen.reset();
	assert.deepEqual(stage.eventLog, []);
	assert.deepEqual(stage.centerPlay, []);
	assert.deepEqual(stage.panels, []);
	assert.deepEqual(stage.tracker?.entries, []);
	assert.deepEqual(stage.hand, []);
	assert.equal(stage.aimLine, null);
	assert.equal(stage.banner, null);
	// The next battle's first commit takes input again.
	screen.commit(makeView(0), [], 60_000, 0);
	assert.equal(stage.handBlock, 'open');
});
