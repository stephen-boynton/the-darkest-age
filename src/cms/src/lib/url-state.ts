// The CMS keeps its place in the URL query (?tab=, ?card=) without a router:
// read once on load, written with history.replaceState so Back isn't flooded.

export const HOME_TABS = ['cards', 'classes', 'decks'] as const;
export type HomeTab = (typeof HOME_TABS)[number];

export interface UrlState {
	tab: HomeTab;
	/** Id of the card whose editor is open, or null. */
	card: string | null;
}

export function readUrlState(search: string = window.location.search): UrlState {
	const params = new URLSearchParams(search);
	const tab = params.get('tab');
	return {
		tab: (HOME_TABS as readonly string[]).includes(tab ?? '') ? (tab as HomeTab) : 'cards',
		card: params.get('card') || null,
	};
}

/** Rewrites `tab` and `card` in the current URL, leaving other params alone; the default tab is left out. */
export function writeUrlState(state: UrlState): void {
	const url = new URL(window.location.href);
	if (state.tab === 'cards') url.searchParams.delete('tab');
	else url.searchParams.set('tab', state.tab);
	if (state.card) url.searchParams.set('card', state.card);
	else url.searchParams.delete('card');
	history.replaceState(history.state, '', url);
}
