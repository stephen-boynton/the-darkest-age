import { describe, expect, it } from 'vitest'

// Trivially passing smoke test: proves the vitest seam works for later tickets.
describe('toolchain smoke test', () => {
  it('runs and asserts basic behavior', () => {
    expect(1 + 1).toBe(2)
  })
})
