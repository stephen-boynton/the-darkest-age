import type { Controller, Mode } from '../rules/types.js';
export interface CombatantSpec { id: string; name: string; team: number; controller: Controller; maxHp: number; energy: number; deck: string; }
export const modeSpecs: Record<Mode, CombatantSpec[]> = {
  pve: [{ id: 'player', name: 'Player', team: 0, controller: 'human', maxHp: 40, energy: 3, deck: 'player_starter' }, { id: 'enemy', name: 'Enemy', team: 1, controller: 'ai', maxHp: 40, energy: 3, deck: 'enemy_starter' }],
  coop: [{ id: 'warden', name: 'Warden', team: 0, controller: 'human', maxHp: 35, energy: 3, deck: 'coop_skirmish' }, { id: 'pyre', name: 'Pyre', team: 0, controller: 'human', maxHp: 35, energy: 3, deck: 'coop_skirmish' }, { id: 'wight', name: 'Wight', team: 1, controller: 'ai', maxHp: 90, energy: 4, deck: 'enemy_starter' }],
  pvp: [{ id: 'north', name: 'North', team: 0, controller: 'human', maxHp: 40, energy: 3, deck: 'shared_skirmish' }, { id: 'south', name: 'South', team: 1, controller: 'human', maxHp: 40, energy: 3, deck: 'shared_skirmish' }]
};
