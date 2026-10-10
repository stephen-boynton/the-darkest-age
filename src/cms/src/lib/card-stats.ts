// Raw stat text for a canonical card, for the CMS hover panel and card table.
// Deliberately terse and uses raw effect kind names; this is not the game's
// generated rules wording.
import { tagLabel } from '../../../rules/tags.js';
import type { CanonicalCard, CanonicalCondition, CanonicalEffect } from './canonical-card';

export interface CardStatLines {
	header: string;
	lines: string[];
}

function effectText(effect: CanonicalEffect): string {
	switch (effect.kind) {
		case 'disarm':
		case 'taunt':
		case 'tauntAll':
			return `${effect.kind} (${effect.duration}t)`;
		case 'poison':
		case 'strength':
		case 'frail':
			return `${effect.kind} ${effect.amount} (${effect.duration}t)`;
		case 'vulnerable':
			return `vulnerable ${tagLabel(effect.tag)} ${effect.amount} (${effect.duration}t)`;
		case 'roll': {
			const success = effect.success.map(effectText).join(', ');
			const failure = effect.failure?.length ? ` | else: ${effect.failure.map(effectText).join(', ')}` : '';
			return `roll d${effect.sides} ≥${effect.hitsOn}: ${success}${failure}`;
		}
		default:
			return `${effect.kind} ${effect.amount}`;
	}
}

function conditionText(condition: CanonicalCondition): string {
	return condition.type === 'selfHpBelow' ? `selfHpBelow ${Math.round(condition.threshold * 100)}%` : condition.type;
}

export function cardStatLines(card: CanonicalCard): CardStatLines {
	const header = [card.colour, `cost ${card.actionCost}`, ...(card.exhaust ? ['exhaust'] : [])].join(' · ');
	const lines = card.action.map(effectText);
	if (card.combo) {
		const { key, effect, expiresAfterTurn, conditions } = card.combo;
		lines.push(`combo (${key}): ${effectText(effect)} · expires after turn ${expiresAfterTurn}`);
		if (conditions?.length) lines.push(`needs: ${conditions.map(conditionText).join(', ')}`);
	}
	return { header, lines };
}

/** One-line effect text for tables: the action effects, then the combo effect when the card has one. */
export function effectSummary(card: CanonicalCard): string {
	const action = card.action.map(effectText).join(', ');
	return card.combo ? `${action}${action ? ' · ' : ''}combo: ${effectText(card.combo.effect)}` : action;
}
