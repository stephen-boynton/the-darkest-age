import type { BattleOpening } from '../rules/types.js';
import type { BalanceReport, MatchupReport } from './balance.js';

// Number formats shared with the CMS Balance screen, so its figures read exactly as the Markdown report's.
/** `0.621` → `"62.1%"`. */
export const percent = (value: number): string => `${(value * 100).toFixed(1)}%`;
/** A 95% interval: `[0.59, 0.65]` → `"59.0–65.0%"`. */
export const range = ([lo, hi]: readonly [number, number]): string => `${(lo * 100).toFixed(1)}–${(hi * 100).toFixed(1)}%`;
/** `percent`, or `"–"` for a figure with nothing to measure. */
export const optionalPercent = (value: number | null): string => value === null ? '–' : percent(value);
/** A fixed-point number, or `"–"` for a figure with nothing to measure. */
export const fixed = (value: number | null, digits = 2): string => value === null ? '–' : value.toFixed(digits);

/** A readable Markdown summary of a balance report; the JSON report stays the machine-readable record. */
export function balanceSummaryMarkdown(report: BalanceReport): string {
  const { seeds, turnCap } = report.request;
  const lines = [
    '# Balance run',
    '',
    `Seeds ${seeds.from}–${seeds.from + seeds.count - 1} (${seeds.count}), each played twice with the teams' seats swapped; turn cap ${turnCap}. The first mover is the team that takes round 1's first turn, as each matchup's opening decides.`,
    ''
  ];
  for (const matchup of report.matchups) lines.push(...matchupSection(matchup), '');
  return lines.join('\n');
}

function matchupSection(matchup: MatchupReport): string[] {
  const lines = [`## ${matchup.name}`, '', `${matchup.games} games, comboScope \`${matchup.comboScope}\`, ${openingLabel(matchup.opening)}.`, ''];
  lines.push('| Team | Wins | Win rate | 95% CI |', '| --- | --- | --- | --- |');
  for (const [team, wins] of Object.entries(matchup.teamWins)) {
    lines.push(`| ${team} | ${wins} | ${matchup.games === 0 ? '–' : percent(wins / matchup.games)} | ${range(matchup.winRateCI[Number(team)]!)} |`);
  }
  lines.push(
    '',
    `Draws: ${matchup.draws.wipe} wipe, ${matchup.draws.turnCap} turn cap.`,
    `First mover wins ${matchup.firstMoverWinRate === null ? '–' : percent(matchup.firstMoverWinRate)} of decisive games.`,
    `Rounds: mean ${fixed(matchup.rounds.mean, 1)}, sd ${fixed(matchup.rounds.sd, 1)}.`,
    `AI health: ${matchup.health.rejections} rejections, ${matchup.health.stalls} stalls, ${matchup.health.turnCapHits} turn-cap hits.`,
    `Waste per turn: ${fixed(matchup.waste.energyUnspentPerTurn)} energy unspent, ${fixed(matchup.waste.cardsDiscardedPerTurn)} cards discarded unplayed.`,
    `Combos: ${matchup.combo.staged} staged, ${matchup.combo.combosFired} fired (${matchup.combo.selfCombos} self-combos), ${matchup.combo.expired} expired (${matchup.combo.unpairedPlayed} unpaired actions played), ${matchup.combo.fizzled} fizzled.`,
    '',
    'Poison is counted against the class that took it: events do not record who applied it. In a 1v1, one class\'s poison taken is the other\'s poison dealt.',
    '',
    ...classTable(matchup)
  );
  lines.push(
    '',
    'Played-win rate is correlational only: cards are played more in long games and by the side already ahead. Compare decks that differ by one card on the same seeds to measure a card.',
    '',
    '| Card | Action plays / draw | Stage plays / draw | Mean round played | Played-win rate (correlational) |',
    '| --- | --- | --- | --- | --- |'
  );
  for (const [cardId, perCard] of Object.entries(matchup.perCard)) {
    lines.push(`| ${cardId} | ${fixed(perCard.playRate.action)} | ${fixed(perCard.playRate.stage)} | ${fixed(perCard.meanTurnPlayed, 1)} | ${perCard.playedWinRate === null ? '–' : percent(perCard.playedWinRate)} |`);
  }
  lines.push(...rollsTable(matchup));
  return lines;
}

/** How a matchup's round 1 was ordered, in words (shared with the CMS Balance screen); a report from before openings rolled plain initiative. */
export function openingLabel(opening: BattleOpening | undefined): string {
  if (opening === undefined || opening.kind === 'initiative') return 'opening: initiative';
  return opening.kind === 'teamFirst' ? `team ${opening.team} first` : `team ${opening.team} surprises`;
}

/** The Rolls table, one row per card and die; left out when the matchup made no rolls. */
function rollsTable(matchup: MatchupReport): string[] {
  const rows = Object.entries(matchup.perCardRolls).flatMap(([cardId, byDie]) => Object.entries(byDie).map(([die, rolls]) =>
    `| ${cardId} | ${die.replace('/', ', ')} | ${rolls.rolls} | ${percent(rolls.hitRate)} | ${percent(rolls.statedHitRate)} | ${range(rolls.hitRateCI)} | ${optionalPercent(rolls.winRateAfterHit)} | ${optionalPercent(rolls.winRateAfterMiss)} |`));
  if (rows.length === 0) return [];
  return [
    '',
    '### Rolls',
    '',
    'Win rates after a hit and after a miss are per roll and correlational only, like played-win rate: the gap is a rough measure of how much the roll swings games.',
    '',
    '| Card | Die | Rolls | Hit rate | Stated | 95% CI | Win rate after hit | Win rate after miss |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows
  ];
}

/** The per-class table; the HP loss and trait columns show only when some class took HP loss or had a trait fire. */
function classTable(matchup: MatchupReport): string[] {
  const hpLoss = Object.values(matchup.totals.perClass).some(totals => totals.hpLoss > 0);
  const traits = Object.values(matchup.totals.perClass).some(totals => totals.traitTriggers > 0);
  const lines = [
    `| Class | Damage dealt / round | Block absorbed / round | Poison taken / round |${hpLoss ? ' HP loss taken / round |' : ''}${traits ? ' Trait triggers | Trait amount / round |' : ''}`,
    `| --- | --- | --- | --- |${hpLoss ? ' --- |' : ''}${traits ? ' --- | --- |' : ''}`
  ];
  for (const [classId, perClass] of Object.entries(matchup.perClass)) {
    const totals = matchup.totals.perClass[classId]!;
    lines.push(`| ${classId} | ${fixed(perClass.damagePerRound)} | ${fixed(perClass.blockAbsorbedPerRound)} | ${fixed(perClass.poisonPerRound)} |${hpLoss ? ` ${fixed(perClass.hpLossPerRound)} |` : ''}${traits ? ` ${totals.traitTriggers} | ${fixed(perClass.traitAmountPerRound)} |` : ''}`);
  }
  return lines;
}
