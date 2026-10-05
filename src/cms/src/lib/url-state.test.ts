// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { readUrlState, writeUrlState } from './url-state';

afterEach(() => history.replaceState(null, '', '/'));

describe('url state', () => {
	it('defaults to the cards tab with no card', () => {
		expect(readUrlState('')).toEqual({ tab: 'cards', card: null });
	});

	it('reads tab and card, ignoring an unknown tab', () => {
		expect(readUrlState('?tab=decks&card=attack')).toEqual({ tab: 'decks', card: 'attack' });
		expect(readUrlState('?tab=bogus')).toEqual({ tab: 'cards', card: null });
	});

	it('writes tab and card, dropping what is default or closed', () => {
		writeUrlState({ tab: 'classes', card: 'attack' });
		expect(window.location.search).toBe('?tab=classes&card=attack');
		writeUrlState({ tab: 'cards', card: null });
		expect(window.location.search).toBe('');
	});
});
