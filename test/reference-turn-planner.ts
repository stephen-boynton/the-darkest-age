// The Turn planner as it stood before Rolls (ADR 0007), frozen as a reference: with no Roll cards in play the
// expectimax planner must decide exactly as this does. Test-only; never imported by src.
import type { TurnPlanProfile } from '../src/rules/ai-profiles.js';
import { beliefState } from '../src/rules/belief-state.js';
import { compareScores, scoreEndOfTurn, type PlanScore } from '../src/rules/plan-scoring.js';
import { resolve } from '../src/rules/resolve.js';
import { defaultComboScope, defaultVulnerablePercentPerStack } from '../src/rules/types.js';
import type { BattleState, CardDefinition, Intent, RulesConfig } from '../src/rules/types.js';
import { computeValidActions } from '../src/rules/valid-actions.js';

/** A position the planner reached mid-turn, with the first step of the plan that reached it. */
interface PlanNode {
  state: BattleState;
  /** The plan's first intent; null only at the root. */
  first: Intent | null;
  score: PlanScore;
}

/**
 * The turn planner: considers every distinct way to play out the rest of the active combatant's turn, scores
 * the state each plan leaves at its own end of turn, and returns the first step of the best plan. It reaches
 * decisions only through the shared valid actions and `resolve`, so it never attempts an illegal play, and
 * it re-plans on every call, holding no plan state between calls. It plans on the belief state, never the
 * real one, so it can't know anyone's upcoming draws.
 *
 * The search runs depth by depth. Plays that reach the same position are merged, so the work goes to
 * distinct outcomes. It is bounded by `nodeBudget`, a count of `resolve` calls, never by time: when a depth
 * has more plays to try than the budget has left, only its best-scoring positions are expanded (the
 * SabberStone `OptionNode` width cap), and once the budget is spent the best plan found so far is played.
 */
export function referencePlanTurn(real: BattleState, cards: ReadonlyMap<string, CardDefinition>, config: RulesConfig, profile: TurnPlanProfile): Intent {
  const state = beliefState(real);
  const actorIndex = state.activeIndex;
  const context = { cards, comboScope: defaultComboScope(config), weights: profile.weights, vulnerablePercentPerStack: defaultVulnerablePercentPerStack(config) };
  const score = (leaf: BattleState): PlanScore => scoreEndOfTurn(state, leaf, actorIndex, context);
  let best: { score: PlanScore; first: Intent } = { score: score(state), first: { kind: 'END_TURN' } };
  let layer: PlanNode[] = [{ state, first: null, score: best.score }];
  const seen = new Set([positionKey(state)]);
  let budget = profile.nodeBudget;
  while (layer.length > 0 && budget > 0) {
    const plays = layer.map(node => candidatePlays(node.state, cards, config));
    const next: PlanNode[] = [];
    for (const index of widthCapped(layer, plays, budget)) {
      const node = layer[index]!;
      for (const play of plays[index]!) {
        if (budget === 0) break;
        budget--;
        const child = resolve(node.state, play, cards, config).state;
        const first = node.first ?? play;
        const childScore = score(child);
        // Ending the turn in a position is scored at that position: END_TURN only changes the phase.
        if (isBetter(childScore, first, best)) best = { score: childScore, first };
        if (child.phase !== 'MAIN' || child.activeIndex !== actorIndex) continue;
        const key = positionKey(child);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ state: child, first, score: childScore });
      }
    }
    layer = next;
  }
  return best.first;
}

/**
 * The indices of the positions in a depth to expand, in depth order: all of them when their plays fit the
 * budget, else the best-scoring ones whose plays fit (always at least the best one).
 */
function widthCapped(layer: readonly PlanNode[], plays: readonly Intent[][], budget: number): number[] {
  const indices = layer.map((_, index) => index);
  if (plays.reduce((sum, list) => sum + list.length, 0) <= budget) return indices;
  // Stable: among equal scores, depth order (which follows the first steps' stable order) decides.
  const byScore = [...indices].sort((a, b) => compareScores(layer[b]!.score, layer[a]!.score));
  const kept: number[] = [];
  let used = 0;
  for (const index of byScore) {
    if (kept.length > 0 && used + plays[index]!.length > budget) continue;
    kept.push(index);
    used += plays[index]!.length;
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

/** Higher score wins; a tie goes to the plan whose first step comes first in the stable order. */
function isBetter(score: PlanScore, first: Intent, best: { score: PlanScore; first: Intent }): boolean {
  const compared = compareScores(score, best.score);
  return compared > 0 || (compared === 0 && compareIntents(first, best.first) < 0);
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
      if (action.targetIndices[row].length === 0) plays.push({ kind: 'PLAY_CARD', cardIndex: action.cardIndex, row });
      for (const targetIndex of action.targetIndices[row]) plays.push({ kind: 'PLAY_CARD', cardIndex: action.cardIndex, row, targetIndex });
    }
  }
  return plays;
}
