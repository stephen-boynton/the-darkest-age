import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { serveArtFile } from './src/server/art-serving';

// The client derives its WebSocket endpoint from the page origin at `/ws`
// (see deriveServerUrl), so the dev server forwards that, and the health
// probe the connection diagnostics use, to the game server.
const serverPort = process.env.TDA_PORT ?? process.env.PORT ?? '8787';
const target = `http://localhost:${serverPort}`;

// Card art lives in src/art/ and is requested at /art/base_cards/cut/...
// (src/content/art.ts). Serve it through the shared asset-serving boundary
// before Vite's SPA fallback, as the card editor does.
const ART_DIR = join(import.meta.dirname, 'src', 'art');

const artMiddleware = (): Plugin => ({
  name: 'tda-art',
  configureServer(server) {
    server.middlewares.use('/art/', (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      // The mount strips `/art`, leaving the `/base_cards/cut/...` form
      // artUrlToFilename accepts.
      const file = serveArtFile(ART_DIR, req.url ?? '');
      if (file.status !== 200) {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      res.setHeader('Content-Type', file.contentType);
      res.end(req.method === 'HEAD' ? undefined : file.content);
    });
  }
});

export default defineConfig({
  plugins: [artMiddleware()],
  server: {
    proxy: {
      '/ws': { target, ws: true },
      '/health': { target }
    }
  }
});
