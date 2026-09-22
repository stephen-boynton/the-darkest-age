import tailwindcss from '@tailwindcss/vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig, type Connect, type Plugin, type ViteDevServer } from 'vite'
import { join } from 'path'
import type { ServerResponse, IncomingMessage } from 'node:http'
import {
  extractExpectedHash,
  readArtFile,
  scanArtFamilies,
} from './src/lib/api.ts'
import {
  deleteCanonicalCard,
  loadCanonicalCards,
  saveCanonicalCard,
} from './src/lib/canonical-store.ts'
import {
  deleteCanonicalDeck,
  loadCanonicalDecks,
  saveCanonicalDeck,
} from './src/lib/canonical-deck-store.ts'

// Resolve paths relative to the repo root (two levels up from src/card-editor/)
// Canonical layout (ADR 0001): cards live in src/content/data/cards.json and
// art in src/art/. data/ and art/base_cards/cut are legacy aliases only.
const REPO_ROOT = join(process.cwd(), '../..')
const CARDS_FILE = join(REPO_ROOT, 'src', 'content', 'data', 'cards.json')
const DECKS_FILE = join(REPO_ROOT, 'src', 'content', 'data', 'decks.json')
const ART_DIR = join(REPO_ROOT, 'src', 'art')

function emitJSON(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(data))
}

// Thin wiring layer: parses the request body (if any) and delegates all
// filesystem logic to src/lib/api.ts, which is unit-tested against temp dirs.
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (chunk) => { body += String(chunk) })
    req.on('end', () => resolve(body))
  })
}

function apiResponse(result: { status: string; error?: string }) {
  switch (result.status) {
    case 'saved':
      return { code: 200, body: result }
    case 'conflict':
      return { code: 409, body: result }
    case 'deleted':
      return { code: 200, body: result }
    case 'missing':
      return { code: 404, body: result }
    default:
      return { code: 400, body: result }
  }
}

async function handleSave(res: ServerResponse, save: (body: unknown) => unknown, rawBody: string) {
  try {
    const response = apiResponse(save(JSON.parse(rawBody)) as { status: string; error?: string })
    emitJSON(res, response.code, response.body)
  } catch (e) {
    emitJSON(res, 400, { status: 'error', error: (e as Error).message })
  }
}

const APIMiddleware = (): Plugin => ({
  name: 'card-editor-api',
  configureServer(server: ViteDevServer) {
    // Serve /art/* static files before Vite SPA fallback
    server.middlewares.use('/art/', (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
      if (req.method !== 'GET') return next()
      const file = readArtFile(REPO_ROOT, req.url ?? '')
      if (!file) {
        res.statusCode = 404
        res.end('Not found')
        return
      }
      res.setHeader('Content-Type', file.contentType)
      res.end(file.content)
    })

    // POST /api/save-card — validate and upsert a card into the canonical
    // src/content/data/cards.json. Body: { card, mode?: 'create'|'upsert',
    // _hash? } where _hash is the catalog file hash from a previous load/save
    // (stale-file conflict detection on canonical content).
    server.middlewares.use('/api/save-card', async (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
      if (req.method !== 'POST') return next()
      await handleSave(res, (raw: unknown) => {
        const { card, mode, _hash } = (raw ?? {}) as { card?: unknown; mode?: unknown; _hash?: unknown }
        if (typeof mode !== 'undefined' && mode !== 'create' && mode !== 'upsert') {
          return { status: 'error', id: '', error: "mode must be 'create' or 'upsert'" }
        }
        return saveCanonicalCard(CARDS_FILE, card, {
          mode: mode as 'create' | 'upsert' | undefined,
          expectedHash: extractExpectedHash({ _hash }),
        })
      }, await readBody(req))
    })

    // POST /api/save-deck — validate and upsert a deck into the canonical
    // src/content/data/decks.json ({ deckId: cardId[] }), checked against the
    // canonical card catalog (empty decks and unknown card refs rejected).
    // Body: { deck, mode?: 'create'|'upsert', _hash? }.
    server.middlewares.use('/api/save-deck', async (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
      if (req.method !== 'POST') return next()
      await handleSave(res, (raw: unknown) => {
        const { deck, mode, _hash } = (raw ?? {}) as { deck?: unknown; mode?: unknown; _hash?: unknown }
        if (typeof mode !== 'undefined' && mode !== 'create' && mode !== 'upsert') {
          return { status: 'error', id: '', error: "mode must be 'create' or 'upsert'" }
        }
        return saveCanonicalDeck(DECKS_FILE, deck, CARDS_FILE, {
          mode: mode as 'create' | 'upsert' | undefined,
          expectedHash: extractExpectedHash({ _hash }),
        })
      }, await readBody(req))
    })

    // POST /api/delete-card — remove a card entry from the canonical cards.json
    server.middlewares.use('/api/delete-card', async (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
      if (req.method !== 'POST') return next()
      try {
        const { id } = JSON.parse(await readBody(req))
        if (!id || typeof id !== 'string') {
          emitJSON(res, 400, { status: 'error', error: 'Missing or invalid id' })
          return
        }
        const result = deleteCanonicalCard(CARDS_FILE, id, { deckFile: DECKS_FILE })
        emitJSON(res, result.status === 'missing' ? 404 : result.status === 'error' ? 400 : 200, result)
      } catch (e) {
        emitJSON(res, 400, { status: 'error', error: (e as Error).message })
      }
    })

    // POST /api/delete-deck — remove the deck entry from canonical decks.json
    server.middlewares.use('/api/delete-deck', async (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
      if (req.method !== 'POST') return next()
      try {
        const { id } = JSON.parse(await readBody(req))
        if (!id || typeof id !== 'string') {
          emitJSON(res, 400, { status: 'error', error: 'Missing or invalid id' })
          return
        }
        const result = deleteCanonicalDeck(DECKS_FILE, id)
        emitJSON(res, result.status === 'missing' ? 404 : result.status === 'error' ? 400 : 200, result)
      } catch (e) {
        emitJSON(res, 400, { status: 'error', error: (e as Error).message })
      }
    })

    // GET /api/cards — the canonical catalog file (cards + content hash)
    server.middlewares.use('/api/cards', (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
      if (req.method !== 'GET') return next()
      try {
        emitJSON(res, 200, loadCanonicalCards(CARDS_FILE))
      } catch (e) {
        emitJSON(res, 500, { status: 'error', error: (e as Error).message })
      }
    })

    // GET /api/decks — the canonical deck catalog file (decks + content hash)
    server.middlewares.use('/api/decks', (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
      if (req.method !== 'GET') return next()
      try {
        emitJSON(res, 200, loadCanonicalDecks(DECKS_FILE))
      } catch (e) {
        emitJSON(res, 500, { status: 'error', error: (e as Error).message })
      }
    })

    // GET /api/art-families — scan src/art for emblem images, return (family, tier) tuples
    server.middlewares.use('/api/art-families', (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
      if (req.method !== 'GET') return next()
      try {
        emitJSON(res, 200, scanArtFamilies(ART_DIR))
      } catch (e) {
        emitJSON(res, 500, { status: 'error', error: (e as Error).message })
      }
    })
  }
})

export default defineConfig({
  plugins: [tailwindcss(), svelte(), APIMiddleware()],
  server: {
    // Allow serving files from repo root (so art images and data files are reachable)
    fs: {
      allow: [REPO_ROOT]
    },
    // Open browser on startup
    open: true
  }
})
