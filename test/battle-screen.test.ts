// Ticket 06: full canvas battle presentation — headless DOM component tests
// for the battle screen (targeting, end turn, event feedback, animation
// locking, art fallback). Pure view-model coverage lives in
// battle-view-model.test.ts; these tests only construct the screen.
//
// The screen is a pure presentation component over server-provided views: the
// document is injected (jsdom) so tests run under node:test, and every intent
// leaves through one injected callback. No rules resolver, no sockets, no
// invented battle state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createBattleScreen, type BattleScreen } from '../src/client/battle-screen.js';
import type { BattleView, OwnCombatantView } from '../src/session/battle-session.js';
import type { ValidAction, Intent } from '../src/rules/types.js';
import { cards, catalog, combatant, makeView, ownHand, viewWithHand } from './battle-view-fixtures.js';

const doc = new JSDOM().window.document;

interface Harness {
	screen: BattleScreen;
	root: HTMLElement;
	intents: Intent[];
}

function makeScreen(view: BattleView, validActions: ValidAction[] = []): Harness {
	const intents: Intent[] = [];
	const screen = createBattleScreen({
		doc, cards,
		onIntent: intent => intents.push(intent)
	});
	screen.commit(view, validActions, 45_000, 0);
	return { screen, root: screen.root, intents };
}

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

test('the screen shows the targeting hint and submits the chosen target panel', () => {
	const { screen, root, intents } = targetingSetup();
	root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.click();
	assert.equal(screen.isTargeting(), true);
	assert.notEqual(root.querySelector('[data-role="targeting-hint"]'), null);
	root.querySelector('[data-combatant-id="orc"]')!.dispatchEvent(new doc.defaultView!.MouseEvent('click', { bubbles: true }));
	assert.deepEqual(intents, [{ kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }]);
	assert.equal(screen.isTargeting(), false);
	assert.equal(root.querySelector('[data-role="targeting-hint"]'), null);
	// Controls stay disabled until the server's answer commits.
	assert.equal(root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.disabled, true);
});

test('the screen cancels targeting when tapped away from any panel', () => {
	const { screen, root, intents } = targetingSetup();
	root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.click();
	root.dispatchEvent(new doc.defaultView!.MouseEvent('click', { bubbles: true }));
	assert.equal(screen.isTargeting(), false);
	assert.equal(root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.disabled, false);
	assert.deepEqual(intents, []);
});

test('the screen cancels targeting when a non-target panel is tapped', () => {
	const { screen, root, intents } = targetingSetup();
	root.querySelector<HTMLButtonElement>('[data-card-index="0"] [data-role="play"]')!.click();
	(root.querySelector('[data-combatant-id="hero"]') as HTMLElement).dispatchEvent(new doc.defaultView!.MouseEvent('click', { bubbles: true }));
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

test('the screen renders emitted log entries and floats, and clears floats on the next commit', () => {
	const { screen, root } = makeScreen(makeView(0));
	screen.showEvent({ event: { type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 7, blocked: 2 }, index: 0, batchIndex: 3 });
	assert.equal(root.querySelector('[data-role="event-log"]')!.textContent, '#3.0 DamageDealt (7)');
	const float = root.querySelector('[data-combatant-id="hero"] [data-role="float"]')!;
	assert.equal(float.textContent, '-5');
	assert.equal(float.className, 'float damage');
	screen.commit(makeView(0), [], null, 0);
	assert.equal(root.querySelector('[data-role="float"]'), null);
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
