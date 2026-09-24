// Ticket 06: full canvas battle presentation — headless DOM component tests
// for the battle screen (targeting, end turn, event feedback, animation
// locking, art fallback). Pure view-model coverage lives in
// battle-view-model.test.ts; these tests only construct the screen.
//
// The screen is a pure presentation component over server-provided views: the
// document is injected (jsdom) so tests run under node:test, every intent
// leaves through one injected callback, and the Konva stage sits behind the
// injected stage port — a fake here, since Konva cannot render under jsdom.
// No rules resolver, no sockets, no invented battle state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createBattleScreen, type BattleScreen, type BattleStage } from '../src/client/battle-screen.js';
import type { CombatantPanel, FloatEffect, TurnState } from '../src/client/battle-view-model.js';
import type { BattleView, OwnCombatantView } from '../src/session/battle-session.js';
import type { ValidAction, Intent } from '../src/rules/types.js';
import { cards, catalog, combatant, makeView, ownHand, viewWithHand } from './battle-view-fixtures.js';

const doc = new JSDOM().window.document;

/** Records what the screen draws on the stage; `click` stands in for a stage hit. */
interface FakeStage extends BattleStage {
	turn: TurnState | null;
	panels: readonly CombatantPanel[];
	floats: FloatEffect[];
	click(combatantIndex: number | null): void;
}

function fakeStage(): FakeStage {
	let handler: (combatantIndex: number | null) => void = () => {};
	const stage: FakeStage = {
		turn: null,
		panels: [],
		floats: [],
		renderTurn: turn => { stage.turn = turn; },
		// Rendering panels redraws them from scratch, dropping any floats.
		renderPanels: panels => { stage.panels = panels; stage.floats = []; },
		showFloat: float => { stage.floats.push(float); },
		onClick: next => { handler = next; },
		click: combatantIndex => handler(combatantIndex)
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
	root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.click();
	assert.equal(screen.isTargeting(), true);
	assert.notEqual(root.querySelector('[data-role="targeting-hint"]'), null);
	stage.click(2);
	assert.deepEqual(intents, [{ kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }]);
	assert.equal(screen.isTargeting(), false);
	assert.equal(root.querySelector('[data-role="targeting-hint"]'), null);
	// Controls stay disabled until the server's answer commits.
	assert.equal(root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.disabled, true);
});

test('the screen cancels targeting when the stage is clicked away from any panel', () => {
	const { screen, root, stage, intents } = targetingSetup();
	root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.click();
	stage.click(null);
	assert.equal(screen.isTargeting(), false);
	assert.equal(root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.disabled, false);
	assert.deepEqual(intents, []);
});

test('the screen cancels targeting when a DOM overlay outside the hand is clicked', () => {
	const { screen, root, intents } = targetingSetup();
	root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.click();
	root.dispatchEvent(new doc.defaultView!.MouseEvent('click', { bubbles: true }));
	assert.equal(screen.isTargeting(), false);
	assert.deepEqual(intents, []);
});

test('the screen cancels targeting when a non-target panel is clicked on the stage', () => {
	const { screen, root, stage, intents } = targetingSetup();
	root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.click();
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
	const { screen, root, intents } = makeScreen(viewWithHand([catalog.cards[0]!.id]), [
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: [1] }
	]);
	screen.setLocked(true);
	root.querySelector<HTMLButtonElement>('[data-role="end-turn"]')!.click();
	root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.click();
	assert.deepEqual(intents, []);
	assert.equal(root.querySelector<HTMLButtonElement>('[data-role="end-turn"]')!.disabled, true);
	screen.setLocked(false);
	root.querySelector<HTMLButtonElement>('[data-role="end-turn"]')!.click();
	assert.deepEqual(intents, [{ kind: 'END_TURN' }]);
});

// --- art fallback ---

test('hand cards render authored art, degrading to the card back exactly once on a runtime load failure', () => {
	const { root } = makeScreen(viewWithHand([catalog.cards[0]!.id]));
	const cardButton = root.querySelector('button.game-card') as HTMLButtonElement;
	assert.ok(cardButton, 'hand renders the card-view seam');
	// cards.json now carries real art_family/art_tier metadata (ticket 06), so authored art renders.
	assert.equal(cardButton.dataset.art, 'authored');
	const img = cardButton.querySelector('img')!;
	img.dispatchEvent(new doc.defaultView!.Event('error'));
	// Runtime failure degrades to the card back exactly once (card-view seam).
	assert.equal(cardButton.dataset.art, 'fallback');
});
