// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'vitest';
import CardTable from './CardTable.svelte';

afterEach(cleanup);

const cards = [
	{ id: 'zap', name: 'Zap', colour: 'blue', actionCost: 3, action: [{ kind: 'damage' as const, amount: 9 }] },
	{ id: 'bash', name: 'Bash', colour: 'red', actionCost: 2, exhaust: true, action: [{ kind: 'damage' as const, amount: 5 }] },
	{ id: 'jab', name: 'Jab', colour: 'red', actionCost: 1, action: [{ kind: 'defend' as const, amount: 1 }], combo: { key: 'strike' as const, effect: { kind: 'heal' as const, amount: 2 }, expiresAfterTurn: 1 } },
];

const names = () => [...document.querySelectorAll('tbody tr')].map((r) => r.querySelectorAll('td')[1].textContent!.trim());
const mount = () => render(CardTable, { props: { cards, onedit: () => {}, ondelete: () => {}, oncreate: () => {} } });

describe('CardTable', () => {
	it('shows the effect summary and an exhaust badge', () => {
		mount();
		expect(screen.getByTestId('delete-card-jab').closest('tr')!.textContent).toContain('combo: heal 2');
		expect(screen.getByTestId('delete-card-bash').closest('tr')!.textContent).toContain('exhaust');
		expect(screen.getByTestId('delete-card-zap').closest('tr')!.textContent).not.toContain('exhaust');
	});

	it('sorts by name and by action cost', async () => {
		mount();
		await fireEvent.click(screen.getByTestId('sort-name'));
		expect(names()).toEqual(['Bash', 'Jab', 'Zap']);
		await fireEvent.click(screen.getByTestId('sort-cost'));
		expect(names()).toEqual(['Jab', 'Bash', 'Zap']);
	});

	it('filters by name or id', async () => {
		mount();
		await fireEvent.input(screen.getByLabelText('Search cards'), { target: { value: 'ZA' } });
		expect(names()).toEqual(['Zap']);
	});
});
