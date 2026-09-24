// Ticket 06: full canvas battle presentation — headless DOM component tests
// for the battle screen (turn header, combatant panels, synergy strip, hand,
// targeting, end turn, event feedback, animation locking, art fallback).
//
// The screen is a pure presentation component over server-provided views: the
// document is injected (jsdom) so tests run under node:test, and every intent
// leaves through one injected callback. No rules resolver, no sockets, no
// invented battle state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { loadContentCatalog } from '../src/content/catalog.js';
import { createBattleScreen, type BattleScreen } from '../src/client/battle-screen.js';
import { chooseTarget, computeBattleViewModel, computeCombatantPanels, computeHandCards, computeSynergySlots, computeTurnState, computeVisualEffects, NO_HAND_INTERACTION, NO_LAST_PLAYED_CARDS, NOT_TARGETING, recordLastPlayedCard, selectCardToPlay, setHoveredCard, setSelectedCard, type HandInteraction, type VisualEffectRequest } from '../src/client/battle-view-model.js';
import type { BattleView, PublicCombatantView, OwnCombatantView } from '../src/session/battle-session.js';
import type { ValidAction, Intent } from '../src/rules/types.js';
import type { PlayedEvent } from '../src/client/event-batch-animator.js';

const doc = new JSDOM().window.document;
const catalog = loadContentCatalog();
const cards = new Map(catalog.cards.map(card => [card.id, card]));

function combatant(overrides: Partial<PublicCombatantView> & { id: string; name: string }): PublicCombatantView {
	return {
		team: 0, controller: 'human', alive: true,
		hp: 30, maxHp: 30, energy: 3, maxEnergy: 3, block: 0,
		hand: null, deckCount: 10, handCount: 5, discard: [], exhaust: [],
		statuses: {}, defended: false,
		...overrides
	} as PublicCombatantView;
}

function makeView(seat: number, overrides: Partial<BattleView> = {}): BattleView {
	return {
		phase: 'MAIN', turnNumber: 2, activeIndex: seat, winnerTeam: null,
		synergySlots: [null, null],
		combatants: [
			combatant({ id: 'hero', name: 'Hero', team: 0, controller: 'human' }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1, controller: 'ai' })
		],
		...overrides
	};
}

function ownHand(handIds: string[]): OwnCombatantView {
	const view = makeView(0);
	return { ...view.combatants[0]!, hand: handIds } as OwnCombatantView;
}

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

// --- turn header ---

test('turn state carries turn number, active combatant name, and remaining turn time', () => {
	const turn = computeTurnState(makeView(0), 0, 45_000);
	assert.equal(turn.turnNumber, 2);
	assert.equal(turn.activeName, 'Hero');
	assert.equal(turn.secondsRemaining, 45);
	assert.equal(turn.headerText, 'Turn 2 — Hero\'s turn (45s left)');
});

test('turn state rounds remaining time up and omits it when unknown', () => {
	assert.equal(computeTurnState(makeView(0), 0, 44_001).secondsRemaining, 45);
	const untimed = computeTurnState(makeView(0), 0, null);
	assert.equal(untimed.secondsRemaining, null);
	assert.equal(untimed.headerText, 'Turn 2 — Hero\'s turn');
});

test('turn state names an unknown active combatant when the active index is out of range', () => {
	const turn = computeTurnState(makeView(0, { activeIndex: 5 }), 0, null);
	assert.equal(turn.activeName, 'unknown');
	assert.equal(turn.headerText, 'Turn 2 — unknown\'s turn');
});

// --- combatant panels ---

test('combatant panels carry name, hp, block, energy, statuses, and deck/discard counts', () => {
	const view = makeView(0, {
		combatants: [
			combatant({ id: 'hero', name: 'Hero', hp: 22, block: 4, energy: 2, deckCount: 7, discard: ['a', 'b'], statuses: { poison: { amount: 3, duration: 2, activated: false } } }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1, hp: 15, deckCount: 8, discard: ['x'] })
		]
	});
	const [hero, goblin] = computeCombatantPanels(view, 0);
	assert.deepEqual(hero, {
		index: 0, id: 'hero', name: 'Hero', isOwn: true,
		hp: 22, maxHp: 30, block: 4, energy: 2, maxEnergy: 3,
		statuses: [{ name: 'poison', amount: 3 }],
		deckCount: 7, discardCount: 2,
		region: { kind: 'own-cluster', slot: 0 }
	});
	assert.equal(goblin!.hp, 15);
	assert.equal(goblin!.deckCount, 8);
	assert.equal(goblin!.discardCount, 1);
	assert.deepEqual(goblin!.statuses, []);
});

test('the local seat is distinguished from every other combatant', () => {
	const [hero, goblin] = computeCombatantPanels(makeView(0), 0);
	assert.equal(hero!.isOwn, true);
	assert.equal(goblin!.isOwn, false);
	const [heroFromSeat1, goblinFromSeat1] = computeCombatantPanels(makeView(1), 1);
	assert.equal(heroFromSeat1!.isOwn, false);
	assert.equal(goblinFromSeat1!.isOwn, true);
});

test('enemies fill the enemy row and the own team fills the own-status cluster, in seat order', () => {
	const view = makeView(0, {
		combatants: [
			combatant({ id: 'orc', name: 'Orc', team: 1 }),
			combatant({ id: 'hero', name: 'Hero', team: 0 }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1 }),
			combatant({ id: 'ally', name: 'Ally', team: 0 })
		]
	});
	const regions = computeCombatantPanels(view, 1).map(panel => [panel.id, panel.region]);
	assert.deepEqual(regions, [
		['orc', { kind: 'enemy-row', slot: 0 }],
		['hero', { kind: 'own-cluster', slot: 0 }],
		['goblin', { kind: 'enemy-row', slot: 1 }],
		['ally', { kind: 'own-cluster', slot: 1 }]
	]);
});

test('dead combatants get no panel and take no region slot', () => {
	const view = makeView(0, {
		combatants: [
			combatant({ id: 'hero', name: 'Hero', team: 0 }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1, alive: false }),
			combatant({ id: 'orc', name: 'Orc', team: 1 })
		]
	});
	const panels = computeCombatantPanels(view, 0);
	assert.deepEqual(panels.map(panel => panel.id), ['hero', 'orc']);
	assert.deepEqual(panels[1]!.region, { kind: 'enemy-row', slot: 0 });
});

test('a seat with no combatant sees every living combatant in the enemy row', () => {
	const panels = computeCombatantPanels(makeView(0), 5);
	assert.deepEqual(panels.map(panel => panel.region.kind), ['enemy-row', 'enemy-row']);
	assert.ok(panels.every(panel => !panel.isOwn));
});

test('the screen view-model carries the combatant panels for the committed seat', () => {
	const model = computeBattleViewModel({ view: makeView(0), turnMsRemaining: null, seat: 0, lastPlayedCards: NO_LAST_PLAYED_CARDS, cards, validActions: [], handInteraction: NO_HAND_INTERACTION });
	assert.deepEqual(model.panels, computeCombatantPanels(makeView(0), 0));
});

// --- center play area: last played card per combatant ---

function played(event: unknown, index = 0, batchIndex = 0): PlayedEvent {
	return { event, index, batchIndex };
}

function cardPlayed(combatantIndex: number, cardId: string) {
	return { type: 'CardPlayed', combatantIndex, cardId, row: 'action', destination: 'discard' };
}

test('no combatant has a last played card before any card is played', () => {
	assert.deepEqual(NO_LAST_PLAYED_CARDS, {});
});

test('a played card is recorded against its combatant', () => {
	const tracked = recordLastPlayedCard(NO_LAST_PLAYED_CARDS, played(cardPlayed(1, 'strike')));
	assert.deepEqual(tracked, { 1: 'strike' });
});

test('each combatant keeps only its most recently played card', () => {
	const tracked = [
		cardPlayed(0, 'strike'),
		cardPlayed(1, 'defend'),
		cardPlayed(0, 'bash')
	].reduce((state, event, index) => recordLastPlayedCard(state, played(event, index)), NO_LAST_PLAYED_CARDS);
	assert.deepEqual(tracked, { 0: 'bash', 1: 'defend' });
});

test('events other than a played card leave the tracked cards unchanged', () => {
	const before = recordLastPlayedCard(NO_LAST_PLAYED_CARDS, played(cardPlayed(0, 'strike')));
	for (const event of [
		{ type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 6, blocked: 0 },
		{ type: 'CardPlayed', combatantIndex: 'zero', cardId: 'bash' },
		null,
		'CardPlayed'
	]) {
		assert.equal(recordLastPlayedCard(before, played(event)), before);
	}
});

test('recording a played card does not mutate the prior tracked state', () => {
	const before = recordLastPlayedCard(NO_LAST_PLAYED_CARDS, played(cardPlayed(0, 'strike')));
	recordLastPlayedCard(before, played(cardPlayed(0, 'bash')));
	assert.deepEqual(before, { 0: 'strike' });
});

test('the screen view-model carries the last played card per combatant', () => {
	const lastPlayedCards = recordLastPlayedCard(NO_LAST_PLAYED_CARDS, played(cardPlayed(1, 'strike')));
	const model = computeBattleViewModel({ view: makeView(0), turnMsRemaining: null, seat: 0, lastPlayedCards, cards, validActions: [], handInteraction: NO_HAND_INTERACTION });
	assert.deepEqual(model.lastPlayedCards, { 1: 'strike' });
});

// --- synergy strip ---

test('synergy strip shows each staged slot owner, card, colour, and expiry turn', () => {
	const view = makeView(0, {
		synergySlots: [
			{ cardId: 'ember', ownerIndex: 0, colour: 'red', stagedTurn: 2 },
			null
		]
	});
	const ember = cards.get('ember')!;
	assert.deepEqual(computeSynergySlots(view, cards), [
		// ember's synergy expiresAfterTurn is added to stagedTurn for expiry.
		{ kind: 'staged', ownerName: 'Hero', cardName: ember.name, colour: 'red', expiryTurn: 2 + ember.synergy!.expiresAfterTurn },
		{ kind: 'empty' }
	]);
});

test('a synergy slot with an unknown owner or card falls back to placeholders and no expiry offset', () => {
	const view = makeView(0, {
		synergySlots: [{ cardId: 'no-such-card', ownerIndex: 9, colour: 'blue', stagedTurn: 3 }]
	});
	assert.deepEqual(computeSynergySlots(view, cards), [
		{ kind: 'staged', ownerName: '?', cardName: 'no-such-card', colour: 'blue', expiryTurn: 3 }
	]);
});

test('the screen view-model carries the synergy strip', () => {
	const view = makeView(0, { synergySlots: [{ cardId: 'ember', ownerIndex: 1, colour: 'red', stagedTurn: 1 }, null] });
	const model = computeBattleViewModel({ view, turnMsRemaining: null, seat: 0, lastPlayedCards: NO_LAST_PLAYED_CARDS, cards, validActions: [], handInteraction: NO_HAND_INTERACTION });
	assert.deepEqual(model.synergySlots, computeSynergySlots(view, cards));
});

// --- hand ---

function viewWithHand(handIds: string[], seat = 0): BattleView {
	return {
		...makeView(seat),
		combatants: [
			{ ...ownHand(handIds), energy: 9 },
			makeView(0).combatants[1]!
		]
	} as BattleView;
}

function handCards(view: BattleView, validActions: readonly ValidAction[] = [], interaction: HandInteraction = NO_HAND_INTERACTION) {
	return computeHandCards({ view, seat: 0, validActions, cards, interaction });
}

test('hand cards carry each own card in hand order with its definition and row costs', () => {
	const ember = cards.get('ember')!;
	const [first, second] = handCards(viewWithHand(['ember', 'no-such-card']));
	assert.equal(first!.cardIndex, 0);
	assert.equal(first!.cardId, 'ember');
	assert.equal(first!.card, ember);
	assert.equal(first!.name, ember.name);
	assert.equal(first!.rows.action.cost, 1);
	assert.equal(first!.rows.synergy.cost, 1);
	// ember has no action row effects, only an 8-damage synergy.
	assert.equal(first!.summary, 'synergy: deal 8');
	// An unknown card shows by its id with unknown costs.
	assert.deepEqual([second!.cardIndex, second!.cardId, second!.card, second!.name], [1, 'no-such-card', null, 'no-such-card']);
	assert.equal(second!.rows.action.cost, null);
	assert.equal(second!.rows.synergy.cost, null);
	assert.equal(second!.summary, '');
});

test('a seat whose combatant carries no hand has no hand cards', () => {
	assert.deepEqual(handCards(makeView(0)), []);
});

test('rows the server lists as available are playable with no disabled reason', () => {
	const [card] = handCards(viewWithHand(['ember']), [
		{ cardIndex: 0, availableRows: ['action', 'synergy'], unavailableReasons: {}, targetIndices: [] }
	]);
	assert.deepEqual(card!.rows.action, { cost: 1, playable: true, disabledReason: null });
	assert.deepEqual(card!.rows.synergy, { cost: 1, playable: true, disabledReason: null });
});

test('unavailable rows are disabled with their server-provided reason', () => {
	const [card] = handCards(viewWithHand(['ember']), [
		{ cardIndex: 0, availableRows: ['synergy'], unavailableReasons: { action: 'insufficient_resource' }, targetIndices: [] }
	]);
	assert.deepEqual(card!.rows.action, { cost: 1, playable: false, disabledReason: 'insufficient_resource' });
	assert.equal(card!.rows.synergy.playable, true);
});

test('every server rejection reason carries through as the row\'s disabled reason', () => {
	const reasons = ['battle_over', 'out_of_turn', 'invalid_card_index', 'row_unavailable', 'insufficient_resource', 'invalid_target', 'combo_blocked'] as const;
	for (const reason of reasons) {
		const [card] = handCards(viewWithHand(['ember']), [
			{ cardIndex: 0, availableRows: [], unavailableReasons: { action: reason, synergy: reason }, targetIndices: [] }
		]);
		assert.equal(card!.rows.action.disabledReason, reason);
		assert.equal(card!.rows.synergy.disabledReason, reason);
	}
});

test('a card with no valid action, or an unavailable row with no reason, reads as out of turn', () => {
	const [noAction, noReason] = handCards(viewWithHand(['ember', 'ember']), [
		{ cardIndex: 1, availableRows: [], unavailableReasons: {}, targetIndices: [] }
	]);
	assert.deepEqual(noAction!.rows.action, { cost: 1, playable: false, disabledReason: 'out_of_turn' });
	assert.equal(noReason!.rows.synergy.disabledReason, 'out_of_turn');
});

function flags(interaction: HandInteraction): boolean[][] {
	return handCards(viewWithHand(['ember', 'ember', 'ember']), [], interaction).map(card => [card.hovered, card.selected]);
}

test('no hand card is hovered or selected before any interaction', () => {
	assert.deepEqual(flags(NO_HAND_INTERACTION), [[false, false], [false, false], [false, false]]);
});

test('hovering a card marks only that card hovered, and moving the pointer moves it', () => {
	const hovered = setHoveredCard(NO_HAND_INTERACTION, 1);
	assert.deepEqual(flags(hovered), [[false, false], [true, false], [false, false]]);
	assert.deepEqual(flags(setHoveredCard(hovered, 2)), [[false, false], [false, false], [true, false]]);
	assert.deepEqual(flags(setHoveredCard(hovered, null)), [[false, false], [false, false], [false, false]]);
});

test('selecting a card marks only that card selected, independent of hover', () => {
	const selected = setSelectedCard(setHoveredCard(NO_HAND_INTERACTION, 2), 0);
	assert.deepEqual(flags(selected), [[false, true], [false, false], [true, false]]);
	assert.deepEqual(flags(setHoveredCard(selected, null)), [[false, true], [false, false], [false, false]]);
	assert.deepEqual(flags(setSelectedCard(selected, null)), [[false, false], [false, false], [true, false]]);
});

test('hover and selection transitions do not mutate the prior interaction state', () => {
	const hovered = setHoveredCard(NO_HAND_INTERACTION, 1);
	setSelectedCard(hovered, 0);
	setHoveredCard(hovered, 2);
	assert.deepEqual(hovered, { hoveredIndex: 1, selectedIndex: null });
	assert.deepEqual(NO_HAND_INTERACTION, { hoveredIndex: null, selectedIndex: null });
});

test('the screen view-model carries the hand cards', () => {
	const view = viewWithHand(['ember']);
	const validActions: ValidAction[] = [{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: [] }];
	const model = computeBattleViewModel({ view, turnMsRemaining: null, seat: 0, lastPlayedCards: NO_LAST_PLAYED_CARDS, cards, validActions, handInteraction: NO_HAND_INTERACTION });
	assert.deepEqual(model.hand, handCards(view, validActions));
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

const twoTargets: ValidAction[] = [{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: [1, 2] }];

test('selecting a card with multiple valid targets enters targeting mode without submitting', () => {
	const { state, intent } = selectCardToPlay(twoTargets, 0, 'action');
	assert.deepEqual(state, { isTargeting: true, cardIndex: 0, row: 'action', validTargets: [1, 2] });
	assert.equal(intent, null);
});

test('selecting a card with a single valid target submits against it without targeting', () => {
	const oneTarget: ValidAction[] = [{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: [1] }];
	assert.deepEqual(selectCardToPlay(oneTarget, 0, 'action'), {
		state: NOT_TARGETING,
		intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }
	});
});

test('selecting an untargeted card submits with no target', () => {
	const noTargets: ValidAction[] = [{ cardIndex: 1, availableRows: ['synergy'], unavailableReasons: {}, targetIndices: [] }];
	assert.deepEqual(selectCardToPlay(noTargets, 1, 'synergy'), {
		state: NOT_TARGETING,
		intent: { kind: 'PLAY_CARD', cardIndex: 1, row: 'synergy' }
	});
});

const targetingTwoTargets = () => selectCardToPlay(twoTargets, 0, 'action').state;

test('choosing a valid target submits the play against it and leaves targeting', () => {
	assert.deepEqual(chooseTarget(targetingTwoTargets(), 2), {
		state: NOT_TARGETING,
		intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 }
	});
});

test('choosing an invalid target cancels targeting without submitting', () => {
	assert.deepEqual(chooseTarget(targetingTwoTargets(), 0), { state: NOT_TARGETING, intent: null });
});

test('choosing a target outside targeting mode does nothing', () => {
	assert.deepEqual(chooseTarget(NOT_TARGETING, 1), { state: NOT_TARGETING, intent: null });
});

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

test('end turn is available on this seat\'s MAIN-phase turn of a live battle', () => {
	const turn = computeTurnState(makeView(0), 0, null);
	assert.equal(turn.isOwnTurn, true);
	assert.equal(turn.canEndTurn, true);
});

test('end turn is unavailable when it is not this seat\'s turn', () => {
	const turn = computeTurnState(makeView(0, { activeIndex: 1 }), 0, null);
	assert.equal(turn.isOwnTurn, false);
	assert.equal(turn.canEndTurn, false);
});

test('end turn is unavailable outside the MAIN phase', () => {
	const turn = computeTurnState(makeView(0, { phase: 'TURN_END' }), 0, null);
	assert.equal(turn.isOwnTurn, true);
	assert.equal(turn.canEndTurn, false);
});

test('end turn is unavailable once the battle is over', () => {
	assert.equal(computeTurnState(makeView(0, { winnerTeam: 0 }), 0, null).canEndTurn, false);
	assert.equal(computeTurnState(makeView(0, { winnerTeam: -1 }), 0, null).canEndTurn, false);
});

test('end-turn control submits the authoritative end-turn intent', () => {
	const { root, intents } = makeScreen(makeView(0));
	root.querySelector<HTMLButtonElement>('[data-role="end-turn"]')!.click();
	assert.deepEqual(intents, [{ kind: 'END_TURN' }]);
});

// --- event feedback ---

function effectsFor(event: unknown, view: BattleView = makeView(0)): VisualEffectRequest[] {
	return computeVisualEffects({ event, index: 1, batchIndex: 3 }, computeCombatantPanels(view, 0));
}

const heroTarget = { index: 0, region: { kind: 'own-cluster', slot: 0 } } as const;

test('every played event emits a log entry with its batch position', () => {
	assert.deepEqual(effectsFor({ type: 'TurnStarted' }), [{ kind: 'log', text: '#3.1 TurnStarted' }]);
	assert.deepEqual(effectsFor('opaque'), [{ kind: 'log', text: '#3.1 opaque' }]);
});

test('unblocked damage emits a damage float of the full amount on the target panel', () => {
	assert.deepEqual(effectsFor({ type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 7, blocked: 0 }), [
		{ kind: 'log', text: '#3.1 DamageDealt (7)' },
		{ kind: 'float', tone: 'damage', text: '-7', target: heroTarget }
	]);
});

test('partially blocked damage floats the unblocked amount', () => {
	const effects = effectsFor({ type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 7, blocked: 2 });
	assert.deepEqual(effects[1], { kind: 'float', tone: 'damage', text: '-5', target: heroTarget });
});

test('fully blocked damage floats as blocked', () => {
	const effects = effectsFor({ type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 7, blocked: 7 });
	assert.deepEqual(effects[1], { kind: 'float', tone: 'damage', text: 'blocked', target: heroTarget });
});

test('other amount events float a positive effect, addressing the target by id when no index is given', () => {
	assert.deepEqual(effectsFor({ type: 'BlockGained', targetId: 'goblin', amount: 4 }), [
		{ kind: 'log', text: '#3.1 BlockGained (4)' },
		{ kind: 'float', tone: 'effect', text: '+4', target: { index: 1, region: { kind: 'enemy-row', slot: 0 } } }
	]);
});

test('an event with no amount, or whose target has no panel, emits only its log entry', () => {
	assert.equal(effectsFor({ type: 'CardPlayed', combatantIndex: 0, cardId: 'x' }).length, 1);
	assert.equal(effectsFor({ type: 'BlockGained', targetId: 'nobody', amount: 4 }).length, 1);
	const goblinDead = makeView(0, { combatants: [makeView(0).combatants[0]!, combatant({ id: 'goblin', name: 'Goblin', team: 1, alive: false })] });
	assert.equal(effectsFor({ type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 3, blocked: 0 }, goblinDead).length, 1);
});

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
