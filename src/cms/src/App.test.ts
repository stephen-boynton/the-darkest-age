// App-level component tests for the save-workflow features added in ticket 05
// (View diff) and ticket 06 (card deletion from the grid with confirmation).
// fetch and confirm are stubbed so no filesystem access happens.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.svelte';
import { DEFAULT_SETTINGS } from '../../content/settings';

vi.mock('./lib/art', async (importOriginal) => ({
	...(await importOriginal<typeof import('./lib/art')>()),
	emblemUrl: () => 'stub.png',
}));

const CARDS_RESPONSE = {
	cards: [{ id: 'holy_wrath', name: 'Holy Wrath', colour: 'red', actionCost: 1, exhaust: false, action: [{ kind: 'damage', amount: 5 }] }],
	hash: 'abc123',
};

const CLASSES_RESPONSE = {
	classes: { warden: { name: 'Warden', description: 'Stands firm.', classType: 'player', maxHp: 40, energy: 3, handDraw: 4, initiativeBonus: 0, defaultDeck: 'starter' } },
	hash: 'classhash',
};

/** Switches the home page to a tab once the catalogs have loaded. */
async function openTab(tab: 'cards' | 'classes' | 'decks') {
	await fireEvent.click(await screen.findByTestId(`tab-${tab}`));
}

const respond = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let fetchCalls: { url: string; init?: RequestInit }[];

beforeEach(() => {
	fetchCalls = [];
	vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
		fetchCalls.push({ url, init });
		if (init?.method === 'POST' && String(url).includes('delete-card')) return respond(200, { status: 'deleted', hash: 'def456' });
		if (init?.method === 'POST' && String(url).includes('delete-deck')) return respond(200, { status: 'deleted', hash: 'deck456' });
		if (init?.method === 'POST' && String(url).includes('save-settings')) return respond(200, { status: 'saved', id: 'settings', hash: 'settings456' });
		if (String(url).includes('/api/settings')) return respond(200, { settings: DEFAULT_SETTINGS, hash: 'settingshash' });
		if (String(url).includes('/api/decks')) return respond(200, { decks: { starter: { name: 'Starter', description: 'Holy.', cards: ['holy_wrath'] } }, hash: 'deckhash' });
		if (init?.method === 'POST' && String(url).includes('save-class')) return respond(200, { status: 'saved', id: 'x', hash: 'class456' });
		if (init?.method === 'POST' && String(url).includes('delete-class')) return respond(400, { status: 'error', error: 'Class "warden" is used by mode pve (seat player); change src/content/modes.ts first' });
		if (String(url).includes('/api/classes')) return respond(200, CLASSES_RESPONSE);
		if (String(url).includes('/api/art-families')) return respond(200, []);
		if (String(url).includes('/api/portraits')) return respond(200, ['ork1.jpg', 'zepsuty elf.jpg']);
		if (String(url).includes('/api/cards')) return respond(200, CARDS_RESPONSE);
		return respond(400, { error: 'unexpected fetch in test: ' + url });
	}));
});

afterEach(() => {
	cleanup();
	history.replaceState(null, '', '/');
	vi.unstubAllGlobals();
});

describe('card grid deletion (ticket 06)', () => {
	it('confirming deletes via /api/delete-card and refreshes', async () => {
		vi.stubGlobal('confirm', vi.fn(() => true));
		render(App);
		const button = await screen.findByTestId('delete-card-holy_wrath');
		fireEvent.click(button);
		expect(confirm).toHaveBeenCalledWith(
			"Delete 'Holy Wrath'? This removes it from cards.json and cannot be undone."
		);
		expect(fetchCalls.some((c) => c.url.includes('delete-card'))).toBe(true);
		// grid refreshed: a second /api/cards fetch after the delete
		await waitFor(() => expect(fetchCalls.filter((c) => String(c.url).includes('/api/cards')).length).toBe(2));
	});

	it('cancelling makes no delete request', async () => {
		vi.stubGlobal('confirm', vi.fn(() => false));
		render(App);
		fireEvent.click(await screen.findByTestId('delete-card-holy_wrath'));
		expect(fetchCalls.some((c) => c.url.includes('delete-card'))).toBe(false);
	});
});

describe('deck deletion (ticket 02)', () => {
	it('confirming deletes via /api/delete-deck and refreshes', async () => {
		vi.stubGlobal('confirm', vi.fn(() => true));
		render(App);
		await openTab('decks');
		fireEvent.click(await screen.findByTestId('delete-deck-starter'));
		expect(confirm).toHaveBeenCalledWith("Delete deck 'starter'? This removes it from decks.json and cannot be undone.");
		expect(fetchCalls.some((c) => c.url.includes('delete-deck'))).toBe(true);
		await waitFor(() => expect(fetchCalls.filter((c) => String(c.url).includes('/api/decks')).length).toBe(2));
	});

	it('cancelling makes no delete request', async () => {
		vi.stubGlobal('confirm', vi.fn(() => false));
		render(App);
		await openTab('decks');
		fireEvent.click(await screen.findByTestId('delete-deck-starter'));
		expect(fetchCalls.some((c) => c.url.includes('delete-deck'))).toBe(false);
	});
});

describe('card list reachability (view-state routing)', () => {	it('renders the card grid on initial load', async () => {
		render(App);
		expect(await screen.findByTestId('delete-card-holy_wrath')).toBeTruthy();
		expect(screen.queryByTestId('deck-error-banner')).toBeNull();
	});
});

describe('View diff link (ticket 05)', () => {
	it('shows a diff panel when a card is edited and the link is toggled', async () => {
		render(App);
		fireEvent.click(await screen.findByTestId('edit-card-holy_wrath'));
		await waitFor(() => expect(screen.getByLabelText(/Name/i)).toBeTruthy());
		expect(screen.queryByTestId('view-diff')).toBeNull(); // not dirty yet
		fireEvent.input(screen.getByLabelText(/Name/i), { target: { value: 'Holy Wrath!' } });
		await waitFor(() => expect(screen.getByTestId('view-diff')).toBeTruthy());
		fireEvent.click(screen.getByTestId('view-diff'));
		await waitFor(() => expect(screen.getByTestId('diff-panel')).toBeTruthy());
		expect(screen.getByTestId('diff-panel').textContent).toContain('Holy Wrath!');
	});
});

describe('class authoring (Classes ticket 18)', () => {
	it('lists classes with their type, stats and default deck name', async () => {
		render(App);
		await openTab('classes');
		const row = (await screen.findByTestId('class-row-warden')).textContent!.replace(/\s+/g, ' ');
		for (const part of ['Warden', 'warden', 'player', '40 / 3 / 4', 'Starter']) expect(row).toContain(part);
	});

	it('a new class auto-slugs its id, previews live, and saves with Ctrl+S through /api/save-class', async () => {
		render(App);
		await openTab('classes');
		await fireEvent.click(await screen.findByTestId('new-class'));
		expect(screen.getByTestId('class-error-banner').textContent).toContain('Default deck is required');
		const name = screen.getByLabelText('Name');
		await fireEvent.input(name, { target: { value: 'Spider Queen' } });
		await fireEvent.blur(name);
		expect((screen.getByLabelText(/^ID/) as HTMLInputElement).value).toBe('spider_queen');
		await fireEvent.input(screen.getByLabelText('Description'), { target: { value: 'Queen of spiders.' } });
		await fireEvent.click(screen.getByLabelText('enemy'));
		await fireEvent.input(screen.getByLabelText('Max HP'), { target: { value: '40' } });
		await fireEvent.input(screen.getByLabelText('Energy'), { target: { value: '3' } });
		await fireEvent.input(screen.getByLabelText('Hand draw'), { target: { value: '4' } });
		await fireEvent.input(screen.getByLabelText('Energy name'), { target: { value: 'Venom' } });
		await fireEvent.change(screen.getByLabelText('Default deck'), { target: { value: 'starter' } });
		expect(screen.getByTestId('class-preview-stats').textContent).toContain('Venom 3');
		expect(screen.getByTestId('class-preview-stats').textContent).toContain('Initiative +0');
		expect(screen.queryByTestId('class-error-banner')).toBeNull();

		await fireEvent.keyDown(window, { key: 's', ctrlKey: true });
		await waitFor(() => expect(fetchCalls.some((c) => String(c.url).includes('save-class'))).toBe(true));
		const body = JSON.parse(String(fetchCalls.find((c) => String(c.url).includes('save-class'))!.init!.body));
		expect(body).toEqual({
			class: { id: 'spider_queen', name: 'Spider Queen', description: 'Queen of spiders.', classType: 'enemy', maxHp: 40, energy: 3, energyName: 'Venom', handDraw: 4, initiativeBonus: 0, defaultDeck: 'starter' },
			mode: 'create',
		});
		await screen.findByText('Saved class "spider_queen" into classes.json');
		expect((screen.getByLabelText(/^ID/) as HTMLInputElement).disabled).toBe(true);
	});

	it('class images are picked from the portraits and preview them; an existing class locks its id', async () => {
		render(App);
		await openTab('classes');
		await fireEvent.click(await screen.findByTestId('edit-class-warden'));
		expect((screen.getByLabelText(/^ID/) as HTMLInputElement).disabled).toBe(true);
		const preview = () => screen.getByTestId('class-smallImage-preview');
		expect(preview().textContent).toContain('Wa');

		await fireEvent.click(screen.getByLabelText('Small image'));
		await fireEvent.input(screen.getByLabelText('Filter portraits'), { target: { value: 'elf' } });
		expect(screen.queryByRole('button', { name: 'ork1.jpg' })).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'zepsuty elf.jpg' }));
		expect(screen.queryByTestId('class-smallImage-picker')).toBeNull();
		expect(preview().querySelector('img')?.getAttribute('src')).toBe('/art/portraits/zepsuty%20elf.jpg');

		await fireEvent.click(screen.getByLabelText('Small image'));
		await fireEvent.click(screen.getByRole('button', { name: 'None' }));
		expect(preview().querySelector('img')).toBeNull();
	});
});

describe('class and deck delete guards (Classes ticket 19)', () => {
	it('a deck row shows which classes use it as their default deck', async () => {
		render(App);
		await openTab('decks');
		await waitFor(() => expect(screen.getByTestId('default-for-starter').textContent).toBe('Warden'));
		expect(screen.getByTestId('deck-row-starter').textContent).toContain('starter');
	});

	it('a refused class delete shows the server\'s reason in the status line', async () => {
		vi.stubGlobal('confirm', vi.fn(() => true));
		render(App);
		await openTab('classes');
		await fireEvent.click(await screen.findByTestId('delete-class-warden'));
		expect(confirm).toHaveBeenCalledWith("Delete class 'warden'? This removes it from classes.json and cannot be undone.");
		expect((await screen.findByTestId('list-status')).textContent).toBe('Delete failed: Class "warden" is used by mode pve (seat player); change src/content/modes.ts first');
	});
});

describe('settings page', () => {
	it('opens from the header, edits a value, and saves it through /api/save-settings with the file hash', async () => {
		render(App);
		await screen.findByTestId('tab-classes');
		// The settings response is the last of the initial loads; let it land so its hash is the one sent.
		await new Promise((resolve) => setTimeout(resolve, 50));
		await fireEvent.click(await screen.findByTestId('settings-nav'));
		const turn = screen.getByLabelText('Turn length') as HTMLInputElement;
		expect(turn.value).toBe('60000');
		expect(screen.queryByTestId('reset-turnMs')).toBeNull();

		await fireEvent.input(turn, { target: { value: '30000' } });
		expect(screen.getByTestId('reset-turnMs').textContent).toContain('reset to 60000');
		await fireEvent.input(screen.getByLabelText('AI think pause'), { target: { value: '1500' } });
		await fireEvent.click(screen.getByTestId('save-settings'));

		await waitFor(() => expect(fetchCalls.some((c) => String(c.url).includes('save-settings'))).toBe(true));
		const body = JSON.parse(String(fetchCalls.find((c) => String(c.url).includes('save-settings'))!.init!.body));
		expect(body._hash).toBe('settingshash');
		expect(body.settings).toEqual({ ...DEFAULT_SETTINGS, turnMs: 30000, aiThinkMs: 1500 });
		expect((await screen.findByTestId('settings-status')).textContent).toContain('Saved settings.json');
	});

	it('an out-of-range value shows its range, disables Save, and sends nothing', async () => {
		render(App);
		await fireEvent.click(await screen.findByTestId('settings-nav'));
		await fireEvent.input(screen.getByLabelText('Event hold'), { target: { value: '100' } });
		expect(document.querySelector('[data-error-field="eventMs"]')?.textContent).toBe('An integer from 500 to 5000');
		expect((screen.getByTestId('save-settings') as HTMLButtonElement).disabled).toBe(true);
		await fireEvent.keyDown(window, { key: 's', ctrlKey: true });
		expect(fetchCalls.some((c) => String(c.url).includes('save-settings'))).toBe(false);
	});

	it('shows the Vulnerable % per stack and saves an edited value', async () => {
		render(App);
		await screen.findByTestId('tab-classes');
		await new Promise((resolve) => setTimeout(resolve, 50));
		await fireEvent.click(await screen.findByTestId('settings-nav'));
		const percent = screen.getByLabelText('Vulnerable % per stack') as HTMLInputElement;
		expect(percent.value).toBe('25');
		await fireEvent.input(percent, { target: { value: '40' } });
		await fireEvent.click(screen.getByTestId('save-settings'));
		await waitFor(() => expect(fetchCalls.some((c) => String(c.url).includes('save-settings'))).toBe(true));
		const body = JSON.parse(String(fetchCalls.find((c) => String(c.url).includes('save-settings'))!.init!.body));
		expect(body.settings).toEqual({ ...DEFAULT_SETTINGS, vulnerablePercentPerStack: 40 });
	});

	it('reset restores a single field to its default', async () => {
		render(App);
		await fireEvent.click(await screen.findByTestId('settings-nav'));
		await fireEvent.input(screen.getByLabelText('ownHp'), { target: { value: '9' } });
		await fireEvent.click(screen.getByTestId('reset-weight-ownHp'));
		expect((screen.getByLabelText('ownHp') as HTMLInputElement).value).toBe('1');
	});
});

describe('tabbed home (CMS convenience ticket 05)', () => {
	it('shows counts on the tabs and switches the content', async () => {
		render(App);
		await waitFor(() => expect(screen.getByTestId('tab-cards').textContent).toBe('Cards (1)'));
		await waitFor(() => expect(screen.getByTestId('tab-classes').textContent).toBe('Classes (1)'));
		await waitFor(() => expect(screen.getByTestId('tab-decks').textContent).toBe('Decks (1)'));
		expect(await screen.findByTestId('delete-card-holy_wrath')).toBeTruthy();
		expect(screen.queryByTestId('edit-class-warden')).toBeNull();
		await openTab('classes');
		expect(screen.getByTestId('edit-class-warden')).toBeTruthy();
		expect(screen.queryByTestId('delete-card-holy_wrath')).toBeNull();
	});

	it('?tab= selects the tab on load and switching tabs updates the URL', async () => {
		history.replaceState(null, '', '/?tab=decks');
		render(App);
		expect(await screen.findByTestId('edit-deck-starter')).toBeTruthy();
		await openTab('classes');
		await waitFor(() => expect(window.location.search).toBe('?tab=classes'));
		await openTab('cards');
		await waitFor(() => expect(window.location.search).toBe(''));
	});

	it('searches by name or id', async () => {
		render(App);
		await openTab('classes');
		const search = await screen.findByLabelText('Search classes');
		await fireEvent.input(search, { target: { value: 'nobody' } });
		expect(screen.queryByTestId('edit-class-warden')).toBeNull();
		await fireEvent.input(search, { target: { value: 'WARD' } });
		expect(screen.getByTestId('edit-class-warden')).toBeTruthy();
	});

	it('clicking a row opens its editor', async () => {
		render(App);
		await openTab('decks');
		await fireEvent.click(await screen.findByTestId('deck-row-starter'));
		expect(await screen.findByText('Editing: starter')).toBeTruthy();
	});
});

describe('card deep link and refresh on focus (CMS convenience ticket 03)', () => {
	it('?card=<id> opens that card\'s editor', async () => {
		history.replaceState(null, '', '/?card=holy_wrath');
		render(App);
		expect(await screen.findByText('Editing: holy_wrath')).toBeTruthy();
		expect(window.location.search).toBe('?card=holy_wrath');
	});

	it('?card=missing stays on the home page with a not-found status', async () => {
		history.replaceState(null, '', '/?card=missing');
		render(App);
		expect((await screen.findByTestId('list-status')).textContent).toBe("Card 'missing' not found");
		expect(window.location.search).toBe('');
	});

	it('opening a card sets card in the URL and closing it clears it', async () => {
		render(App);
		await fireEvent.click(await screen.findByTestId('edit-card-holy_wrath'));
		await waitFor(() => expect(window.location.search).toBe('?card=holy_wrath'));
		await fireEvent.click(screen.getByText('← Back to list'));
		await waitFor(() => expect(window.location.search).toBe(''));
	});

	it('regaining window focus reloads the catalogs without touching an open editor draft', async () => {
		render(App);
		await fireEvent.click(await screen.findByTestId('edit-card-holy_wrath'));
		await fireEvent.input(await screen.findByLabelText(/Name/i), { target: { value: 'Holy Wrath!' } });
		const before = fetchCalls.filter((c) => String(c.url).includes('/api/cards')).length;
		await fireEvent.focus(window);
		await waitFor(() => expect(fetchCalls.filter((c) => String(c.url).includes('/api/cards')).length).toBe(before + 1));
		expect((screen.getByLabelText(/Name/i) as HTMLInputElement).value).toBe('Holy Wrath!');
	});
});

describe('cards tab table (CMS convenience ticket 06)', () => {
	it('shows a row per card with its effect summary and no header New Card button', async () => {
		render(App);
		const row = (await screen.findByTestId('delete-card-holy_wrath')).closest('tr')!;
		expect(row.textContent).toContain('Holy Wrath');
		expect(row.textContent).toContain('red');
		expect(screen.getByTestId('new-card')).toBeTruthy();
		expect(screen.getByTestId('new-card').closest('header')).toBeNull();
	});

	it('hovering a row shows the card stat panel', async () => {
		render(App);
		const row = (await screen.findByTestId('delete-card-holy_wrath')).closest('tr')!;
		await fireEvent.pointerEnter(row);
		expect(screen.getByTestId('card-hover').textContent).toContain('red · cost 1');
	});

	it('clicking a row opens the editor and Delete does not', async () => {
		vi.stubGlobal('confirm', vi.fn(() => false));
		render(App);
		await fireEvent.click(await screen.findByTestId('delete-card-holy_wrath'));
		expect(screen.queryByText('Editing: holy_wrath')).toBeNull();
		await fireEvent.click(screen.getByText('Holy Wrath'));
		expect(await screen.findByText('Editing: holy_wrath')).toBeTruthy();
	});
});
