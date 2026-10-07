import { MODE_OPENINGS } from '../content/modes.js';
import type { BattleOpening } from '../rules/types.js';
import type { BalanceMatchup, BalanceRequest, BalanceSeat } from './balance.js';

/** The same seats once under each AI profile, so a skill-floor problem can be told from an overpowered class. */
function underBothProfiles(name: string, seats: ReadonlyArray<Omit<BalanceSeat, 'aiProfile'>>, opening?: BattleOpening): BalanceMatchup[] {
  return (['rules', 'planner'] as const).map(aiProfile => ({
    name: `${name} (${aiProfile})`, seats: seats.map(seat => ({ ...seat, aiProfile })), ...(opening === undefined ? {} : { opening })
  }));
}

const SEEDS = { from: 0, count: 500 };
const TURN_CAP = 60;

/** Shipped balance requests, by name: what `npm run balance <preset>` runs, and what the smoke test reuses. */
export const BALANCE_PRESETS: Readonly<Record<string, BalanceRequest>> = {
  /**
   * Calibration: a mirror should sit near 50%. Equal bonuses make round-1 initiative a coin flip, so each team
   * moves first in about half the games; first-mover advantage shows in the first-mover win rate, not the team split.
   */
  'pvp-warden-mirror': {
    matchups: underBothProfiles('pvp Warden mirror', [{ team: 0, classId: 'warden' }, { team: 1, classId: 'warden' }]),
    seeds: SEEDS, turnCap: TURN_CAP
  },
  /** The starter Chance cards against the standard Warden: a clean A/B against the mirror, so the planner profile should sit near 50%. */
  'chance-warden': {
    matchups: underBothProfiles('Chance Warden vs Warden', [{ team: 0, classId: 'warden', deckId: 'warden_chance' }, { team: 1, classId: 'warden' }]),
    seeds: SEEDS, turnCap: TURN_CAP
  },
  /** Disarm against the standard Warden: one defend swapped for Disarm, an A/B against the mirror. */
  'disarm-warden': {
    matchups: underBothProfiles('Disarm Warden vs Warden', [{ team: 0, classId: 'warden', deckId: 'warden_disarm' }, { team: 1, classId: 'warden' }]),
    seeds: SEEDS, turnCap: TURN_CAP
  },
  /** Taunt against the standard Warden: one Disarm swapped for Taunt, an A/B against the mirror. */
  'taunt-warden': {
    matchups: underBothProfiles('Taunt Warden vs Warden', [{ team: 0, classId: 'warden', deckId: 'warden_taunt' }, { team: 1, classId: 'warden' }]),
    seeds: SEEDS, turnCap: TURN_CAP
  },
  'pve-warden-vs-queen': {
    matchups: underBothProfiles('pve Warden vs Spider Queen', [{ team: 0, classId: 'warden' }, { team: 1, classId: 'spider_queen' }], MODE_OPENINGS.pve),
    seeds: SEEDS, turnCap: TURN_CAP
  },
  'coop-queen-and-spiders': {
    matchups: underBothProfiles('coop Warden + Pyrotechnik vs Queen + Baby Spiders', [
      { team: 0, classId: 'warden' }, { team: 0, classId: 'pyrotechnik' },
      { team: 1, classId: 'spider_queen' }, { team: 1, classId: 'baby_spider' }, { team: 1, classId: 'baby_spider' }
    ], MODE_OPENINGS.coop),
    seeds: SEEDS, turnCap: TURN_CAP
  }
};
