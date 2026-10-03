// BalanceForm component tests: the designer builds a matchup seat by seat or
// from a preset, and sees how many games it will play. `.svelte.test.ts` so
// the draft can be a $state proxy, as BalanceLab binds it.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte'
import { afterEach, describe, expect, it } from 'vitest'
import BalanceForm from './BalanceForm.svelte'
import { BALANCE_PRESETS } from '../../../../sim/presets'
import { draftToRequest, emptyBalanceDraft, type BalanceDraft } from '../balance-draft'

afterEach(cleanup)

const classes = [
	{ id: 'warden', name: 'Warden', defaultDeck: 'warden_standard' },
	{ id: 'spider_queen', name: 'Spider Queen', defaultDeck: 'queen_deck' },
]
const decks = [
	{ id: 'warden_standard', name: 'Warden Standard' },
	{ id: 'warden_chance', name: 'Warden Chance' },
	{ id: 'queen_deck', name: 'Queen Deck' },
]

function renderForm(initial: BalanceDraft = emptyBalanceDraft()) {
	const draft = $state(initial)
	render(BalanceForm, { props: { draft, errors: [], classes, decks, presets: BALANCE_PRESETS, run: null, onrun: () => {}, oncancel: () => {} } })
	return draft
}

const seatClasses = (team: number) =>
	within(screen.getByTestId(`team-${team}`)).queryAllByLabelText(/class$/).map((select) => (select as HTMLSelectElement).value)

describe('BalanceForm', () => {
	it('adds and removes seats on each team', async () => {
		const draft = renderForm()
		await fireEvent.click(within(screen.getByTestId('team-0')).getByRole('button', { name: '+ Add seat' }))
		await fireEvent.click(within(screen.getByTestId('team-1')).getByRole('button', { name: '+ Add seat' }))
		await fireEvent.click(within(screen.getByTestId('team-1')).getByRole('button', { name: '+ Add seat' }))
		expect(seatClasses(0)).toEqual(['warden'])
		expect(seatClasses(1)).toEqual(['warden', 'warden'])
		await fireEvent.change(screen.getByLabelText('Team 1 seat 2 class'), { target: { value: 'spider_queen' } })
		await fireEvent.click(screen.getByRole('button', { name: 'Remove team 1 seat 1' }))
		expect(seatClasses(1)).toEqual(['spider_queen'])
		expect(draft.teams[1]).toEqual([{ classId: 'spider_queen', aiProfile: 'planner' }])
	})

	it('offers the class default deck first, then every deck', () => {
		renderForm({ ...emptyBalanceDraft(), teams: [[{ classId: 'warden', aiProfile: 'rules' }], []] })
		const options = [...(screen.getByLabelText('Team 0 seat 1 deck') as HTMLSelectElement).options].map((o) => o.textContent?.trim())
		expect(options).toEqual(['class default (Warden Standard)', 'Warden Standard', 'Warden Chance', 'Queen Deck'])
	})

	it('loading a preset fills the form with its matchup', async () => {
		const draft = renderForm()
		await fireEvent.change(screen.getByLabelText('Load preset'), { target: { value: 'chance-warden' } })
		expect(seatClasses(0)).toEqual(['warden'])
		expect((screen.getByLabelText('Team 0 seat 1 deck') as HTMLSelectElement).value).toBe('warden_chance')
		expect((screen.getByLabelText('Run under both AI profiles') as HTMLInputElement).checked).toBe(true)
		expect(screen.queryByLabelText('Team 0 seat 1 AI profile')).toBeNull()
		expect(draftToRequest(draft)).toStrictEqual(BALANCE_PRESETS['chance-warden'])
	})

	it('shows how many games the seeds play, following the seed count and profile toggle', async () => {
		renderForm({ ...emptyBalanceDraft(), name: 'm', teams: [[{ classId: 'warden', aiProfile: 'rules' }], [{ classId: 'warden', aiProfile: 'rules' }]], seedCount: 10 })
		expect(screen.getByTestId('games-count').textContent).toContain('= 20 games')
		await fireEvent.input(screen.getByLabelText('Seeds'), { target: { value: '25' } })
		expect(screen.getByTestId('games-count').textContent).toContain('= 50 games')
		await fireEvent.click(screen.getByLabelText('Run under both AI profiles'))
		expect(screen.getByTestId('games-count').textContent).toContain('= 100 games')
	})

	it('picking an opening sets the draft\'s opening and explains it', async () => {
		const draft = renderForm()
		await fireEvent.change(screen.getByLabelText('Opening round'), { target: { value: 'surprise:1' } })
		expect(draft.opening).toEqual({ kind: 'surprise', team: 1 })
		expect(screen.getByTestId('opening-hint').textContent).toContain('Team 0 skips round 1')
		await fireEvent.change(screen.getByLabelText('Opening round'), { target: { value: 'initiative' } })
		expect(draft.opening).toBeUndefined()
	})

	it('loading a preset sets its opening, or clears one it does not have', async () => {
		const draft = renderForm({ ...emptyBalanceDraft(), opening: { kind: 'surprise', team: 1 } })
		await fireEvent.change(screen.getByLabelText('Load preset'), { target: { value: 'pve-warden-vs-queen' } })
		expect(draft.opening).toEqual({ kind: 'teamFirst', team: 0 })
		expect((screen.getByLabelText('Opening round') as HTMLSelectElement).value).toBe('first:0')
		await fireEvent.change(screen.getByLabelText('Load preset'), { target: { value: 'chance-warden' } })
		expect(draft.opening).toBeUndefined()
		expect((screen.getByLabelText('Opening round') as HTMLSelectElement).value).toBe('initiative')
	})
})
