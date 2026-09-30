import { nextRandom } from './rng.js';
import { rollFace } from './roll.js';
import type { BattleState, InitiativeEntry } from './types.js';

/** The initiative die when `RulesConfig.initiativeDie` is absent. */
export const DEFAULT_INITIATIVE_DIE = 20;

/**
 * Rolls a round's initiative from the battle rng: each living combatant, in index order, rolls a d20 (or `die`) and adds its
 * bonus. The order runs highest total first, then highest bonus. Only a group still tied on both then draws a
 * tiebreak from the rng, one draw per member in index order, groups taken highest first; the highest draw goes
 * first. Pure: the input is never mutated, and the advanced rng comes back beside the order.
 */
export function rollInitiative(state: BattleState, die: number = DEFAULT_INITIATIVE_DIE): { entries: InitiativeEntry[]; rngState: number } {
  let rngState = state.rngState;
  const draw = (): number => {
    const random = nextRandom(rngState);
    rngState = random.state;
    return random.value;
  };
  const rolled: InitiativeEntry[] = [];
  state.combatants.forEach((combatant, combatantIndex) => {
    if (!combatant.alive) return;
    const roll = rollFace(draw(), die);
    rolled.push({ combatantIndex, roll, bonus: combatant.initiativeBonus, total: roll + combatant.initiativeBonus });
  });
  // Array sort is stable, so each tied group keeps index order for its draws.
  rolled.sort((x, y) => y.total - x.total || y.bonus - x.bonus);

  const entries: InitiativeEntry[] = [];
  for (let start = 0; start < rolled.length;) {
    let end = start + 1;
    while (end < rolled.length && rolled[end]!.total === rolled[start]!.total && rolled[end]!.bonus === rolled[start]!.bonus) end++;
    const group = rolled.slice(start, end);
    if (group.length > 1) {
      const tiebreaks = new Map(group.map(entry => [entry, draw()]));
      group.sort((x, y) => tiebreaks.get(y)! - tiebreaks.get(x)!);
    }
    entries.push(...group);
    start = end;
  }
  return { entries, rngState };
}

/** Rolls a new round's initiative onto a working state: stores the order, advances the rng, and returns the order. */
export function applyInitiative(state: BattleState, die: number = DEFAULT_INITIATIVE_DIE): InitiativeEntry[] {
  const { entries, rngState } = rollInitiative(state, die);
  state.initiative = entries;
  state.rngState = rngState;
  return entries;
}
