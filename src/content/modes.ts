import type { CombatantSeat } from './classes.js';
import type { AiProfileId, BattleOpening, Mode } from '../rules/types.js';

/** A mode's seat as authored: who sits there and which class it plays as. Stats and deck come from the class. */
export interface ModeSeat extends CombatantSeat { classId: string }

export const modeSpecs: Record<Mode, ModeSeat[]> = {
  pve: [{ id: 'player', name: 'Player', team: 0, controller: 'human', classId: 'warden' }, { id: 'enemy', name: 'Enemy', team: 1, controller: 'ai', classId: 'spider_queen' }],
  coop: [{ id: 'warden', name: 'Warden', team: 0, controller: 'human', classId: 'warden' }, { id: 'pyre', name: 'Pyre', team: 0, controller: 'human', classId: 'pyrotechnik' }, { id: 'queen', name: 'Queen', team: 1, controller: 'ai', classId: 'spider_queen' }],
  pvp: [{ id: 'north', name: 'North', team: 0, controller: 'human', classId: 'warden' }, { id: 'south', name: 'South', team: 1, controller: 'human', classId: 'warden' }]
};

/** The players' side in pve and coop. */
export const PLAYER_TEAM = 0;
/** Enemies the Host adds in the room lobby join the enemy team as this class, with its default deck. */
export const ADDED_ENEMY_TEAM = 1;
export const ADDED_ENEMY_CLASS = 'baby_spider';
/** The AI profile added enemies play; undefined means the default profile. */
export const ADDED_ENEMY_AI_PROFILE: AiProfileId | undefined = undefined;

/** How each mode's round 1 is ordered: the players act first against the AI, and pvp keeps the plain roll. */
export const MODE_OPENINGS: Record<Mode, BattleOpening> = {
  pve: { kind: 'teamFirst', team: PLAYER_TEAM },
  coop: { kind: 'teamFirst', team: PLAYER_TEAM },
  pvp: { kind: 'initiative' }
};
