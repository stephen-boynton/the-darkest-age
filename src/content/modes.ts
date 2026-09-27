import type { CombatantSpec, Mode } from '../rules/types.js';
export type { CombatantSpec };

/**
 * A mode's combatant as authored. `deck` is optional and only a preference:
 * decks come and go in the card editor, so an absent or deleted deck falls
 * back to a default chosen from whatever decks exist (see `defaultDeckFor`).
 */
export type ModeCombatantSpec = Omit<CombatantSpec, 'deck'> & { deck?: string };

export const modeSpecs: Record<Mode, ModeCombatantSpec[]> = {
  pve: [{ id: 'player', name: 'Player', team: 0, controller: 'human', maxHp: 40, energy: 3 }, { id: 'enemy', name: 'Enemy', team: 1, controller: 'ai', maxHp: 40, energy: 3 }],
  coop: [{ id: 'warden', name: 'Warden', team: 0, controller: 'human', maxHp: 35, energy: 3 }, { id: 'pyre', name: 'Pyre', team: 0, controller: 'human', maxHp: 35, energy: 3 }, { id: 'wight', name: 'Wight', team: 1, controller: 'ai', maxHp: 90, energy: 4 }],
  pvp: [{ id: 'north', name: 'North', team: 0, controller: 'human', maxHp: 40, energy: 3 }, { id: 'south', name: 'South', team: 1, controller: 'human', maxHp: 40, energy: 3 }]
};

/** Enemies the Host adds in the room lobby join the enemy team with these stats. */
export const ADDED_ENEMY_TEAM = 1;
export const ADDED_ENEMY_STATS = { maxHp: 40, energy: 3 } as const;
