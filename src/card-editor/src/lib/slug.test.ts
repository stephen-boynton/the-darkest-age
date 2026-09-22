import { describe, expect, it } from 'vitest'
import { slugify } from './slug'

describe('slugify', () => {
	it('converts a plain name to lowercase snake_case', () => {
		expect(slugify('Holy Wrath')).toBe('holy_wrath')
	})

	it('collapses multiple separators', () => {
		expect(slugify('  Fire   Bolt  ')).toBe('fire_bolt')
	})

	it('strips punctuation', () => {
		expect(slugify('Attack+ Plus!')).toBe('attack_plus')
	})

	it('keeps digits', () => {
		expect(slugify('Level 3 Strike')).toBe('level_3_strike')
	})

	it('handles existing underscores', () => {
		expect(slugify('attack_plus')).toBe('attack_plus')
	})

	it('returns empty string for empty input', () => {
		expect(slugify('')).toBe('')
	})
})
