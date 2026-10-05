// Raw stat text for a canonical card, for the CMS hover panel and card table.
// Deliberately terse and uses raw effect kind names; this is not the game's
// generated rules wording.
import type { CanonicalCard, CanonicalCondition, CanonicalEffect } from './canonical-card';

export interface CardStatLines {
	header: string;
	lines: string[];
}

function effectText(effect: CanonicalEffect): string {
	switch (effect.kind) {
		case 'disarm':
			return `disarm (${effect.duration}t)`;
		case 'poison':
		case 'strength':
		case 'frail':
			return `${effect.kind} ${effect.amount} (${effect.duration}t)`;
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
	const header = [card.colour, `action ${card.actionCost}`, `synergy ${card.synergyCost}`, ...(card.exhaust ? ['exhaust'] : [])].join(' · ');
	const lines = (card.action ?? []).map(effectText);
	if (card.synergy) {
		const { effect, expiresAfterTurn, conditions, fallback } = card.synergy;
		lines.push(`combo: ${effectText(effect)} · expires after turn ${expiresAfterTurn}`);
		if (conditions?.length) lines.push(`needs: ${conditions.map(conditionText).join(', ')}`);
		if (fallback?.length) lines.push(`fallback: ${fallback.map(effectText).join(', ')}`);
	}
	return { header, lines };
}

/** One-line effect text for tables: the action effects, else the combo effect. */
export function effectSummary(card: CanonicalCard): string {
	if (card.action?.length) return card.action.map(effectText).join(', ');
	return card.synergy ? `syn: ${effectText(card.synergy.effect)}` : '';
}
