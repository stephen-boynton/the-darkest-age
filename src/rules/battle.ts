import { shuffle } from './rng.js';
import type { BattleState, Combatant, Mode } from './types.js';

export interface BattleFactory {
  modeSpecs: Readonly<Record<Mode, readonly { id: string; name: string; team: number; controller: 'human' | 'ai'; maxHp: number; energy: number; deck: string }[]>>;
  decks: ReadonlyMap<string, readonly string[]>;
}

/** Constructs a deterministic initial battle state for a mode from a seed. Decks shuffle in specification order, chaining the battle rng. */
export function createBattle(mode: Mode, seed: number, catalog: BattleFactory): BattleState {
  const specs = catalog.modeSpecs[mode];
  if (!specs || specs.length === 0) throw new Error(`Unknown mode: ${mode}`);
  let rngState = seed >>> 0;
  const combatants: Combatant[] = specs.map(spec => {
    const deck = catalog.decks.get(spec.deck);
    if (!deck) throw new Error(`Mode ${mode} combatant ${spec.id} references unknown deck: ${spec.deck}`);
    const shuffled = shuffle(deck, rngState);
    rngState = shuffled.state;
    return {
      id: spec.id, name: spec.name, team: spec.team, controller: spec.controller, alive: true,
      hp: spec.maxHp, maxHp: spec.maxHp, energy: spec.energy, maxEnergy: spec.energy, block: 0,
      deck: shuffled.items, hand: [], discard: [], exhaust: [], statuses: {}, defended: false
    };
  });
  return {
    phase: 'MAIN', turnNumber: 1, activeIndex: 0, rngState,
    combatants, synergySlots: combatants.map(() => null), winnerTeam: null
  };
}