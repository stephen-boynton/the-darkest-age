import { describe, expect, it } from 'vitest';
import { diffLines } from './diff';

describe('diffLines', () => {
	it('returns only same lines for identical text', () => {
		expect(diffLines('a\nb', 'a\nb')).toEqual([
			{ type: 'same', text: 'a' },
			{ type: 'same', text: 'b' },
		]);
	});

	it('marks removed lines', () => {
		expect(diffLines('a\nb\nc', 'a\nc')).toEqual([
			{ type: 'same', text: 'a' },
			{ type: 'removed', text: 'b' },
			{ type: 'same', text: 'c' },
		]);
	});

	it('marks added lines', () => {
		expect(diffLines('a\nc', 'a\nb\nc')).toEqual([
			{ type: 'same', text: 'a' },
			{ type: 'added', text: 'b' },
			{ type: 'same', text: 'c' },
		]);
	});

	it('marks changed lines as remove + add', () => {
		expect(diffLines('a\nb', 'a\nB')).toEqual([
			{ type: 'same', text: 'a' },
			{ type: 'removed', text: 'b' },
			{ type: 'added', text: 'B' },
		]);
	});

	it('handles empty old text (all added)', () => {
		expect(diffLines('', 'a\nb')).toEqual([
			{ type: 'added', text: 'a' },
			{ type: 'added', text: 'b' },
		]);
	});

	it('handles empty new text (all removed)', () => {
		expect(diffLines('a\nb', '')).toEqual([
			{ type: 'removed', text: 'a' },
			{ type: 'removed', text: 'b' },
		]);
	});

	it('handles multi-line insertions in the middle', () => {
		expect(diffLines('a\nd', 'a\nb\nc\nd')).toEqual([
			{ type: 'same', text: 'a' },
			{ type: 'added', text: 'b' },
			{ type: 'added', text: 'c' },
			{ type: 'same', text: 'd' },
		]);
	});
});
