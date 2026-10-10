import type { ScoringWeights } from './ai-profiles.js';
import { hitChance } from './roll.js';
import { STATUS_BEHAVIOURS, incomingDamage, vulnerableTag } from './statuses.js';
import { cardTags, hasTag } from './tags.js';
import type { BattleState, CardDefinition, Combatant, ComboKey, ComboScope, ComboSlot, Effect, Status } from './types.js';
import { computeValidActions } from './valid-actions.js';

/** A plan's end-of-turn score: `outcome` orders first (2 won, 1 not lost, 0 lost), then the weighted `value`. */
export interface PlanScore { outcome: number; value: number }

/** Positive when `a` is the better score, negative when `b` is, zero on a tie. */
export function compareScores(a: PlanScore, b: PlanScore): number {
  return a.outcome - b.outcome || a.value - b.value;
}

/** What the scoring reads besides the two states. */
export interface ScoringContext {
  cards: ReadonlyMap<string, CardDefinition>;
  comboScope: ComboScope;
  weights: ScoringWeights;
  /** The rules config's percentage per Vulnerable stack, for the damage allies expect to take. */
  vulnerablePercentPerStack: number;
}

/**
 * Scores the state a plan leaves at the planner's own end of turn, against the state it planned from. Reads
 * only what the planner may see: hp, block, statuses, energy and slots, and each combatant's card multiset
 * (never its order).
 */
export function scoreEndOfTurn(root: BattleState, leaf: BattleState, actorIndex: number, context: ScoringContext): PlanScore {
  const { weights } = context;
  const team = root.combatants[actorIndex]!.team;
  const outcome = leaf.winnerTeam === null ? 1 : leaf.winnerTeam === team ? 2 : 0;
  let enemyHpLost = 0, enemiesKilled = 0, ownHp = 0, alliesLost = 0, blockStanding = 0, statusValue = 0;
  root.combatants.forEach((before, index) => {
    const after = leaf.combatants[index]!;
    if (!before.alive) return;
    if (before.team !== team) {
      enemyHpLost += before.hp - Math.max(after.hp, 0);
      if (!after.alive) { enemiesKilled++; return; }
      statusValue -= statusesValue(after);
      return;
    }
    if (!after.alive) { alliesLost++; return; }
    const threat = enemyThreat(leaf, after, context);
    ownHp += after.hp;
    blockStanding += Math.min(Math.max(after.block, 0), threat);
    statusValue += statusesValue(after);
    if (after.hp - expectedLoss(after, threat) <= 0) alliesLost++;
  });
  // This seat's own staged slots; an ally's slot it pairs with pays off as the combo's effects instead.
  const actor = leaf.combatants[actorIndex]!;
  const stagedValue = actor.alive
    ? leaf.comboSlots.filter(slot => slot.ownerIndex === actorIndex).reduce((sum, slot) => sum + slotValue(leaf, actor, slot, context), 0)
    : 0;
  const value = weights.enemyHpLost * enemyHpLost + weights.enemiesKilled * enemiesKilled
    + weights.ownHp * ownHp - weights.alliesLost * alliesLost + weights.blockStanding * blockStanding
    + weights.statusValue * statusValue + weights.stagedSynergy * stagedValue
    - weights.unspentEnergy * unspentEnergy(leaf, actorIndex, context);
  return { outcome, value };
}

/** HP an ally is expected to lose before its next turn: the enemies' threat through its block, plus its poison tick. */
function expectedLoss(ally: Combatant, threat: number): number {
  const poison = ally.statuses.poison;
  const tick = poison && poison.duration > 0 ? Math.max(poison.amount, 0) : 0;
  return Math.max(threat - Math.max(ally.block, 0), 0) + tick;
}

/**
 * The expected remaining value of a combatant's statuses, good for it when positive: poison is the damage it
 * has left to deal (amount a turn over its duration, capped at the combatant's hp), strength and frail are
 * their amount over their duration, taken as one hit or one block a turn, and each Vulnerable is its stacks over
 * its duration, taken as one amplified hit a turn.
 */
function statusesValue(combatant: Combatant): number {
  const remaining = (status: Status | undefined): number => status && status.duration > 0 ? status.amount * status.duration : 0;
  const vulnerable = Object.entries(combatant.statuses)
    .reduce((sum, [key, status]) => vulnerableTag(key) === undefined ? sum : sum + remaining(status), 0);
  return -Math.min(remaining(combatant.statuses.poison), Math.max(combatant.hp, 0))
    + remaining(combatant.statuses.strength) - remaining(combatant.statuses.frail) - vulnerable;
}

/**
 * The expected value of the planner's staged slot: its card's combo version if an ally is likely to draw a
 * card sharing its combo key to pair with it, else its normal action when it expires. A slot staged this turn
 * is stale by the owner's next turn, so only an ally can pair with it.
 */
function slotValue(state: BattleState, owner: Combatant, slot: ComboSlot, context: ScoringContext): number {
  const card = context.cards.get(slot.cardId);
  if (!card?.combo) return 0;
  const action = effectsValue(state, owner, card.action, context);
  const combo = effectsValue(state, owner, [card.combo.effect], context);
  const pairing = Math.min(1, state.combatants.reduce((chance, partner) =>
    partner === owner || !partner.alive || partner.team !== owner.team ? chance : chance + drawChance(partner, slot.key, context.cards), 0));
  return pairing * combo + (1 - pairing) * action;
}

/** Roughly how likely `partner` is to draw a card with combo key `key` next turn: its share of the pool times its draw. */
function drawChance(partner: Combatant, key: ComboKey, cards: ReadonlyMap<string, CardDefinition>): number {
  const pool = [...partner.deck, ...partner.discard, ...partner.hand];
  if (pool.length === 0) return 0;
  const matching = pool.filter(cardId => cards.get(cardId)?.combo?.key === key).length;
  return Math.min(1, (partner.handDraw * matching) / pool.length);
}

/** What effects from `source` are worth, in the scoring's own terms, if they fire at their default targets. */
function effectsValue(state: BattleState, source: Combatant, effects: readonly Effect[], context: ScoringContext): number {
  const { weights } = context;
  const enemies = state.combatants.filter(c => c.alive && c.team !== source.team).length;
  let value = 0;
  for (const effect of effects) {
    switch (effect.kind) {
      case 'damage': value += weights.enemyHpLost * effect.amount; break;
      case 'damageAll': value += weights.enemyHpLost * effect.amount * enemies; break;
      case 'defend': case 'defendOther': case 'shieldTeam': value += weights.blockStanding * effect.amount; break;
      case 'heal': value += weights.ownHp * effect.amount; break;
      case 'poison': case 'strength': case 'vulnerable': value += weights.statusValue * effect.amount * effect.duration; break;
      case 'frail': value -= weights.statusValue * effect.amount * effect.duration; break;
      case 'loseHp': value -= weights.ownHp * effect.amount; break;
      case 'roll': {
        const chance = hitChance(effect.sides, effect.hitsOn);
        value += chance * effectsValue(state, source, effect.success, context)
          + (1 - chance) * effectsValue(state, source, effect.failure ?? [], context);
        break;
      }
      case 'draw': case 'disarm': case 'taunt': case 'tauntAll': break;
    }
  }
  return value;
}

/** Energy the planner leaves unspent while it still had a play it could afford; zero once the battle is over. */
function unspentEnergy(leaf: BattleState, actorIndex: number, { cards, comboScope }: ScoringContext): number {
  const actor = leaf.combatants[actorIndex]!;
  if (leaf.winnerTeam !== null || !actor.alive || actor.energy <= 0) return 0;
  const playable = computeValidActions(leaf, cards, comboScope, actorIndex).some(action => action.availableRows.length > 0);
  return playable ? actor.energy : 0;
}

/**
 * The damage the living enemies of `ally` are expected to deal it in their next turns, summed as if every hit
 * lands on it: each draws `handDraw` cards from its whole card multiset and plays as many as its energy
 * affords on average. Each hit is amplified by the ally's Vulnerable to the attacking card's tags.
 */
function enemyThreat(state: BattleState, ally: Combatant, context: ScoringContext): number {
  let threat = 0;
  for (const enemy of state.combatants) {
    if (enemy.alive && enemy.team !== ally.team) threat += expectedTurnDamage(enemy, ally, context);
  }
  return threat;
}

function expectedTurnDamage(enemy: Combatant, target: Combatant, { cards, vulnerablePercentPerStack }: ScoringContext): number {
  // Disarm lasts through its holder's next turn, when it can play none of its damage cards.
  if (enemy.statuses.disarm) return 0;
  const pool = [...enemy.deck, ...enemy.discard, ...enemy.hand];
  if (pool.length === 0) return 0;
  const strength = enemy.statuses.strength?.amount ?? 0;
  let damage = 0, cost = 0;
  for (const cardId of pool) {
    const card = cards.get(cardId);
    if (!card) continue;
    cost += card.actionCost;
    // Strength boosts only melee hits.
    const bonus = hasTag(card, 'melee') ? strength : 0;
    for (const effect of card.action) {
      if (effect.kind === 'damage' || effect.kind === 'damageAll') {
        damage += incomingDamage(target, Math.max(effect.amount + bonus, 0), cardTags(card), vulnerablePercentPerStack, STATUS_BEHAVIOURS);
      }
    }
  }
  const meanCost = cost / pool.length;
  const plays = meanCost > 0 ? Math.min(enemy.handDraw, enemy.maxEnergy / meanCost) : enemy.handDraw;
  return (damage / pool.length) * plays;
}
