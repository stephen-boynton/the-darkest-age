// Ticket 06: full canvas battle presentation — headless DOM component tests
// for the battle screen (hand input, targeting, end turn, event feedback,
// animation locking). Pure view-model coverage lives in
// battle-view-model.test.ts and card art loading in card-image.test.ts; these
// tests only construct the screen.
//
// The screen is a pure presentation component over server-provided views: the
// document is injected (jsdom) so tests run under node:test, every intent
// leaves through one injected callback, and the Konva stage sits behind the
// injected stage port — a fake here, since Konva cannot render under jsdom.
// No rules resolver, no sockets, no invented battle state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createBattleScreen, type BattleScreen, type BattleStage, type HandInput, NO_HAND_INPUT } from '../src/client/battle-screen.js';
import type { CenterPlaySlot, CombatantPanel, FloatEffect, HandCardState, SynergySlotState, TurnState } from '../src/client/battle-view-model.js';
import type { BattleView, OwnCombatantView } from '../src/session/battle-session.js';
import type { CardRow, ValidAction, Intent } from '../src/rules/types.js';
import { cards, catalog, combatant, makeView, ownHand, viewWithHand } from './battle-view-fixtures.js';

const doc = new JSDOM().window.document;

/**
 * Records what the screen draws on the stage; `click`, `play`, `enter` and
 * `leave` stand in for stage hits on a panel or elsewhere, a hand row, and
 * pointer movement over a hand card.
 */
interface FakeStage extends BattleStage {
	turn: TurnState | null;
	panels: readonly CombatantPanel[];
	floats: FloatEffect[];
	synergySlots: readonly SynergySlotState[];
	centerPlay: readonly CenterPlaySlot[];
	/** How many times the center play area was drawn. */
	centerPlayDraws: number;
	hand: readonly HandCardState[];
	handBlocked: boolean;
	click(combatantIndex: number | null): void;
	play(cardIndex: number, row: CardRow): void;
	enter(cardIndex: number): void;
	leave(cardIndex: number): void;
}

function fakeStage(): FakeStage {
	let handler: (combatantIndex: number | null) => void = () => {};
	let hand: HandInput = NO_HAND_INPUT;
	const stage: FakeStage = {
		turn: null,
		panels: [],
		floats: [],
		synergySlots: [],
		centerPlay: [],
		centerPlayDraws: 0,
		hand: [],
		handBlocked: false,
		renderTurn: turn => { stage.turn = turn; },
		// Rendering panels redraws them from scratch, dropping any floats.
		renderPanels: panels => { stage.panels = panels; stage.floats = []; },
		showFloat: float => { stage.floats.push(float); },
		renderSynergyStrip: slots => { stage.synergySlots = slots; },
		renderCenterPlay: slots => { stage.centerPlay = slots; stage.centerPlayDraws++; },
		renderHand: (cards, inputBlocked) => { stage.hand = cards; stage.handBlocked = inputBlocked; },
		onClick: next => { handler = next; },
		onHandInput: next => { hand = next; },
		click: combatantIndex => handler(combatantIndex),
		play: (cardIndex, row) => hand.play(cardIndex, row),
		enter: cardIndex => hand.enter(cardIndex),
		leave: cardIndex => hand.leave(cardIndex)
	};
	return stage;
}

interface Harness {
	screen: BattleScreen;
	root: HTMLElement;
	stage: FakeStage;
	intents: Intent[];
}

function makeScreen(view: BattleView, validActions: ValidAction[] = []): Harness {
	const intents: Intent[] = [];
	const stage = fakeStage();
	const screen = createBattleScreen({
		doc, cards, stage,
		onIntent: intent => intents.push(intent)
	});
	screen.commit(view, validActions, 45_000, 0);
	return { screen, root: screen.root, stage, intents };
}

// --- stage ---

test('a commit draws the turn header and every combatant panel on the stage', () => {
	const { stage } = makeScreen(makeView(0));
	assert.equal(stage.turn?.headerText, "Turn 2 — Hero's turn (45s left)");
	assert.deepEqual(stage.panels.map(panel => [panel.id, panel.region.kind]), [['hero', 'own-cluster'], ['goblin', 'enemy-row']]);
});

test('the turn header ticks on the stage between commits', () => {
	const { screen, stage } = makeScreen(makeView(0));
	screen.updateTurnTime(9_000);
	assert.equal(stage.turn?.headerText, "Turn 2 — Hero's turn (9s left)");
});

test('a commit draws the synergy strip on the stage, staged and empty slots alike', () => {
	const card = cards.get('ember')!;
	const { stage } = makeScreen(makeView(0, {
		synergySlots: [null, { cardId: card.id, ownerIndex: 1, colour: 'blue', stagedTurn: 2 }]
	}));
	assert.deepEqual(stage.synergySlots, [
		{ kind: 'empty' },
		{ kind: 'staged', ownerName: 'Goblin', cardName: card.name, colour: 'blue', expiryTurn: 3 }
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

test('events other than a played card leave the center play area undrawn', () => {
	const { screen, stage } = makeScreen(makeView(0));
	const draws = stage.centerPlayDraws;
	screen.showEvent({ event: { type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 7, blocked: 2 }, index: 0, batchIndex: 0 });
	assert.equal(stage.centerPlayDraws, draws);
});

// --- hand ---

test('a commit draws the hand on the stage in hand order with names, summaries, and row costs', () => {
	const [first, second] = catalog.cards;
	const { stage } = makeScreen(viewWithHand([second!.id, first!.id]), [
		{ cardIndex: 1, availableRows: ['action'], unavailableReasons: { synergy: 'row_unavailable' }, targetIndices: [1] }
	]);
	assert.deepEqual(stage.hand.map(card => [card.cardIndex, card.name]), [[0, second!.name], [1, first!.name]]);
	assert.notEqual(stage.hand[1]!.summary, '');
	assert.deepEqual(stage.hand[1]!.rows.action, { cost: first!.actionCost, playable: true, disabledReason: null });
	assert.equal(stage.hand[1]!.rows.synergy.playable, false);
	assert.equal(stage.hand[0]!.rows.action.playable, false);
	assert.equal(stage.handBlocked, false);
});

test('playing a single-target row on the stage submits the intent straight away', () => {
	const { screen, stage, intents } = makeScreen(viewWithHand([catalog.cards[0]!.id]), [
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: [1] }
	]);
	stage.play(0, 'action');
	assert.deepEqual(intents, [{ kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }]);
	assert.equal(screen.isTargeting(), false);
});

test('an unplayable row ignores clicks', () => {
	const { screen, stage, intents } = makeScreen(viewWithHand([catalog.cards[0]!.id]), [
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: { synergy: 'row_unavailable' }, targetIndices: [1] }
	]);
	stage.play(0, 'synergy');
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
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: [1, 2] }
	];
	return makeScreen(view, actions);
}

test('the screen shows the targeting hint and submits the target panel clicked on the stage', () => {
	const { screen, root, stage, intents } = targetingSetup();
	stage.play(0, 'action');
	assert.equal(screen.isTargeting(), true);
	assert.notEqual(root.querySelector('[data-role="targeting-hint"]'), null);
	stage.click(2);
	assert.deepEqual(intents, [{ kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }]);
	assert.equal(screen.isTargeting(), false);
	assert.equal(root.querySelector('[data-role="targeting-hint"]'), null);
	// Controls stay disabled until the server's answer commits.
	assert.equal(stage.handBlocked, true);
});

test('the card being played is drawn selected while targeting, and hand input is blocked', () => {
	const { stage, intents } = targetingSetup();
	stage.play(0, 'action');
	assert.equal(stage.hand[0]!.selected, true);
	assert.equal(stage.handBlocked, true);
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
	assert.equal(stage.handBlocked, false);
	assert.deepEqual(intents, []);
});

test('the screen cancels targeting when a DOM overlay outside the hand is clicked', () => {
	const { screen, root, stage, intents } = targetingSetup();
	stage.play(0, 'action');
	root.dispatchEvent(new doc.defaultView!.MouseEvent('click', { bubbles: true }));
	assert.equal(screen.isTargeting(), false);
	assert.deepEqual(intents, []);
});

test('the screen cancels targeting when a non-target panel is clicked on the stage', () => {
	const { screen, root, stage, intents } = targetingSetup();
	stage.play(0, 'action');
	stage.click(0);
	assert.equal(screen.isTargeting(), false);
	assert.equal(root.querySelector('[data-role="targeting-hint"]'), null);
	assert.deepEqual(intents, []);
});

// --- end turn ---

test('end-turn control submits the authoritative end-turn intent', () => {
	const { root, intents } = makeScreen(makeView(0));
	root.querySelector<HTMLButtonElement>('[data-role="end-turn"]')!.click();
	assert.deepEqual(intents, [{ kind: 'END_TURN' }]);
});

// --- event feedback ---

test('the screen renders emitted log entries and stage floats, and clears floats on the next commit', () => {
	const { screen, root, stage } = makeScreen(makeView(0));
	screen.showEvent({ event: { type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 7, blocked: 2 }, index: 0, batchIndex: 3 });
	assert.equal(root.querySelector('[data-role="event-log"]')!.textContent, '#3.0 DamageDealt (7)');
	assert.deepEqual(stage.floats.map(float => [float.target.index, float.tone, float.text]), [[0, 'damage', '-5']]);
	screen.commit(makeView(0), [], null, 0);
	assert.deepEqual(stage.floats, []);
});

// --- animation locking ---

test('input is ignored while the presentation is animation-locked', () => {
	const { screen, root, stage, intents } = makeScreen(viewWithHand([catalog.cards[0]!.id]), [
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: [1] }
	]);
	screen.setLocked(true);
	root.querySelector<HTMLButtonElement>('[data-role="end-turn"]')!.click();
	stage.play(0, 'action');
	assert.deepEqual(intents, []);
	assert.equal(root.querySelector<HTMLButtonElement>('[data-role="end-turn"]')!.disabled, true);
	assert.equal(stage.handBlocked, true);
	screen.setLocked(false);
	assert.equal(stage.handBlocked, false);
	root.querySelector<HTMLButtonElement>('[data-role="end-turn"]')!.click();
	assert.deepEqual(intents, [{ kind: 'END_TURN' }]);
});
