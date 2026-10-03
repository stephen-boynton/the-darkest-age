import { nextRandom } from './rng.js';
import { rollFace } from './roll.js';
import type { BattleOpening, BattleState, InitiativeEntry } from './types.js';

/** The initiative die when `RulesConfig.initiativeDie` is absent. */
export const DEFAULT_INITIATIVE_DIE = 20;

/**
 * Rolls a round's initiative from the battle rng: each living combatant, in index order, rolls a d20 (or `die`) and adds its
 * bonus. The order runs highest total first, then highest bonus. Only a group still tied on both then draws a
 * tiebreak from the rng, one draw per member in index order, groups taken highest first; the highest draw goes
 * first. `include` narrows who rolls (and so who draws tiebreaks); by default every living combatant does. Pure: the
 * input is never mutated, and the advanced rng comes back beside the order.
 */
export function rollInitiative(
  state: BattleState, die: number = DEFAULT_INITIATIVE_DIE, include: (combatantIndex: number) => boolean = () => true
): { entries: InitiativeEntry[]; rngState: number } {
  let rngState = state.rngState;
  const draw = (): number => {
    const random = nextRandom(rngState);
    rngState = random.state;
    return random.value;
  };
  const rolled: InitiativeEntry[] = [];
  state.combatants.forEach((combatant, combatantIndex) => {
    if (!combatant.alive || !include(combatantIndex)) return;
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

/**
 * Rolls round 1's order onto a working state under a battle opening, storing it and advancing the rng as
 * `applyInitiative` does. `teamFirst` rolls everyone, so the rng matches a plain roll, then moves the team's entries
 * ahead of the rest, each side keeping its rolled order. `surprise` rolls only the surprising team's living
 * combatants, so the surprised side first acts in round 2. Throws if the opening's team has no combatant.
 */
export function applyOpening(state: BattleState, die: number = DEFAULT_INITIATIVE_DIE, opening: BattleOpening = { kind: 'initiative' }): InitiativeEntry[] {
  if (opening.kind === 'initiative') return applyInitiative(state, die);
  const { team } = opening;
  if (!state.combatants.some(combatant => combatant.team === team)) throw new Error(`Opening names team ${team}, which has no combatant`);
  const onTeam = (combatantIndex: number) => state.combatants[combatantIndex]!.team === team;
  const { entries, rngState } = opening.kind === 'surprise' ? rollInitiative(state, die, onTeam) : rollInitiative(state, die);
  state.initiative = [...entries.filter(entry => onTeam(entry.combatantIndex)), ...entries.filter(entry => !onTeam(entry.combatantIndex))];
  state.rngState = rngState;
  return state.initiative;
}
