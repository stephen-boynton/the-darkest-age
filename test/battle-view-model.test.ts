// Pure battle view-model tests: turn state, combatant panels, last-played
// cards, combo strip, hand cards, targeting transitions, and visual-effect
// requests. Imports only the view-model (plus shared fixtures and content) —
// never the battle screen — so this coverage survives any rendering change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPlayedEventToPanels, applyPlayedEventToTurnOrder, chooseTarget, computeBattleViewModel, computeTurnOrder, computeTurnTracker, describeInitiativeRoll, computeCenterPlaySlots, computeCombatantPanels, computeHandCards, computeComboSlots, computeTurnState, computeVisualEffects, describeCardDetails, describeEffectLines, describeEffects, dieBadge, isDragEligible, NO_HAND_INTERACTION, NO_LAST_PLAYED_CARDS, NO_LAST_ROLLS, NOT_TARGETING, recordLastPlayedCard, recordLastRoll, resolveCardDrop, selectCardToPlay, snapAimTarget, validDropTargets, startCardDrag, setHoveredCard, setSelectedCard, type DropTarget, type HandInteraction, type LastPlayedCards, type LastRolls, type VisualEffectRequest } from '../src/client/battle-view-model.js';
import type { BattleView } from '../src/session/battle-session.js';
import type { CardDefinition, ValidAction } from '../src/rules/types.js';
import type { PlayedEvent } from '../src/client/event-batch-animator.js';
import { cards, catalog, classes, combatant, makeView, viewWithHand } from './battle-view-fixtures.js';
import { classPlaceholder, type CanonicalClass } from '../src/content/classes.js';

// --- turn header ---

test('turn state carries turn number, active combatant name, and remaining turn time', () => {
	const turn = computeTurnState(makeView(0), 0, 45_000);
	assert.equal(turn.turnNumber, 2);
	assert.equal(turn.activeName, 'Hero');
	assert.equal(turn.secondsRemaining, 45);
	assert.equal(turn.headerText, 'Round 2 — Hero\'s turn (45s left)');
});

test('turn state rounds remaining time up and omits it when unknown', () => {
	assert.equal(computeTurnState(makeView(0), 0, 44_001).secondsRemaining, 45);
	const untimed = computeTurnState(makeView(0), 0, null);
	assert.equal(untimed.secondsRemaining, null);
	assert.equal(untimed.headerText, 'Round 2 — Hero\'s turn');
});

test('turn state names an unknown active combatant when the active index is out of range', () => {
	const turn = computeTurnState(makeView(0, { activeIndex: 5 }), 0, null);
	assert.equal(turn.activeName, 'unknown');
	assert.equal(turn.headerText, 'Round 2 — unknown\'s turn');
});

// --- turn tracker ---

/**
 * A four-way coop round: Pyre 19, Warden 13 + 4 = 17, Spider Queen 14 − 2 = 12,
 * Wight 5 — in that order, which is not seat order.
 */
function roundView(activeIndex: number, overrides: Partial<BattleView> = {}): BattleView {
	return makeView(0, {
		activeIndex,
		turnNumber: 3,
		initiative: [
			{ combatantIndex: 1, roll: 19, bonus: 0, total: 19 },
			{ combatantIndex: 0, roll: 13, bonus: 4, total: 17 },
			{ combatantIndex: 3, roll: 14, bonus: -2, total: 12 },
			{ combatantIndex: 2, roll: 5, bonus: 0, total: 5 }
		],
		combatants: [
			combatant({ id: 'warden', name: 'Warden', team: 0, classId: 'skirmisher' }),
			combatant({ id: 'pyre', name: 'Pyre', team: 0, classId: 'skirmisher' }),
			combatant({ id: 'wight', name: 'Wight', team: 1, controller: 'ai', classId: 'wight' }),
			combatant({ id: 'spider', name: 'Spider Queen', team: 1, controller: 'ai', classId: 'brute' })
		],
		...overrides
	});
}

const statesOf = (view: BattleView) => computeTurnOrder(view, classes).map(entry => [entry.name, entry.state]);

test('the turn order runs in initiative order, not seat order, with each entry\'s roll, bonus and total', () => {
	const order = computeTurnOrder(roundView(1), classes);
	assert.deepEqual(order.map(({ combatantIndex, name, classId, roll, bonus, total }) => ({ combatantIndex, name, classId, roll, bonus, total })), [
		{ combatantIndex: 1, name: 'Pyre', classId: 'skirmisher', roll: 19, bonus: 0, total: 19 },
		{ combatantIndex: 0, name: 'Warden', classId: 'skirmisher', roll: 13, bonus: 4, total: 17 },
		{ combatantIndex: 3, name: 'Spider Queen', classId: 'brute', roll: 14, bonus: -2, total: 12 },
		{ combatantIndex: 2, name: 'Wight', classId: 'wight', roll: 5, bonus: 0, total: 5 }
	]);
});

test('the turn order marks the first actor active and everyone after it upcoming', () => {
	assert.deepEqual(statesOf(roundView(1)), [['Pyre', 'active'], ['Warden', 'upcoming'], ['Spider Queen', 'upcoming'], ['Wight', 'upcoming']]);
});

test('the turn order marks those who already acted this round done', () => {
	assert.deepEqual(statesOf(roundView(0)), [['Pyre', 'done'], ['Warden', 'active'], ['Spider Queen', 'upcoming'], ['Wight', 'upcoming']]);
	assert.deepEqual(statesOf(roundView(2)), [['Pyre', 'done'], ['Warden', 'done'], ['Spider Queen', 'done'], ['Wight', 'active']]);
});

test('a combatant killed mid-round shows dead wherever it sits in the order', () => {
	const killed = (view: BattleView, index: number): BattleView => ({
		...view, combatants: view.combatants.map((c, i) => i === index ? { ...c, alive: false, hp: 0 } : c)
	});
	// Killed before its turn: it loses that turn.
	assert.deepEqual(statesOf(killed(roundView(0), 3)), [['Pyre', 'done'], ['Warden', 'active'], ['Spider Queen', 'dead'], ['Wight', 'upcoming']]);
	// Killed after it acted.
	assert.deepEqual(statesOf(killed(roundView(2), 1)), [['Pyre', 'dead'], ['Warden', 'done'], ['Spider Queen', 'done'], ['Wight', 'active']]);
});

test('before the round\'s first turn starts, every living entry is upcoming', () => {
	assert.deepEqual(statesOf(roundView(-1)), [['Pyre', 'upcoming'], ['Warden', 'upcoming'], ['Spider Queen', 'upcoming'], ['Wight', 'upcoming']]);
});

test('each turn order entry carries its class medallion and a roll tooltip', () => {
	const [pyre, , spider] = computeTurnOrder(roundView(1), classes);
	assert.equal(pyre!.smallImageUrl, null);
	assert.deepEqual(pyre!.placeholder, classPlaceholder({ id: 'skirmisher', name: 'Skirmisher' }));
	assert.equal(pyre!.tooltip, 'Pyre — d20 19 + 0 = 19');
	assert.equal(spider!.tooltip, 'Spider Queen — d20 14 − 2 = 12');
});

test('an initiative roll reads as name, d20 face, signed bonus and total', () => {
	assert.equal(describeInitiativeRoll('Warden', { roll: 13, bonus: 4, total: 17 }), 'Warden — d20 13 + 4 = 17');
	assert.equal(describeInitiativeRoll('Spider Queen', { roll: 14, bonus: -2, total: 12 }), 'Spider Queen — d20 14 − 2 = 12');
	assert.equal(describeInitiativeRoll('Wight', { roll: 5, bonus: 0, total: 5 }), 'Wight — d20 5 + 0 = 5');
});

test('the turn tracker is captioned with the round', () => {
	const tracker = computeTurnTracker(roundView(1), classes);
	assert.equal(tracker.caption, 'Round 3');
	assert.deepEqual(tracker.entries, computeTurnOrder(roundView(1), classes));
	assert.equal(computeBattleViewModel({
		view: roundView(1), turnMsRemaining: null, seat: 0, lastPlayedCards: NO_LAST_PLAYED_CARDS, lastRolls: NO_LAST_ROLLS,
		cards, classes, validActions: [], handInteraction: NO_HAND_INTERACTION
	}).turnTracker.caption, 'Round 3');
});

test('a played initiative roll replaces the order and round, with nobody active until the round\'s first turn starts', () => {
	const rolled = applyPlayedEventToTurnOrder(roundView(2), { event: {
		type: 'InitiativeRolled', turnNumber: 4,
		order: [{ combatantIndex: 2, roll: 20, bonus: 0, total: 20 }, { combatantIndex: 0, roll: 3, bonus: 4, total: 7 }]
	}, index: 0, batchIndex: 5 });
	assert.equal(computeTurnTracker(rolled, classes).caption, 'Round 4');
	assert.deepEqual(statesOf(rolled), [['Wight', 'upcoming'], ['Warden', 'upcoming']]);
	const started = applyPlayedEventToTurnOrder(rolled, { event: { type: 'TurnStarted', turnNumber: 4, activeIndex: 2 }, index: 1, batchIndex: 5 });
	assert.deepEqual(statesOf(started), [['Wight', 'active'], ['Warden', 'upcoming']]);
});

test('a played death greys its tracker entry at once; other events leave the turn order as is', () => {
	const view = roundView(0);
	const died = applyPlayedEventToTurnOrder(view, { event: { type: 'ActorDied', combatantIndex: 3 }, index: 0, batchIndex: 5 });
	assert.deepEqual(statesOf(died)[2], ['Spider Queen', 'dead']);
	assert.equal(applyPlayedEventToTurnOrder(view, { event: { type: 'DamageDealt', targetIndex: 3, amount: 2 }, index: 0, batchIndex: 5 }), view);
	assert.equal(applyPlayedEventToTurnOrder(view, { event: 'opaque', index: 0, batchIndex: 5 }), view);
});

test('a played initiative roll logs the round and each total, in order', () => {
	assert.deepEqual(computeVisualEffects({ event: {
		type: 'InitiativeRolled', turnNumber: 2,
		order: [{ combatantIndex: 0, roll: 13, bonus: 4, total: 17 }, { combatantIndex: 3, roll: 14, bonus: -2, total: 12 }, { combatantIndex: 2, roll: 5, bonus: 0, total: 5 }]
	}, index: 0, batchIndex: 4 }, [], ['Warden', 'Pyre', 'Wight', 'Spider Queen']), [
		{ kind: 'log', text: '#4.0 Round 2 — Warden 17, Spider Queen 12, Wight 5' }
	]);
});

// --- combatant panels ---

test('combatant panels carry name, hp, block, energy, statuses, and deck/discard counts', () => {
	const view = makeView(0, {
		combatants: [
			combatant({ id: 'hero', name: 'Hero', hp: 22, block: 4, energy: 2, deckCount: 7, discard: ['a', 'b'], statuses: { poison: { amount: 3, duration: 2 } } }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1, hp: 15, deckCount: 8, discard: ['x'] })
		]
	});
	const [hero, goblin] = computeCombatantPanels(view, 0, classes);
	assert.deepEqual(hero, {
		index: 0, id: 'hero', name: 'Hero', isOwn: true,
		className: 'Starter', energyName: 'Energy', smallImageUrl: null, placeholder: classPlaceholder({ id: 'starter', name: 'Starter' }),
		hp: 22, maxHp: 30, block: 4, energy: 2, maxEnergy: 3,
		statuses: [{ name: 'poison', amount: 3, turns: 2, label: 'poison 3' }], trait: null,
		deckCount: 7, discardCount: 2,
		region: { kind: 'own-cluster', slot: 0 }
	});
	assert.equal(goblin!.hp, 15);
	assert.equal(goblin!.deckCount, 8);
	assert.equal(goblin!.discardCount, 1);
	assert.deepEqual(goblin!.statuses, []);
});

test('a taunt status on a panel names its taunter; other statuses carry no taunter', () => {
	const view = makeView(1, {
		combatants: [
			combatant({ id: 'hero', name: 'Hero' }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1, statuses: { taunt: { amount: 0, duration: 2, source: 0 }, poison: { amount: 1, duration: 1 } } })
		]
	});
	const goblin = computeCombatantPanels(view, 0, classes)[1]!;
	assert.deepEqual(goblin.statuses, [{ name: 'taunt', amount: 0, turns: 2, label: 'taunted by Hero', taunter: 'Hero' }, { name: 'poison', amount: 1, turns: 1, label: 'poison 1' }]);
});

test('a Vulnerable status chip names its tag and stacks, with its remaining turns', () => {
	const view = makeView(0, {
		combatants: [
			combatant({ id: 'hero', name: 'Hero' }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1, statuses: { 'vulnerable:fire': { amount: 2, duration: 2 }, 'vulnerable:melee': { amount: 1, duration: 1 } } })
		]
	});
	const goblin = computeCombatantPanels(view, 0, classes)[1]!;
	assert.deepEqual(goblin.statuses.map(({ label, turns }) => ({ label, turns })), [
		{ label: 'Fire Vulnerable 2 (2 turns)', turns: 2 },
		{ label: 'Melee Vulnerable 1 (1 turn)', turns: 1 }
	]);
});

test('Vulnerable to the damage tag reads as vulnerable to all damage', () => {
	const view = makeView(0, {
		combatants: [
			combatant({ id: 'hero', name: 'Hero' }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1, statuses: { 'vulnerable:damage': { amount: 3, duration: 1 } } })
		]
	});
	const [status] = computeCombatantPanels(view, 0, classes)[1]!.statuses;
	assert.equal(status!.label, 'Vulnerable to all damage 3 (1 turn)');
	assert.equal(status!.turns, 1);
	assert.equal(status!.tooltip, 'Takes +75% damage');
});

test('a Vulnerable tooltip gives the bonus from the configured percentage per stack', () => {
	const view = makeView(0, {
		combatants: [
			combatant({ id: 'hero', name: 'Hero' }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1, statuses: { 'vulnerable:fire': { amount: 2, duration: 2 } } })
		]
	});
	assert.equal(computeCombatantPanels(view, 0, classes)[1]!.statuses[0]!.tooltip, 'Takes +50% fire damage');
	assert.equal(computeCombatantPanels(view, 0, classes, 40)[1]!.statuses[0]!.tooltip, 'Takes +80% fire damage');
	const model = computeBattleViewModel({ view, turnMsRemaining: null, seat: 0, lastPlayedCards: NO_LAST_PLAYED_CARDS, lastRolls: NO_LAST_ROLLS, cards, classes, validActions: [], handInteraction: NO_HAND_INTERACTION, vulnerablePercentPerStack: 10 });
	assert.equal(model.panels[1]!.statuses[0]!.tooltip, 'Takes +20% fire damage');
});

test('a panel resolves its class by classId: name, energy name, small image URL, and placeholder', () => {
	const flavoured = new Map<string, CanonicalClass>([
		['brute', { name: 'Brute', description: 'd', classType: 'enemy', maxHp: 60, energy: 2, energyName: 'Rage', handDraw: 3, initiativeBonus: 0, defaultDeck: 'x', smallImage: 'ork1.jpg' }],
		['shade', { name: 'Shade', description: 'd', classType: 'enemy', maxHp: 60, energy: 2, handDraw: 3, initiativeBonus: 0, defaultDeck: 'x', smallImage: 'zepsuty elf.jpg' }]
	]);
	const view = makeView(0, { combatants: [
		combatant({ id: 'hero', name: 'Hero', classId: 'brute' }),
		combatant({ id: 'orc', name: 'Orc', team: 1, classId: 'shade' }),
		combatant({ id: 'imp', name: 'Imp', team: 1, classId: 'gone' })
	] });
	const pick = ({ className, energyName, smallImageUrl, placeholder }: ReturnType<typeof computeCombatantPanels>[number]) => ({ className, energyName, smallImageUrl, placeholder });
	assert.deepEqual(computeCombatantPanels(view, 0, flavoured).map(pick), [
		{ className: 'Brute', energyName: 'Rage', smallImageUrl: '/art/portraits/ork1.jpg', placeholder: classPlaceholder({ id: 'brute', name: 'Brute' }) },
		{ className: 'Shade', energyName: 'Energy', smallImageUrl: '/art/portraits/zepsuty%20elf.jpg', placeholder: classPlaceholder({ id: 'shade', name: 'Shade' }) },
		{ className: 'gone', energyName: 'Energy', smallImageUrl: null, placeholder: classPlaceholder({ id: 'gone', name: 'gone' }) }
	]);
});

test('a panel shows its class trait by name and generated text, and whether a one-shot trait is spent', () => {
	const traited = new Map<string, CanonicalClass>([
		['warden', { name: 'Warden', description: 'd', classType: 'player', maxHp: 50, energy: 3, handDraw: 4, initiativeBonus: 0, trait: { kind: 'startingBlock', amount: 10 }, traitName: 'Bulwark', defaultDeck: 'x' }],
		['pyro', { name: 'Pyro', description: 'd', classType: 'player', maxHp: 30, energy: 3, handDraw: 4, initiativeBonus: 0, trait: { kind: 'firstDamageImmunity' }, traitName: 'Fireproof', defaultDeck: 'x' }]
	]);
	const view = makeView(0, { combatants: [
		combatant({ id: 'w', name: 'W', classId: 'warden', traitSpent: false }),
		combatant({ id: 'p', name: 'P', team: 1, classId: 'pyro', traitSpent: true }),
		combatant({ id: 'n', name: 'N', team: 1, classId: 'gone' })
	] });
	assert.deepEqual(computeCombatantPanels(view, 0, traited).map(panel => panel.trait), [
		{ name: 'Bulwark', text: 'Starts each battle with 10 block.', spent: false },
		{ name: 'Fireproof', text: 'Ignores the first damage it takes each battle.', spent: true },
		null
	]);
});

test('a trait acting logs by name and floats over its owner', () => {
	const panels = computeCombatantPanels(makeView(0), 0, classes);
	const names = ['Hero', 'Goblin'];
	assert.deepEqual(computeVisualEffects({ event: { type: 'TraitTriggered', combatantIndex: 1, kind: 'firstDamageImmunity', amount: 6 }, index: 2, batchIndex: 3 }, panels, names), [
		{ kind: 'log', text: '#3.2 Goblin ignores 6 damage (trait)' },
		{ kind: 'float', tone: 'effect', text: 'immune', target: { index: 1, region: panels[1]!.region } }
	]);
	assert.deepEqual(computeVisualEffects({ event: { type: 'TraitTriggered', combatantIndex: 0, kind: 'startingBlock', amount: 10 }, index: 0, batchIndex: 0 }, panels, names), [
		{ kind: 'log', text: '#0.0 Hero starts with 10 block (trait)' },
		{ kind: 'float', tone: 'effect', text: '+10 block', target: { index: 0, region: panels[0]!.region } }
	]);
	const before = panels.map(panel => panel.block);
	assert.deepEqual(applyPlayedEventToPanels(panels, { event: { type: 'TraitTriggered', combatantIndex: 0, kind: 'startingBlock', amount: 10 }, index: 0, batchIndex: 0 }).map(panel => panel.block), before, 'the state already holds the block');
});

test('the local seat is distinguished from every other combatant', () => {
	const [hero, goblin] = computeCombatantPanels(makeView(0), 0, classes);
	assert.equal(hero!.isOwn, true);
	assert.equal(goblin!.isOwn, false);
	const [heroFromSeat1, goblinFromSeat1] = computeCombatantPanels(makeView(1), 1, classes);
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
	const regions = computeCombatantPanels(view, 1, classes).map(panel => [panel.id, panel.region]);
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
	const panels = computeCombatantPanels(view, 0, classes);
	assert.deepEqual(panels.map(panel => panel.id), ['hero', 'orc']);
	assert.deepEqual(panels[1]!.region, { kind: 'enemy-row', slot: 0 });
});

test('a seat with no combatant sees every living combatant in the enemy row', () => {
	const panels = computeCombatantPanels(makeView(0), 5, classes);
	assert.deepEqual(panels.map(panel => panel.region.kind), ['enemy-row', 'enemy-row']);
	assert.ok(panels.every(panel => !panel.isOwn));
});

test('the screen view-model carries the combatant panels for the committed seat', () => {
	const model = computeBattleViewModel({ view: makeView(0), turnMsRemaining: null, seat: 0, lastPlayedCards: NO_LAST_PLAYED_CARDS, lastRolls: NO_LAST_ROLLS, cards, classes, validActions: [], handInteraction: NO_HAND_INTERACTION });
	assert.deepEqual(model.panels, computeCombatantPanels(makeView(0), 0, classes));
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
		{ type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 6, blocked: 0, cause: 'damage' },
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

// --- panels as events play ---

function damage(targetIndex: number, amount: number, blocked: number) {
	return { type: 'DamageDealt', sourceIndex: 1 - targetIndex, targetIndex, amount, blocked, cause: 'damage' };
}

const blockedGoblinView = makeView(0, { combatants: [makeView(0).combatants[0]!, combatant({ id: 'goblin', name: 'Goblin', team: 1, controller: 'ai', hp: 20, block: 4 })] });

test('played damage lowers its target panel\'s HP by the amount and block by the block consumed', () => {
	const panels = applyPlayedEventToPanels(computeCombatantPanels(blockedGoblinView, 0, classes), played(damage(1, 5, 3)));
	assert.deepEqual(panels.map(panel => [panel.index, panel.hp, panel.block]), [[0, 30, 0], [1, 15, 1]]);
});

test('played damage clamps HP and block at 0', () => {
	const panels = applyPlayedEventToPanels(computeCombatantPanels(blockedGoblinView, 0, classes), played(damage(1, 25, 9)));
	assert.deepEqual(panels.find(panel => panel.index === 1), { ...computeCombatantPanels(blockedGoblinView, 0, classes)[1]!, hp: 0, block: 0 });
});

test('played damage does not mutate the prior panels', () => {
	const before = computeCombatantPanels(blockedGoblinView, 0, classes);
	applyPlayedEventToPanels(before, played(damage(1, 5, 3)));
	assert.deepEqual(before, computeCombatantPanels(blockedGoblinView, 0, classes));
});

test('events other than damage, or damage to a combatant with no panel, return the same panels', () => {
	const goblinDead = makeView(0, { combatants: [makeView(0).combatants[0]!, combatant({ id: 'goblin', name: 'Goblin', team: 1, alive: false })] });
	const panels = computeCombatantPanels(goblinDead, 0, classes);
	for (const event of [
		cardPlayed(0, 'strike'),
		{ type: 'BlockGained', targetId: 'hero', amount: 4 },
		damage(1, 5, 0),
		damage(7, 5, 0),
		{ type: 'DamageDealt', targetIndex: '0', amount: 5, blocked: 0 },
		null,
		'DamageDealt'
	]) {
		assert.equal(applyPlayedEventToPanels(panels, played(event)), panels);
	}
});

test('the screen view-model carries the last played card per combatant', () => {
	const lastPlayedCards = recordLastPlayedCard(NO_LAST_PLAYED_CARDS, played(cardPlayed(1, 'strike')));
	const model = computeBattleViewModel({ view: makeView(0), turnMsRemaining: null, seat: 0, lastPlayedCards, lastRolls: NO_LAST_ROLLS, cards, classes, validActions: [], handInteraction: NO_HAND_INTERACTION });
	assert.deepEqual(model.lastPlayedCards, { 1: 'strike' });
});

test('the center play area has one empty slot per combatant index before any card is played', () => {
	assert.deepEqual(computeCenterPlaySlots(makeView(0), NO_LAST_PLAYED_CARDS, cards, NO_LAST_ROLLS), [
		{ kind: 'empty', combatantIndex: 0, combatantName: 'Hero' },
		{ kind: 'empty', combatantIndex: 1, combatantName: 'Goblin' }
	]);
});

test('a combatant\'s center play slot shows its last played card, with the catalog definition', () => {
	const card = catalog.cards[0]!;
	const lastPlayedCards = recordLastPlayedCard(NO_LAST_PLAYED_CARDS, played(cardPlayed(1, card.id)));
	const [hero, goblin] = computeCenterPlaySlots(makeView(0), lastPlayedCards, cards, NO_LAST_ROLLS);
	assert.deepEqual(hero, { kind: 'empty', combatantIndex: 0, combatantName: 'Hero' });
	assert.deepEqual(goblin, { kind: 'played', combatantIndex: 1, combatantName: 'Goblin', cardId: card.id, card, cardName: card.name, summary: describeEffects(card), details: describeCardDetails(card), badge: null, roll: null });
});

test('a center play slot for an unknown card shows the card id with no definition', () => {
	const [hero] = computeCenterPlaySlots(makeView(0), { 0: 'no_such_card' }, cards, NO_LAST_ROLLS);
	assert.deepEqual(hero, { kind: 'played', combatantIndex: 0, combatantName: 'Hero', cardId: 'no_such_card', card: null, cardName: 'no_such_card', summary: '', details: '', badge: null, roll: null });
});

test('a played center play slot carries its card\'s full details for the hover tooltip', () => {
	const strike = actionCard([{ kind: 'damage', amount: 6 }], { id: 'strike', actionCost: 1 });
	const [hero] = computeCenterPlaySlots(makeView(0), { 0: 'strike' }, new Map([[strike.id, strike]]), NO_LAST_ROLLS);
	assert.equal(hero?.kind === 'played' && hero.details, 'Action (1 energy): Deal 6 damage to an enemy.');
});

test('dead combatants keep their center play slot', () => {
	const view = makeView(0, {
		combatants: [
			combatant({ id: 'hero', name: 'Hero', team: 0 }),
			combatant({ id: 'goblin', name: 'Goblin', team: 1, alive: false })
		]
	});
	const slots = computeCenterPlaySlots(view, { 1: catalog.cards[0]!.id }, cards, NO_LAST_ROLLS);
	assert.deepEqual(slots.map(slot => [slot.combatantIndex, slot.kind]), [[0, 'empty'], [1, 'played']]);
});

test('the screen view-model carries the center play slots', () => {
	const lastPlayedCards = recordLastPlayedCard(NO_LAST_PLAYED_CARDS, played(cardPlayed(1, catalog.cards[0]!.id)));
	const model = computeBattleViewModel({ view: makeView(0), turnMsRemaining: null, seat: 0, lastPlayedCards, lastRolls: NO_LAST_ROLLS, cards, classes, validActions: [], handInteraction: NO_HAND_INTERACTION });
	assert.deepEqual(model.centerPlay, computeCenterPlaySlots(makeView(0), lastPlayedCards, cards, NO_LAST_ROLLS));
});

// --- center play area: the roll readout ---

const gamble = chanceCard([
	{ kind: 'draw', amount: 1 },
	{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }], failure: [{ kind: 'loseHp', amount: 3 }] }
]);
const chanceCards = new Map([...cards, [gamble.id, gamble]]);

function dieRolled(combatantIndex: number, value: number, success: boolean) {
	return { type: 'DieRolled', combatantIndex, cardId: 'gamble', sides: 6, hitsOn: 4, value, success };
}

/** Folds played events into both center-play histories, in order. */
function foldCenterPlay(events: readonly unknown[]) {
	return events.reduce<{ lastPlayedCards: LastPlayedCards; lastRolls: LastRolls }>((state, event, index) => ({
		lastPlayedCards: recordLastPlayedCard(state.lastPlayedCards, played(event, index)),
		lastRolls: recordLastRoll(state.lastRolls, played(event, index))
	}), { lastPlayedCards: NO_LAST_PLAYED_CARDS, lastRolls: NO_LAST_ROLLS });
}

test('no combatant has a roll before any die is rolled', () => {
	assert.deepEqual(NO_LAST_ROLLS, {});
});

test('a played Chance card\'s center play slot carries its badge and face-range lines', () => {
	const { lastPlayedCards, lastRolls } = foldCenterPlay([cardPlayed(1, 'gamble')]);
	const [, goblin] = computeCenterPlaySlots(makeView(0), lastPlayedCards, chanceCards, lastRolls);
	assert.deepEqual(goblin, {
		kind: 'played', combatantIndex: 1, combatantName: 'Goblin', cardId: 'gamble', card: gamble, cardName: 'Gamble',
		summary: 'Draw 1\n4–6: Deal 12\n1–3: Lose 3 HP',
		details: 'Action (1 energy): Draw 1 card. Roll a d6 (50%): on 4–6, deal 12 damage to an enemy; on 1–3, lose 3 HP.',
		badge: { sides: 6, hitsOn: 4, odds: 50, glyph: 'square' },
		roll: null
	});
});

test('a hit shows on the roller\'s center play slot as a result die', () => {
	const { lastPlayedCards, lastRolls } = foldCenterPlay([cardPlayed(1, 'gamble'), dieRolled(1, 5, true)]);
	const [hero, goblin] = computeCenterPlaySlots(makeView(0), lastPlayedCards, chanceCards, lastRolls);
	assert.equal(hero!.kind, 'empty');
	assert.deepEqual(goblin!.kind === 'played' && goblin!.roll, { sides: 6, hitsOn: 4, value: 5, success: true, glyph: 'square', caption: '4+ hit' });
});

test('a miss shows as a result die captioned as a miss', () => {
	const { lastPlayedCards, lastRolls } = foldCenterPlay([cardPlayed(0, 'gamble'), dieRolled(0, 2, false)]);
	const [hero] = computeCenterPlaySlots(makeView(0), lastPlayedCards, chanceCards, lastRolls);
	assert.deepEqual(hero!.kind === 'played' && hero!.roll, { sides: 6, hitsOn: 4, value: 2, success: false, glyph: 'square', caption: '4+ miss' });
});

test('the result die stays through other events and other combatants\' plays, until its roller plays another card', () => {
	const kept = foldCenterPlay([cardPlayed(1, 'gamble'), dieRolled(1, 5, true), damage(0, 12, 0), cardPlayed(0, 'ember')]);
	assert.deepEqual(kept.lastRolls, { 1: { sides: 6, hitsOn: 4, value: 5, success: true } });
	const cleared = foldCenterPlay([cardPlayed(1, 'gamble'), dieRolled(1, 5, true), cardPlayed(1, 'ember')]);
	assert.deepEqual(cleared.lastRolls, {});
	const [, goblin] = computeCenterPlaySlots(makeView(0), cleared.lastPlayedCards, chanceCards, cleared.lastRolls);
	assert.equal(goblin!.kind === 'played' && goblin!.roll, null);
});

test('events that change no roll leave the tracked rolls unchanged', () => {
	const before = foldCenterPlay([cardPlayed(1, 'gamble'), dieRolled(1, 5, true)]).lastRolls;
	for (const event of [
		cardPlayed(0, 'ember'),
		damage(0, 12, 0),
		{ type: 'DieRolled', combatantIndex: '1', sides: 6, hitsOn: 4, value: 5, success: true },
		null,
		'DieRolled'
	]) {
		assert.equal(recordLastRoll(before, played(event)), before);
	}
});

test('the screen view-model carries the result die in the center play slots', () => {
	const { lastPlayedCards, lastRolls } = foldCenterPlay([cardPlayed(1, 'gamble'), dieRolled(1, 5, true)]);
	const model = computeBattleViewModel({ view: makeView(0), turnMsRemaining: null, seat: 0, lastPlayedCards, lastRolls, cards: chanceCards, classes, validActions: [], handInteraction: NO_HAND_INTERACTION });
	assert.deepEqual(model.centerPlay, computeCenterPlaySlots(makeView(0), lastPlayedCards, chanceCards, lastRolls));
});

// --- combo strip ---

test('combo strip shows each staged slot owner, card, combo key, and expiry turn', () => {
	const view = makeView(0, {
		comboSlots: [{ cardId: 'ember', ownerIndex: 0, key: 'strike', stagedTurn: 2 }]
	});
	const ember = cards.get('ember')!;
	assert.deepEqual(computeComboSlots(view, cards), [
		// ember's combo expiresAfterTurn is added to stagedTurn for expiry.
		{ ownerName: 'Hero', cardName: ember.name, key: 'strike', expiryTurn: 2 + ember.combo!.expiresAfterTurn }
	]);
});

test('a combo slot with an unknown owner or card falls back to placeholders and no expiry offset', () => {
	const view = makeView(0, {
		comboSlots: [{ cardId: 'no-such-card', ownerIndex: 9, key: 'strike', stagedTurn: 3 }]
	});
	assert.deepEqual(computeComboSlots(view, cards), [
		{ ownerName: '?', cardName: 'no-such-card', key: 'strike', expiryTurn: 3 }
	]);
});

test('the screen view-model carries the combo strip', () => {
	const view = makeView(0, { comboSlots: [{ cardId: 'ember', ownerIndex: 1, key: 'strike', stagedTurn: 1 }] });
	const model = computeBattleViewModel({ view, turnMsRemaining: null, seat: 0, lastPlayedCards: NO_LAST_PLAYED_CARDS, lastRolls: NO_LAST_ROLLS, cards, classes, validActions: [], handInteraction: NO_HAND_INTERACTION });
	assert.deepEqual(model.comboSlots, computeComboSlots(view, cards));
});

// --- hand ---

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
	assert.equal(first!.rows.stage.cost, 1, 'staging costs the card\u2019s actionCost');
	// ember's action does nothing; it has an 8-damage combo version.
	assert.equal(first!.summary, 'Combo: Deal 8');
	// An unknown card shows by its id with unknown costs.
	assert.deepEqual([second!.cardIndex, second!.cardId, second!.card, second!.name], [1, 'no-such-card', null, 'no-such-card']);
	assert.equal(second!.rows.action.cost, null);
	assert.equal(second!.rows.stage.cost, null);
	assert.equal(second!.summary, '');
});

test('hand cards carry their full card details for the hover tooltip, empty for an unknown card', () => {
	const strike = actionCard([{ kind: 'damage', amount: 6 }], { id: 'strike', actionCost: 1 });
	const [known, unknown] = computeHandCards({ view: viewWithHand(['strike', 'no-such-card']), seat: 0, validActions: [], cards: new Map([[strike.id, strike]]), interaction: NO_HAND_INTERACTION });
	assert.equal(known!.details, 'Action (1 energy): Deal 6 damage to an enemy.');
	assert.equal(unknown!.details, '');
});

test('effect summaries describe damage to all enemies', () => {
	const sweep = { id: 'sweep', name: 'Sweep', colour: 'red', actionCost: 1, action: [{ kind: 'damageAll', amount: 8 }] } as CardDefinition;
	assert.equal(describeEffects(sweep), 'Deal 8 to all enemies');
});

test('effect summaries read HP loss as Lose N HP, in list order', () => {
	const bloodPrice = { id: 'blood_price', name: 'Blood Price', colour: 'red', actionCost: 0, action: [{ kind: 'loseHp', amount: 2 }, { kind: 'draw', amount: 3 }] } as CardDefinition;
	assert.equal(describeEffects(bloodPrice), 'Lose 2 HP, draw 3');
});

// --- card details (hover tooltip) ---

function actionCard(action: CardDefinition['action'], extra: Partial<CardDefinition> = {}): CardDefinition {
	return { id: 'test_card', name: 'Test Card', colour: 'red', actionCost: 2, action, ...extra } as CardDefinition;
}

test('card details read an action card\'s cost and each effect as a full sentence, at the target it lands on', () => {
	const card = actionCard([
		{ kind: 'damage', amount: 6 },
		{ kind: 'defend', amount: 5 },
		{ kind: 'defendOther', amount: 4 },
		{ kind: 'damageAll', amount: 10 },
		{ kind: 'loseHp', amount: 3 },
		{ kind: 'draw', amount: 2 },
		{ kind: 'draw', amount: 1 },
		{ kind: 'heal', amount: 4 },
		{ kind: 'shieldTeam', amount: 7 }
	]);
	assert.equal(describeCardDetails(card), 'Action (2 energy): Deal 6 damage to an enemy. Gain 5 block. Give an ally 4 block. '
		+ 'Deal 10 damage to all enemies. Lose 3 HP. Draw 2 cards. Draw 1 card. Heal 4 HP. Give every ally, you included, 7 block.');
});

test('card details end an exhaust card with what exhaust means', () => {
	const card = actionCard([{ kind: 'shieldTeam', amount: 10 }], { actionCost: 3, exhaust: true });
	assert.equal(describeCardDetails(card), 'Action (3 energy): Give every ally, you included, 10 block.\n'
		+ 'Exhaust — removed for the rest of the battle once played.');
});

test('card details read a Roll in place: die, odds, then the success and failure face ranges', () => {
	const card = actionCard([
		{ kind: 'loseHp', amount: 1 },
		{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }, { kind: 'draw', amount: 1 }], failure: [{ kind: 'loseHp', amount: 3 }] }
	], { actionCost: 1 });
	assert.equal(describeCardDetails(card), 'Action (1 energy): Lose 1 HP. Roll a d6 (50%): on 4–6, deal 12 damage to an enemy and draw 1 card; on 1–3, lose 3 HP.');
});

test('card details give a Roll with no failure branch no failure clause', () => {
	const card = actionCard([{ kind: 'roll', sides: 20, hitsOn: 20, success: [{ kind: 'damage', amount: 20 }] }], { actionCost: 1 });
	assert.equal(describeCardDetails(card), 'Action (1 energy): Roll a d20 (5%): on 20, deal 20 damage to an enemy.');
});

function comboCard(combo: NonNullable<CardDefinition['combo']>, extra: Partial<CardDefinition> = {}): CardDefinition {
	return { id: 'test_combo', name: 'Test Combo', colour: 'red', actionCost: 2, action: [{ kind: 'damage', amount: 10 }], combo, ...extra } as CardDefinition;
}

test('card details explain a combo card: its action, then staging, requirements, its combo version and what expiry plays', () => {
	const card = comboCard({
		key: 'strike',
		conditions: [{ type: 'selfHpBelow', threshold: 0.5 }],
		effect: { kind: 'damageAll', amount: 8 },
		expiresAfterTurn: 1
	});
	assert.equal(describeCardDetails(card), 'Action (2 energy): Deal 10 damage to an enemy.\n'
		+ 'Combo (stage for 2 energy): Stage it instead of playing it. Requires: below 50% HP. '
		+ 'If it pairs with another strike card, an ally\'s or your own staged earlier this turn: deal 8 damage to all enemies. '
		+ 'If it expires unpaired at the end of next round, it plays its action.');
});

test('a combo card\'s expiry reads in rounds, and unpaired it plays its action', () => {
	const expiring = (expiresAfterTurn: number) => describeCardDetails(comboCard({ key: 'strike', effect: { kind: 'defend', amount: 6 }, expiresAfterTurn }, { action: [{ kind: 'defend', amount: 3 }] }));
	assert.match(expiring(0), /\nCombo \(stage for 2 energy\): Stage it instead of playing it\. If it pairs with another strike card, an ally's or your own staged earlier this turn: gain 6 block\. If it expires unpaired at the end of this round, it plays its action\.$/);
	assert.match(expiring(1), /If it expires unpaired at the end of next round, it plays its action\.$/);
	assert.match(expiring(3), /If it expires unpaired at the end of the round 3 rounds from now, it plays its action\.$/);
});

const POISON_GLOSSARY = 'Poison: at the start of each of its turns, a poisoned combatant loses HP equal to its poison, ignoring block.';

test('card details end a status card with a glossary line for its status', () => {
	const card = actionCard([{ kind: 'poison', amount: 4, duration: 3 }], { actionCost: 1 });
	assert.equal(describeCardDetails(card), `Action (1 energy): Apply 4 poison to an enemy for 3 turns.\n${POISON_GLOSSARY}`);
});

test('each status a card uses gets one glossary line, in the order it first appears, wherever it appears', () => {
	const card = actionCard([
		{ kind: 'poison', amount: 1, duration: 1 },
		{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'disarm', duration: 1 }, { kind: 'poison', amount: 2, duration: 2 }], failure: [{ kind: 'frail', amount: 2, duration: 2 }] }
	], { exhaust: true });
	assert.deepEqual(describeCardDetails(card).split('\n').slice(1), [
		'Exhaust — removed for the rest of the battle once played.',
		POISON_GLOSSARY,
		'Disarm: a disarmed combatant can\'t play cards that deal damage, on either row, until it wears off at the end of its own turns.',
		'Frail: a frail combatant gains that much less block from each block effect, and gives an ally that much less; team shields are unaffected.'
	]);
	const strengthAction = comboCard({ key: 'strike', effect: { kind: 'damage', amount: 10 }, expiresAfterTurn: 1 }, { action: [{ kind: 'strength', amount: 5, duration: 2 }] });
	assert.equal(describeCardDetails(strengthAction).split('\n').at(-1), 'Strength: a combatant with strength deals that much extra damage with each hit from a melee card.');
});

const TAUNT_GLOSSARY = 'Taunt: a taunted combatant\'s enemy-aimed effects must target whoever taunted it, and it can\'t play cards that damage all enemies, until it wears off at the end of its own turns. It ends early if the taunter dies.';

test('Taunt and Taunt all both end a card with the one Taunt glossary line', () => {
	const single = actionCard([{ kind: 'taunt', duration: 2 }], { actionCost: 1 });
	assert.equal(describeCardDetails(single), `Action (1 energy): Taunt an enemy for 2 turns.\n${TAUNT_GLOSSARY}`);
	const both = actionCard([{ kind: 'taunt', duration: 1 }, { kind: 'tauntAll', duration: 1 }], { actionCost: 1 });
	assert.equal(describeCardDetails(both).split('\n').filter(line => line.startsWith('Taunt:')).length, 1);
	const all = actionCard([{ kind: 'tauntAll', duration: 3 }], { actionCost: 1 });
	assert.equal(describeCardDetails(all), `Action (1 energy): Taunt all enemies for 3 turns.\n${TAUNT_GLOSSARY}`);
});

const VULNERABLE_GLOSSARY = 'Vulnerable: a vulnerable combatant takes extra damage from hits by cards with that tag, more for each stack, until it wears off at the end of its own turns. Vulnerable to all damage applies to every hit.';

test('a Vulnerable card reads "Make the target vulnerable to <tag> (<amount>) for <duration> turns", with the Vulnerable glossary line', () => {
	const kindle = actionCard([{ kind: 'vulnerable', tag: 'fire', amount: 2, duration: 2 }], { actionCost: 1 });
	assert.equal(describeCardDetails(kindle), `Action (1 energy): Make the target vulnerable to fire (2) for 2 turns.\n${VULNERABLE_GLOSSARY}`);
	assert.deepEqual(describeEffectLines(kindle), ['Fire vulnerable 2 for 2 turns']);
});

test('a one-turn Vulnerable reads "turn", and Vulnerable to damage reads as all damage', () => {
	const expose = actionCard([{ kind: 'vulnerable', tag: 'damage', amount: 1, duration: 1 }], { actionCost: 1 });
	assert.equal(describeCardDetails(expose).split('\n')[0], 'Action (1 energy): Make the target vulnerable to all damage (1) for 1 turn.');
	assert.deepEqual(describeEffectLines(expose), ['Vulnerable to all damage 1 for 1 turn']);
});

// --- Chance card face ---

function chanceCard(action: CardDefinition['action']): CardDefinition {
	return { id: 'gamble', name: 'Gamble', colour: 'red', actionCost: 1, action } as CardDefinition;
}

test('a Chance card lists unconditional effects, then the success face range, then the failure face range', () => {
	const gamble = chanceCard([
		{ kind: 'draw', amount: 1 },
		{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }], failure: [{ kind: 'loseHp', amount: 3 }] }
	]);
	assert.deepEqual(describeEffectLines(gamble), ['Draw 1', '4–6: Deal 12', '1–3: Lose 3 HP']);
	assert.equal(describeEffects(gamble), 'Draw 1\n4–6: Deal 12\n1–3: Lose 3 HP');
});

test('a Chance card that hits only on its top face names that one face, and a missing failure branch has no line', () => {
	const longShot = chanceCard([{ kind: 'roll', sides: 20, hitsOn: 20, success: [{ kind: 'damage', amount: 20 }, { kind: 'draw', amount: 1 }] }]);
	assert.deepEqual(describeEffectLines(longShot), ['20: Deal 20, draw 1']);
});

test('a one-face failure range names that one face', () => {
	const coinFlip = chanceCard([{ kind: 'roll', sides: 4, hitsOn: 2, success: [{ kind: 'defend', amount: 5 }], failure: [{ kind: 'loseHp', amount: 1 }] }]);
	assert.deepEqual(describeEffectLines(coinFlip), ['2–4: Block 5', '1: Lose 1 HP']);
});

test('unconditional effects after the Roll still read first', () => {
	const card = chanceCard([
		{ kind: 'roll', sides: 8, hitsOn: 5, success: [{ kind: 'heal', amount: 4 }] },
		{ kind: 'defend', amount: 3 }
	]);
	assert.deepEqual(describeEffectLines(card), ['Block 3', '5–8: Heal 4']);
});

test('a Chance card in hand carries a die badge: die size, Hit number, rounded odds and glyph', () => {
	const gamble = chanceCard([{ kind: 'roll', sides: 6, hitsOn: 4, success: [{ kind: 'damage', amount: 12 }], failure: [{ kind: 'loseHp', amount: 3 }] }]);
	const chanceCards = new Map([...cards, [gamble.id, gamble]]);
	const [chance, plain] = computeHandCards({ view: viewWithHand(['gamble', 'ember']), seat: 0, validActions: [], cards: chanceCards, interaction: NO_HAND_INTERACTION });
	assert.deepEqual(chance!.badge, { sides: 6, hitsOn: 4, odds: 50, glyph: 'square' });
	assert.equal(chance!.summary, '4–6: Deal 12\n1–3: Lose 3 HP');
	assert.equal(plain!.badge, null);
});

test('badge odds round the share of hitting faces to a whole percent', () => {
	const odds = (sides: 4 | 6 | 8 | 10 | 12 | 20, hitsOn: number) => dieBadge({ kind: 'roll', sides, hitsOn, success: [{ kind: 'draw', amount: 1 }] }).odds;
	assert.equal(odds(6, 5), 33);
	assert.equal(odds(6, 3), 67);
	assert.equal(odds(20, 20), 5);
	assert.equal(odds(8, 2), 88);
});

test('the badge glyph matches the die: d4 triangle, d6 square, d8 diamond, larger dice hexagonal', () => {
	const glyph = (sides: 4 | 6 | 8 | 10 | 12 | 20) => dieBadge({ kind: 'roll', sides, hitsOn: 2, success: [{ kind: 'draw', amount: 1 }] }).glyph;
	assert.deepEqual([4, 6, 8, 10, 12, 20].map(sides => glyph(sides as 4)), ['triangle', 'square', 'diamond', 'hexagon', 'hexagon', 'hexagon']);
});

test('a combo card\'s summary reads its action, then condition and combo version', () => {
	const withCombo = (combo: NonNullable<CardDefinition['combo']>, action: CardDefinition['action'] = []): CardDefinition =>
		({ id: 'x', name: 'X', colour: 'red', actionCost: 1, action, combo });
	assert.equal(describeEffects(withCombo({
		key: 'strike',
		conditions: [{ type: 'selfHpBelow', threshold: 0.5 }],
		effect: { kind: 'damageAll', amount: 8 },
		expiresAfterTurn: 1
	}, [{ kind: 'damage', amount: 10 }])), 'Deal 10\nRequires: below 50% HP · Combo: Deal 8 to all enemies');
	assert.equal(describeEffects(withCombo({
		key: 'strike',
		conditions: [{ type: 'didNotDefendLastTurn' }, { type: 'selfHpBelow', threshold: 0.25 }],
		effect: { kind: 'damage', amount: 6 },
		expiresAfterTurn: 1
	})), 'Requires: did not defend last turn, below 25% HP · Combo: Deal 6');
	assert.equal(describeEffects(withCombo({ key: 'strike', conditions: [], effect: { kind: 'damage', amount: 6 }, expiresAfterTurn: 1 })), 'Combo: Deal 6');
});

test('a seat whose combatant carries no hand has no hand cards', () => {
	assert.deepEqual(handCards(makeView(0)), []);
});

test('rows the server lists as available are playable with no disabled reason', () => {
	const [card] = handCards(viewWithHand(['ember']), [
		{ cardIndex: 0, availableRows: ['action', 'stage'], unavailableReasons: {}, targetIndices: { action: [], stage: [] } }
	]);
	assert.deepEqual(card!.rows.action, { cost: 1, playable: true, disabledReason: null });
	assert.deepEqual(card!.rows.stage, { cost: 1, playable: true, disabledReason: null });
});

test('unavailable rows are disabled with their server-provided reason', () => {
	const [card] = handCards(viewWithHand(['ember']), [
		{ cardIndex: 0, availableRows: ['stage'], unavailableReasons: { action: 'insufficient_resource' }, targetIndices: { action: [], stage: [] } }
	]);
	assert.deepEqual(card!.rows.action, { cost: 1, playable: false, disabledReason: 'insufficient_resource' });
	assert.equal(card!.rows.stage.playable, true);
});

test('every server rejection reason carries through as the row\'s disabled reason', () => {
	const reasons = ['battle_over', 'out_of_turn', 'invalid_card_index', 'row_unavailable', 'insufficient_resource', 'invalid_target', 'condition_unmet', 'combo_blocked', 'disarmed', 'taunted'] as const;
	for (const reason of reasons) {
		const [card] = handCards(viewWithHand(['ember']), [
			{ cardIndex: 0, availableRows: [], unavailableReasons: { action: reason, stage: reason }, targetIndices: { action: [], stage: [] } }
		]);
		assert.equal(card!.rows.action.disabledReason, reason);
		assert.equal(card!.rows.stage.disabledReason, reason);
	}
});

test('a card with no valid action, or an unavailable row with no reason, reads as out of turn', () => {
	const [noAction, noReason] = handCards(viewWithHand(['ember', 'ember']), [
		{ cardIndex: 1, availableRows: [], unavailableReasons: {}, targetIndices: { action: [], stage: [] } }
	]);
	assert.deepEqual(noAction!.rows.action, { cost: 1, playable: false, disabledReason: 'out_of_turn' });
	assert.equal(noReason!.rows.stage.disabledReason, 'out_of_turn');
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
	const validActions: ValidAction[] = [{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [], stage: [] } }];
	const model = computeBattleViewModel({ view, turnMsRemaining: null, seat: 0, lastPlayedCards: NO_LAST_PLAYED_CARDS, lastRolls: NO_LAST_ROLLS, cards, classes, validActions, handInteraction: NO_HAND_INTERACTION });
	assert.deepEqual(model.hand, handCards(view, validActions));
});

// --- targeting ---

const twoTargets: ValidAction[] = [{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [1, 2], stage: [1, 2] } }];

test('selecting a card with multiple valid targets enters targeting mode without submitting', () => {
	const { state, intent } = selectCardToPlay(twoTargets, 0, 'action');
	assert.deepEqual(state, { isTargeting: true, cardIndex: 0, row: 'action', validTargets: [1, 2] });
	assert.equal(intent, null);
});

test('selecting a card with a single valid target submits against it without targeting', () => {
	const oneTarget: ValidAction[] = [{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [1], stage: [1] } }];
	assert.deepEqual(selectCardToPlay(oneTarget, 0, 'action'), {
		state: NOT_TARGETING,
		intent: { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 1 }
	});
});

test('selecting an untargeted card submits with no target', () => {
	const noTargets: ValidAction[] = [{ cardIndex: 1, availableRows: ['stage'], unavailableReasons: {}, targetIndices: { action: [], stage: [] } }];
	assert.deepEqual(selectCardToPlay(noTargets, 1, 'stage'), {
		state: NOT_TARGETING,
		intent: { kind: 'PLAY_CARD', cardIndex: 1, row: 'stage' }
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

// --- drag-to-play ---

test('a hand card is drag-eligible exactly when its action row is playable', () => {
	const [actionOnly, stageOnly, none] = handCards(viewWithHand(['ember', 'ember', 'ember']), [
		{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [], stage: [] } },
		{ cardIndex: 1, availableRows: ['stage'], unavailableReasons: { action: 'insufficient_resource' }, targetIndices: { action: [], stage: [] } }
	]);
	assert.equal(isDragEligible(actionOnly!), true);
	assert.equal(isDragEligible(stageOnly!), false);
	assert.equal(isDragEligible(none!), false);
});

const dragActions: ValidAction[] = [
	{ cardIndex: 0, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [1, 2], stage: [1, 2] } },
	{ cardIndex: 1, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [], stage: [] } },
	{ cardIndex: 2, availableRows: ['stage'], unavailableReasons: { action: 'insufficient_resource' }, targetIndices: { action: [1], stage: [1] } },
	{ cardIndex: 3, availableRows: ['action', 'stage'], unavailableReasons: {}, targetIndices: { action: [1], stage: [1] } }
];

const panel = (combatantIndex: number): DropTarget => ({ kind: 'panel', combatantIndex });
const COMBO_STRIP: DropTarget = { kind: 'combo-strip' };

test('dropping a card on a legal target panel plays its action row against that target', () => {
	assert.deepEqual(resolveCardDrop(dragActions, 0, panel(2), 0), { kind: 'PLAY_CARD', cardIndex: 0, row: 'action', targetIndex: 2 });
});

test('dropping a card on a panel that is not one of its targets, or on no panel, plays nothing', () => {
	assert.equal(resolveCardDrop(dragActions, 0, panel(0), 0), null);
	assert.equal(resolveCardDrop(dragActions, 0, null, 0), null);
});

test('an untargeted card plays with no target only when dropped on the seat\'s own panel', () => {
	assert.deepEqual(resolveCardDrop(dragActions, 1, panel(0), 0), { kind: 'PLAY_CARD', cardIndex: 1, row: 'action' });
	assert.equal(resolveCardDrop(dragActions, 1, panel(1), 0), null);
	assert.equal(resolveCardDrop(dragActions, 1, null, 0), null);
});

test('a card whose action row is unavailable, or with no valid action, plays nothing wherever it drops', () => {
	assert.equal(resolveCardDrop(dragActions, 2, panel(1), 0), null);
	assert.equal(resolveCardDrop(dragActions, 5, panel(0), 0), null);
});

test('dropping a card on the combo strip stages its stage row with no target', () => {
	assert.deepEqual(resolveCardDrop(dragActions, 3, COMBO_STRIP, 0), { kind: 'PLAY_CARD', cardIndex: 3, row: 'stage' });
});

test('dropping a card whose stage row is unplayable on the combo strip plays nothing', () => {
	assert.equal(resolveCardDrop(dragActions, 0, COMBO_STRIP, 0), null);
	assert.equal(resolveCardDrop(dragActions, 5, COMBO_STRIP, 0), null);
});

test('starting a drag cancels click-then-click targeting without submitting', () => {
	assert.deepEqual(startCardDrag(), { state: NOT_TARGETING, intent: null });
});

// --- aim line ---

test('the aim line snaps to a hovered valid target', () => {
	assert.deepEqual(snapAimTarget([panel(1), panel(2)], panel(2)), panel(2));
	assert.deepEqual(snapAimTarget([panel(0), COMBO_STRIP], COMBO_STRIP), COMBO_STRIP);
});

test('the aim line falls back to the first valid target when hovering an invalid target or nothing', () => {
	assert.deepEqual(snapAimTarget([panel(1), panel(2)], panel(0)), panel(1));
	assert.deepEqual(snapAimTarget([panel(1), panel(2)], COMBO_STRIP), panel(1));
	assert.deepEqual(snapAimTarget([panel(1), panel(2)], null), panel(1));
});

test('there is no aim line without valid targets, as when not targeting', () => {
	assert.equal(snapAimTarget([], panel(1)), null);
	assert.equal(snapAimTarget([], null), null);
});

test('a dragged card\'s valid drops are its target panels, or the own panel when untargeted, plus the combo strip when that row plays', () => {
	assert.deepEqual(validDropTargets(dragActions, 0, 0), [panel(1), panel(2)]);
	assert.deepEqual(validDropTargets(dragActions, 1, 0), [panel(0)]);
	assert.deepEqual(validDropTargets(dragActions, 2, 0), [COMBO_STRIP]);
	assert.deepEqual(validDropTargets(dragActions, 3, 0), [panel(1), COMBO_STRIP]);
	assert.deepEqual(validDropTargets(dragActions, 5, 0), []);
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

// --- event feedback ---

function effectsFor(event: unknown, view: BattleView = makeView(0)): VisualEffectRequest[] {
	return computeVisualEffects({ event, index: 1, batchIndex: 3 }, computeCombatantPanels(view, 0, classes), view.combatants.map(c => c.name));
}

const heroTarget = { index: 0, region: { kind: 'own-cluster', slot: 0 } } as const;

test('every played event emits a log entry with its batch position', () => {
	assert.deepEqual(effectsFor({ type: 'TurnStarted' }), [{ kind: 'log', text: '#3.1 TurnStarted' }]);
	assert.deepEqual(effectsFor('opaque'), [{ kind: 'log', text: '#3.1 opaque' }]);
});

test('unblocked damage emits a damage float of the full amount on the target panel', () => {
	assert.deepEqual(effectsFor({ type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 7, blocked: 0, cause: 'damage' }), [
		{ kind: 'log', text: '#3.1 DamageDealt (7)' },
		{ kind: 'float', tone: 'damage', text: '-7', target: heroTarget }
	]);
});

test('partially blocked damage floats its amount, already the HP lost after block', () => {
	const effects = effectsFor({ type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 5, blocked: 2, cause: 'damage' });
	assert.deepEqual(effects[1], { kind: 'float', tone: 'damage', text: '-5', target: heroTarget });
});

test('damage floats its full amount whatever block absorbed', () => {
	const effects = effectsFor({ type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 7, blocked: 7, cause: 'damage' });
	assert.deepEqual(effects[1], { kind: 'float', tone: 'damage', text: '-7', target: heroTarget });
});

test('damage fully absorbed by block, with no HP lost, floats as blocked', () => {
	const effects = effectsFor({ type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 0, blocked: 7, cause: 'damage' });
	assert.deepEqual(effects[1], { kind: 'float', tone: 'damage', text: 'blocked', target: heroTarget });
});

test('damage that neither hurt nor hit block floats nothing', () => {
	assert.equal(effectsFor({ type: 'DamageDealt', sourceIndex: 1, targetIndex: 0, amount: 0, blocked: 0, cause: 'damage' }).length, 1);
});

test('HP loss logs who lost it and floats the loss on the player\'s own panel', () => {
	assert.deepEqual(effectsFor({ type: 'DamageDealt', sourceIndex: 0, targetIndex: 0, amount: 3, blocked: 0, cause: 'hpLoss' }), [
		{ kind: 'log', text: '#3.1 Hero loses 3 HP' },
		{ kind: 'float', tone: 'damage', text: '-3', target: heroTarget }
	]);
});

test('HP loss by a combatant with no name to hand logs them by seat', () => {
	const effects = computeVisualEffects({ event: { type: 'DamageDealt', sourceIndex: 4, targetIndex: 4, amount: 2, blocked: 0, cause: 'hpLoss' }, index: 1, batchIndex: 3 }, [], []);
	assert.deepEqual(effects, [{ kind: 'log', text: '#3.1 Combatant 4 loses 2 HP' }]);
});

test('a roll logs the roller, die, face and Hit number, and floats nothing', () => {
	assert.deepEqual(effectsFor({ type: 'DieRolled', combatantIndex: 1, cardId: 'gamble', sides: 6, hitsOn: 4, value: 5, success: true }), [
		{ kind: 'log', text: '#3.1 Goblin: d6 → 5 (4+) HIT' }
	]);
	assert.deepEqual(effectsFor({ type: 'DieRolled', combatantIndex: 0, cardId: 'gamble', sides: 20, hitsOn: 11, value: 3, success: false }), [
		{ kind: 'log', text: '#3.1 Hero: d20 → 3 (11+) MISS' }
	]);
});

test('other amount events float a positive effect, addressing the target by id when no index is given', () => {
	assert.deepEqual(effectsFor({ type: 'BlockGained', targetId: 'goblin', amount: 4 }), [
		{ kind: 'log', text: '#3.1 BlockGained (4)' },
		{ kind: 'float', tone: 'effect', text: '+4', target: { index: 1, region: { kind: 'enemy-row', slot: 0 } } }
	]);
});

test('a turn-end discard logs how many cards went to discard, with no float', () => {
	assert.deepEqual(effectsFor({ type: 'HandDiscarded', combatantIndex: 0, cardIds: ['attack', 'defend', 'ember'] }), [{ kind: 'log', text: '#3.1 HandDiscarded (3)' }]);
	assert.deepEqual(effectsFor({ type: 'HandDiscarded', combatantIndex: 1, cardIds: ['attack'] }), [{ kind: 'log', text: '#3.1 HandDiscarded (1)' }]);
});

test('an event with no amount, or whose target has no panel, emits only its log entry', () => {
	assert.equal(effectsFor({ type: 'CardPlayed', combatantIndex: 0, cardId: 'x' }).length, 1);
	assert.equal(effectsFor({ type: 'BlockGained', targetId: 'nobody', amount: 4 }).length, 1);
	const goblinDead = makeView(0, { combatants: [makeView(0).combatants[0]!, combatant({ id: 'goblin', name: 'Goblin', team: 1, alive: false })] });
	assert.equal(effectsFor({ type: 'DamageDealt', sourceIndex: 0, targetIndex: 1, amount: 3, blocked: 0, cause: 'damage' }, goblinDead).length, 1);
});

test('a taunted card reads as unplayable with a readable reason', () => {
	const [taunted, free, disarmed] = handCards(viewWithHand(['ember', 'ember', 'ember']), [
		{ cardIndex: 0, availableRows: [], unavailableReasons: { action: 'taunted' }, targetIndices: { action: [], stage: [] } },
		{ cardIndex: 1, availableRows: ['action'], unavailableReasons: {}, targetIndices: { action: [], stage: [] } },
		{ cardIndex: 2, availableRows: [], unavailableReasons: { action: 'disarmed' }, targetIndices: { action: [], stage: [] } }
	]);
	assert.equal(taunted!.disabledNote, 'Taunted: cannot play attack-all');
	assert.equal(free!.disabledNote, '');
	assert.equal(disarmed!.disabledNote, 'Disarmed: cannot play damage cards');
});
