import type { TurnPlanProfile } from './ai-profiles.js';
import { beliefState } from './belief-state.js';
import { compareScores, scoreEndOfTurn, type PlanScore } from './plan-scoring.js';
import { resolve, resolveForcedRoll } from './resolve.js';
import { hitChance, rollOf } from './roll.js';
import { defaultComboScope, defaultVulnerablePercentPerStack } from './types.js';
import type { BattleState, CardDefinition, Intent, RollEffect, RulesConfig } from './types.js';
import { computeValidActions } from './valid-actions.js';

/**
 * A position in the search's DAG: every play expanded from it, and the plan value backed up from them.
 * Positions reached by different plays, or by different Roll outcomes, are one shared node.
 */
interface Position {
  state: BattleState;
  /** The position's own score: what ending the turn here is worth. */
  score: PlanScore;
  /** The root play whose line of certain plays first reached this position; null past a Roll outcome. */
  first: Intent | null;
  plays: Play[];
  backedUp?: PlanValue;
  /** Set while this position's value is being backed up, to cut a cycle of merged positions. */
  visiting?: boolean;
}

/** An expanded play: one outcome for an ordinary play, success and failure for a Roll. */
interface Play {
  /** The root play this play is credited to, for tie-breaking; null past a Roll outcome. */
  credit: Intent | null;
  outcomes: Array<{ chance: number; child: Position }>;
}

/**
 * A plan's backed-up value: its expected score, and the first step it credits. Without a Roll the credit
 * is the first step of the plan that reached the scored position first, exactly as a best-leaf search keeps it.
 */
interface PlanValue { score: PlanScore; first: Intent | null }

/** What one decision's search found: the intent to play, the expected score of its plan and the `resolve` calls made. */
export interface TurnSearch { intent: Intent; value: PlanScore; resolves: number }

/**
 * The turn planner: considers every distinct way to play out the rest of the active combatant's turn, scores
 * the state each plan leaves at its own end of turn, and returns the first step of the best plan. It reaches
 * decisions only through the shared valid actions and `resolve`, so it never attempts an illegal play, and
 * it re-plans on every call, holding no plan state between calls. It plans on the belief state, never the
 * real one, so it can't know anyone's upcoming draws or rolls.
 *
 * The search runs depth by depth. Plays that reach the same position are merged, so the work goes to
 * distinct outcomes. It is bounded by `nodeBudget`, a count of `resolve` calls, never by time: when a depth
 * has more plays to try than the budget has left, only its best-scoring positions are expanded (the
 * SabberStone `OptionNode` width cap), and once the budget is spent the best plan found so far is played.
 *
 * A Roll play is resolved twice, forced to success and to failure, and is worth the chance-weighted mean of
 * the best plan after each outcome; a position is worth the best of its plays and ending the turn there
 * (expectimax, ADR 0007). Without a Roll in play this is exactly the best plan reached.
 */
export function planTurn(real: BattleState, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig, profile: TurnPlanProfile): Intent {
  return searchTurn(real, cards, config, profile).intent;
}

/** The turn planner's search, with the expected score of the chosen plan and the budget it spent. */
export function searchTurn(real: BattleState, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig, profile: TurnPlanProfile): TurnSearch {
  const state = beliefState(real);
  const actorIndex = state.activeIndex;
  const context = { cards, comboScope: defaultComboScope(config), weights: profile.weights, vulnerablePercentPerStack: defaultVulnerablePercentPerStack(config) };
  const position = (at: BattleState, first: Intent | null): Position =>
    ({ state: at, score: scoreEndOfTurn(state, at, actorIndex, context), first, plays: [] });
  const root = position(state, END_TURN);
  const memo = new Map([[positionKey(state), root]]);
  let layer = [root];
  let budget = profile.nodeBudget;
  while (layer.length > 0 && budget > 0) {
    const plays = layer.map(node => candidatePlays(node.state, cards, config).map(intent => ({ intent, roll: rollPlayed(node.state, intent, cards) })));
    const next: Position[] = [];
    for (const index of widthCapped(layer, plays.map(list => list.reduce((sum, { roll }) => sum + rollCost(roll), 0)), budget)) {
      const node = layer[index]!;
      for (const { intent, roll } of plays[index]!) {
        if (budget === 0) break;
        // A Roll is expanded whole, both outcomes, or not at all.
        if (budget < rollCost(roll)) continue;
        budget -= rollCost(roll);
        const credit = node === root ? intent : node.first;
        const outcomes = roll
          ? ([['success', hitChance(roll.sides, roll.hitsOn)], ['failure', 1 - hitChance(roll.sides, roll.hitsOn)]] as const)
            .map(([outcome, chance]) => ({ chance, state: resolveForcedRoll(node.state, intent, cards, outcome, config).state }))
          : [{ chance: 1, state: resolve(node.state, intent, cards, config).state }];
        node.plays.push({
          credit,
          outcomes: outcomes.map(({ chance, state: reached }) => {
            const first = roll ? null : credit;
            if (reached.phase !== 'MAIN' || reached.activeIndex !== actorIndex) return { chance, child: position(reached, first) };
            const key = positionKey(reached);
            const known = memo.get(key);
            if (known) return { chance, child: known };
            const child = position(reached, first);
            memo.set(key, child);
            next.push(child);
            return { chance, child };
          })
        });
      }
    }
    layer = next;
  }
  const best = backUp(root);
  // A credited first step reaches the best plan through certain plays alone, so it is worth the best value.
  // Past a Roll there is no such step: take the best root option, ties to the stable order.
  const intent = best.first ?? root.plays
    .map(play => ({ score: playValue(play).score, first: play.credit }))
    .reduce((chosen, option) => betterValue(option, chosen), { score: root.score, first: END_TURN }).first!;
  return { intent, value: best.score, resolves: profile.nodeBudget - budget };
}

const END_TURN: Intent = { kind: 'END_TURN' };

/** The budget a play costs: one `resolve` per outcome, so a Roll costs 2. */
function rollCost(roll: RollEffect | undefined): number {
  return roll ? 2 : 1;
}

/** The Roll a play rolls: the played card's, when it is played from the action row. */
function rollPlayed(state: BattleState, intent: Intent, cards: ReadonlyMap<string, CardDefinition>): RollEffect | undefined {
  if (intent.kind !== 'PLAY_CARD' || intent.row !== 'action') return undefined;
  return rollOf(cards.get(state.combatants[state.activeIndex]!.hand[intent.cardIndex]!));
}

/** A position's value: the best of ending the turn there and each of its plays. Memoized on the shared node. */
function backUp(node: Position): PlanValue {
  if (node.backedUp) return node.backedUp;
  const own = { score: node.score, first: node.first };
  // A free play can loop back to a position on the path here (a draw that redraws itself): the loop ends at its own score.
  if (node.visiting) return own;
  node.visiting = true;
  const value = node.plays.map(playValue).reduce((best, value) => betterValue(value, best), own);
  node.visiting = false;
  return (node.backedUp = value);
}

/**
 * A play's value. An ordinary play is worth its position's value, or, when that position was reached first by
 * another plan, at least its own score credited to this one. A Roll is worth the chance-weighted mean of its
 * outcomes' values, taken component-wise (outcome, then value), credited to its own plan.
 */
function playValue(play: Play): PlanValue {
  if (play.outcomes.length === 1) {
    const { child } = play.outcomes[0]!;
    return betterValue(backUp(child), { score: child.score, first: play.credit });
  }
  const score = play.outcomes.reduce((sum, { chance, child }) => {
    const { score: outcome } = backUp(child);
    return { outcome: sum.outcome + chance * outcome.outcome, value: sum.value + chance * outcome.value };
  }, { outcome: 0, value: 0 });
  return { score, first: play.credit };
}

/** The better value: higher score, then the first step first in the stable order, a credited one before none. */
function betterValue(a: PlanValue, b: PlanValue): PlanValue {
  const compared = compareScores(a.score, b.score);
  if (compared !== 0) return compared > 0 ? a : b;
  if (a.first === null) return b;
  if (b.first === null) return a;
  return compareIntents(a.first, b.first) < 0 ? a : b;
}

/**
 * The indices of the positions in a depth to expand, in depth order: all of them when their plays' costs fit
 * the budget, else the best-scoring ones whose plays fit (always at least the best one). A Roll counts as 2.
 */
function widthCapped(layer: readonly Position[], costs: readonly number[], budget: number): number[] {
  const indices = layer.map((_, index) => index);
  if (costs.reduce((sum, cost) => sum + cost, 0) <= budget) return indices;
  // Stable: among equal scores, depth order (which follows the first steps' stable order) decides.
  const byScore = [...indices].sort((a, b) => compareScores(layer[b]!.score, layer[a]!.score));
  const kept: number[] = [];
  let used = 0;
  for (const index of byScore) {
    if (kept.length > 0 && used + costs[index]! > budget) continue;
    kept.push(index);
    used += costs[index]!;
  }
  return kept.sort((a, b) => a - b);
}

/**
 * Identifies a mid-turn position for merging: the actor's hand (as a multiset), energy and the combo
 * slots, and every combatant's life, hp, block, expiring block, statuses and whether its trait is spent.
 */
function positionKey(state: BattleState): string {
  const actor = state.combatants[state.activeIndex]!;
  return JSON.stringify([
    [...actor.hand].sort(), actor.energy, state.comboSlots,
    state.combatants.map(c => [c.alive, c.hp, c.block, c.expiringBlock, c.statuses, c.traitSpent ?? false])
  ]);
}

/** Stable order: END_TURN, then plays by lowest card index, play before stage, lowest target index. */
function compareIntents(a: Intent, b: Intent): number {
  const key = (intent: Intent): number[] => intent.kind === 'END_TURN'
    ? [-1, 0, 0]
    : [intent.cardIndex, intent.row === 'action' ? 0 : 1, intent.targetIndex ?? -1];
  const [ka, kb] = [key(a), key(b)];
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i]! - kb[i]!;
  return 0;
}

/** Every legal play from a position, in the stable order: each card × available row × valid target. */
function candidatePlays(state: BattleState, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig): Intent[] {
  const plays: Intent[] = [];
  for (const action of computeValidActions(state, cards, defaultComboScope(config), state.activeIndex)) {
    for (const row of action.availableRows) {
      const targets = action.targetIndices[row];
      if (targets.length === 0) plays.push({ kind: 'PLAY_CARD', cardIndex: action.cardIndex, row });
      for (const targetIndex of targets) plays.push({ kind: 'PLAY_CARD', cardIndex: action.cardIndex, row, targetIndex });
    }
  }
  return plays;
}
