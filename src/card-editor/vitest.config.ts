import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig({
  plugins: [svelte()],
  // Force the browser Svelte build so mount() works under jsdom.
  resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
  test: {
    environment: 'jsdom',
    // Filesystem tests (api, data conformance) must run in node.
    environmentMatchGlobs: [
      ['src/lib/api.test.ts', 'node'],
      ['src/lib/canonical-card.test.ts', 'node'],
      ['src/lib/canonical-deck-store.test.ts', 'node'],
      ['src/lib/data-conformance.test.ts', 'node'],
    ],
    include: ['src/**/*.test.ts'],
  },
})
