import tailwindcss from "@tailwindcss/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import {
  defineConfig,
  type Connect,
  type Plugin,
  type ViteDevServer,
} from "vite";
import { join } from "path";
import type { ServerResponse, IncomingMessage } from "node:http";
import { extractExpectedHash, scanArtFamilies } from "./src/lib/api.ts";
import {
  serveArtFile,
  referencedArtFilenames,
  validateArtPackaging,
  listPortraits,
  referencedPortraitFilenames,
  validatePortraitPackaging,
  PORTRAITS_SUBDIR,
} from "./src/lib/art-serving.ts";
import { readFileSync } from "node:fs";
import {
  deleteCanonicalCard,
  loadCanonicalCards,
  saveCanonicalCard,
} from "./src/lib/canonical-store.ts";
import {
  deleteCanonicalDeck,
  loadCanonicalDecks,
  saveCanonicalDeck,
} from "./src/lib/canonical-deck-store.ts";
import {
  deleteCanonicalClass,
  loadCanonicalClasses,
  saveCanonicalClass,
} from "./src/lib/canonical-class-store.ts";

import {
  BalanceRuns,
  balanceCliCommand,
  listBalanceReports,
  readBalanceReport,
  runReportName,
} from "./src/lib/balance-store.ts";
import { BALANCE_PRESETS } from "../sim/presets.ts";
import type { BalanceRequest } from "../sim/balance.ts";
import {
  loadCanonicalSettings,
  saveCanonicalSettings,
} from "./src/lib/canonical-settings-store.ts";

// Resolve paths relative to the repo root (two levels up from src/cms/)
// Canonical layout (ADR 0001): cards live in src/content/data/cards.json and
// art in src/art/. data/ and art/base_cards/cut are legacy aliases only.
const REPO_ROOT = join(process.cwd(), "../..");
const CARDS_FILE = join(REPO_ROOT, "src", "content", "data", "cards.json");
const DECKS_FILE = join(REPO_ROOT, "src", "content", "data", "decks.json");
const CLASSES_FILE = join(REPO_ROOT, "src", "content", "data", "classes.json");
const SETTINGS_FILE = join(
  REPO_ROOT,
  "src",
  "content",
  "data",
  "settings.json",
);
const ART_DIR = join(REPO_ROOT, "src", "art");
const BALANCE_REPORTS_DIR = join(REPO_ROOT, "balance-reports");

function emitJSON(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(data));
}

// Thin wiring layer: parses the request body (if any) and delegates all
// filesystem logic to src/lib/api.ts, which is unit-tested against temp dirs.
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += String(chunk);
    });
    req.on("end", () => resolve(body));
  });
}

function apiResponse(result: { status: string; error?: string }) {
  switch (result.status) {
    case "saved":
      return { code: 200, body: result };
    case "conflict":
      return { code: 409, body: result };
    case "deleted":
      return { code: 200, body: result };
    case "missing":
      return { code: 404, body: result };
    default:
      return { code: 400, body: result };
  }
}

async function handleSave(
  res: ServerResponse,
  save: (body: unknown) => unknown,
  rawBody: string,
) {
  try {
    const response = apiResponse(
      save(JSON.parse(rawBody)) as { status: string; error?: string },
    );
    emitJSON(res, response.code, response.body);
  } catch (e) {
    emitJSON(res, 400, { status: "error", error: (e as Error).message });
  }
}

const APIMiddleware = (): Plugin => ({
  name: "cms-api",
  configureServer(server: ViteDevServer) {
    // Serve /art/* through the shared asset-serving boundary (ticket 04) before
    // Vite SPA fallback. Dev and the production build resolve identical filenames
    // from identical URLs via src/content/art.ts + src/server/art-serving.ts.
    server.middlewares.use(
      "/art/",
      (req: IncomingMessage, res: ServerResponse) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
          res.statusCode = 404;
          res.end("Not found");
          return;
        }
        // connect strips the '/art' mount, so req.url is the '/base_cards/cut/...'
        // or '/portraits/...' form that serveArtFile accepts directly.
        const file = serveArtFile(ART_DIR, req.url ?? "");
        if (file.status !== 200) {
          res.statusCode = 404;
          res.end("Not found");
          return;
        }
        res.setHeader("Content-Type", file.contentType);
        res.end(file.content);
      },
    );

    // POST /api/save-card — validate and upsert a card into the canonical
    // src/content/data/cards.json. Body: { card, mode?: 'create'|'upsert',
    // _hash? } where _hash is the catalog file hash from a previous load/save
    // (stale-file conflict detection on canonical content).
    server.middlewares.use(
      "/api/save-card",
      async (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "POST") return next();
        await handleSave(
          res,
          (raw: unknown) => {
            const { card, mode, _hash } = (raw ?? {}) as {
              card?: unknown;
              mode?: unknown;
              _hash?: unknown;
            };
            if (
              typeof mode !== "undefined" &&
              mode !== "create" &&
              mode !== "upsert"
            ) {
              return {
                status: "error",
                id: "",
                error: "mode must be 'create' or 'upsert'",
              };
            }
            return saveCanonicalCard(CARDS_FILE, card, {
              mode: mode as "create" | "upsert" | undefined,
              expectedHash: extractExpectedHash({ _hash }),
            });
          },
          await readBody(req),
        );
      },
    );

    // POST /api/save-deck — validate and upsert a deck into the canonical
    // src/content/data/decks.json ({ deckId: { name, description, cards } }),
    // checked against the canonical card catalog (missing metadata, duplicate
    // names, empty decks, and unknown card refs rejected).
    // Body: { deck, mode?: 'create'|'upsert', _hash? }.
    server.middlewares.use(
      "/api/save-deck",
      async (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "POST") return next();
        await handleSave(
          res,
          (raw: unknown) => {
            const { deck, mode, _hash } = (raw ?? {}) as {
              deck?: unknown;
              mode?: unknown;
              _hash?: unknown;
            };
            if (
              typeof mode !== "undefined" &&
              mode !== "create" &&
              mode !== "upsert"
            ) {
              return {
                status: "error",
                id: "",
                error: "mode must be 'create' or 'upsert'",
              };
            }
            return saveCanonicalDeck(DECKS_FILE, deck, CARDS_FILE, {
              mode: mode as "create" | "upsert" | undefined,
              expectedHash: extractExpectedHash({ _hash }),
            });
          },
          await readBody(req),
        );
      },
    );

    // POST /api/save-class — validate and upsert a class into the canonical
    // src/content/data/classes.json with the game's own per-class rules,
    // checked against the canonical decks (unknown fields, bad stats, unsafe
    // image names, an unknown default deck, and duplicate names rejected).
    // Body: { class, mode?: 'create'|'upsert', _hash? }.
    server.middlewares.use(
      "/api/save-class",
      async (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "POST") return next();
        await handleSave(
          res,
          (raw: unknown) => {
            const {
              class: doc,
              mode,
              _hash,
            } = (raw ?? {}) as {
              class?: unknown;
              mode?: unknown;
              _hash?: unknown;
            };
            if (
              typeof mode !== "undefined" &&
              mode !== "create" &&
              mode !== "upsert"
            ) {
              return {
                status: "error",
                id: "",
                error: "mode must be 'create' or 'upsert'",
              };
            }
            return saveCanonicalClass(CLASSES_FILE, doc, DECKS_FILE, {
              mode: mode as "create" | "upsert" | undefined,
              expectedHash: extractExpectedHash({ _hash }),
            });
          },
          await readBody(req),
        );
      },
    );

    // POST /api/save-settings — validate and write the canonical
    // src/content/data/settings.json with the game's own settings rules.
    // Body: { settings, _hash? }. The server and client read the file at
    // startup, so a saved change takes effect on their next restart.
    server.middlewares.use(
      "/api/save-settings",
      async (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "POST") return next();
        await handleSave(
          res,
          (raw: unknown) => {
            const { settings, _hash } = (raw ?? {}) as {
              settings?: unknown;
              _hash?: unknown;
            };
            return saveCanonicalSettings(SETTINGS_FILE, settings, {
              expectedHash: extractExpectedHash({ _hash }),
            });
          },
          await readBody(req),
        );
      },
    );

    // POST /api/delete-card — remove a card entry from the canonical cards.json
    server.middlewares.use(
      "/api/delete-card",
      async (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "POST") return next();
        try {
          const { id } = JSON.parse(await readBody(req));
          if (!id || typeof id !== "string") {
            emitJSON(res, 400, {
              status: "error",
              error: "Missing or invalid id",
            });
            return;
          }
          const result = deleteCanonicalCard(CARDS_FILE, id, {
            deckFile: DECKS_FILE,
          });
          emitJSON(
            res,
            result.status === "missing"
              ? 404
              : result.status === "error"
                ? 400
                : 200,
            result,
          );
        } catch (e) {
          emitJSON(res, 400, { status: "error", error: (e as Error).message });
        }
      },
    );

    // POST /api/delete-deck — remove the deck entry from canonical decks.json,
    // refused while some class uses it as its default deck
    server.middlewares.use(
      "/api/delete-deck",
      async (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "POST") return next();
        try {
          const { id } = JSON.parse(await readBody(req));
          if (!id || typeof id !== "string") {
            emitJSON(res, 400, {
              status: "error",
              error: "Missing or invalid id",
            });
            return;
          }
          const result = deleteCanonicalDeck(DECKS_FILE, id, {
            classFile: CLASSES_FILE,
          });
          emitJSON(
            res,
            result.status === "missing"
              ? 404
              : result.status === "error"
                ? 400
                : 200,
            result,
          );
        } catch (e) {
          emitJSON(res, 400, { status: "error", error: (e as Error).message });
        }
      },
    );

    // POST /api/delete-class — remove a class from canonical classes.json,
    // refused while a mode seat or the added-enemy default names it
    server.middlewares.use(
      "/api/delete-class",
      async (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "POST") return next();
        try {
          const { id } = JSON.parse(await readBody(req));
          if (!id || typeof id !== "string") {
            emitJSON(res, 400, {
              status: "error",
              error: "Missing or invalid id",
            });
            return;
          }
          const result = deleteCanonicalClass(CLASSES_FILE, id);
          emitJSON(
            res,
            result.status === "missing"
              ? 404
              : result.status === "error"
                ? 400
                : 200,
            result,
          );
        } catch (e) {
          emitJSON(res, 400, { status: "error", error: (e as Error).message });
        }
      },
    );

    // GET /api/cards — the canonical catalog file (cards + content hash)
    server.middlewares.use(
      "/api/cards",
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "GET") return next();
        try {
          emitJSON(res, 200, loadCanonicalCards(CARDS_FILE));
        } catch (e) {
          emitJSON(res, 500, { status: "error", error: (e as Error).message });
        }
      },
    );

    // GET /api/decks — the canonical deck catalog file (decks + content hash)
    server.middlewares.use(
      "/api/decks",
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "GET") return next();
        try {
          emitJSON(res, 200, loadCanonicalDecks(DECKS_FILE));
        } catch (e) {
          emitJSON(res, 500, { status: "error", error: (e as Error).message });
        }
      },
    );

    // GET /api/classes — the canonical class catalog file (classes + content hash)
    server.middlewares.use(
      "/api/classes",
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "GET") return next();
        try {
          emitJSON(res, 200, loadCanonicalClasses(CLASSES_FILE));
        } catch (e) {
          emitJSON(res, 500, { status: "error", error: (e as Error).message });
        }
      },
    );

    // GET /api/settings — the canonical settings file (settings + content hash)
    server.middlewares.use(
      "/api/settings",
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "GET") return next();
        try {
          emitJSON(res, 200, loadCanonicalSettings(SETTINGS_FILE));
        } catch (e) {
          emitJSON(res, 500, { status: "error", error: (e as Error).message });
        }
      },
    );

    // Balance Lab (ADR 0012): runs are child processes of the balance CLI,
    // which writes the report into balance-reports/ like a CLI run.
    //   GET  /api/balance/presets         — BALANCE_PRESETS
    //   POST /api/balance/run             — { request, name } → { runId }; 409 while a run is in flight
    //   GET  /api/balance/run/:id         — the run's state (the UI polls it)
    //   POST /api/balance/run/:id/cancel  — kill the run; no report is written
    //   GET  /api/balance/reports         — every report, newest first
    //   GET  /api/balance/reports/:name   — one full report
    const balanceRuns = new BalanceRuns(balanceCliCommand(REPO_ROOT));
    server.httpServer?.on("close", () => balanceRuns.dispose());
    server.middlewares.use(
      "/api/balance",
      async (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        const path = (req.url ?? "").split("?")[0]!.replace(/\/+$/, "");
        try {
          if (req.method === "GET" && path === "/presets") {
            emitJSON(res, 200, BALANCE_PRESETS);
            return;
          }
          if (req.method === "GET" && path === "/reports") {
            emitJSON(res, 200, listBalanceReports(BALANCE_REPORTS_DIR));
            return;
          }
          const report = /^\/reports\/([^/]+)$/.exec(path);
          if (req.method === "GET" && report) {
            const result = readBalanceReport(
              BALANCE_REPORTS_DIR,
              decodeURIComponent(report[1]!),
            );
            emitJSON(
              res,
              result.status === "ok" ? 200 : result.status === "missing" ? 404 : 400,
              result.status === "ok" ? result.report : result,
            );
            return;
          }
          if (req.method === "POST" && path === "/run") {
            const { request, name } = JSON.parse(await readBody(req)) as {
              request?: BalanceRequest;
              name?: unknown;
            };
            if (
              !request ||
              !Array.isArray(request.matchups) ||
              typeof request.seeds?.count !== "number" ||
              typeof name !== "string"
            ) {
              emitJSON(res, 400, {
                status: "error",
                error: "Body must be { request, name }",
              });
              return;
            }
            const started = balanceRuns.start(
              request,
              // eslint-disable-next-line no-restricted-globals -- wall-clock time only names the report file
              runReportName(name, new Date().toISOString()),
            );
            if (started.status === "busy") {
              emitJSON(res, 409, {
                status: "busy",
                error: "A balance run is already in progress",
              });
              return;
            }
            emitJSON(res, 200, { runId: started.runId });
            return;
          }
          const run = /^\/run\/([^/]+)$/.exec(path);
          const cancel = /^\/run\/([^/]+)\/cancel$/.exec(path);
          if ((req.method === "GET" && run) || (req.method === "POST" && cancel)) {
            const state = run
              ? balanceRuns.get(run[1]!)
              : balanceRuns.cancel(cancel![1]!);
            if (!state) emitJSON(res, 404, { status: "missing" });
            else emitJSON(res, 200, state);
            return;
          }
          next();
        } catch (e) {
          emitJSON(res, 400, { status: "error", error: (e as Error).message });
        }
      },
    );

    // GET /api/portraits — every class portrait filename in src/art/portraits
    server.middlewares.use(
      "/api/portraits",
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "GET") return next();
        try {
          emitJSON(res, 200, listPortraits(ART_DIR));
        } catch (e) {
          emitJSON(res, 500, { status: "error", error: (e as Error).message });
        }
      },
    );

    // GET /api/art-families — scan src/art for emblem images, return (family, tier) tuples
    server.middlewares.use(
      "/api/art-families",
      (
        req: IncomingMessage,
        res: ServerResponse,
        next: Connect.NextFunction,
      ) => {
        if (req.method !== "GET") return next();
        try {
          emitJSON(res, 200, scanArtFamilies(ART_DIR));
        } catch (e) {
          emitJSON(res, 500, { status: "error", error: (e as Error).message });
        }
      },
    );
  },
});

// Production parity (ticket 04): the build validates that every canonical
// art asset referenced by valid content (plus the card-back fallback) exists
// in the canonical art root — failing the build otherwise — and packages
// exactly those files at the same public URLs the dev middleware serves.
const artServingPlugin = (): Plugin => ({
  name: "cms-art-serving",
  apply: "build",
  generateBundle() {
    const cards = JSON.parse(readFileSync(CARDS_FILE, "utf8")) as Array<
      Record<string, unknown>
    >;
    const plan = validateArtPackaging(referencedArtFilenames(cards), ART_DIR);
    if (!plan.ok) {
      this.error(
        `Missing canonical art assets referenced by content: ${plan.missing.join(", ")}`,
      );
      return;
    }
    for (const filename of plan.packaged) {
      this.emitFile({
        type: "asset",
        fileName: `art/base_cards/cut/${filename}`,
        source: readFileSync(join(ART_DIR, filename)),
      });
    }
    // Class portraits likewise: every one a class names must exist.
    const classes = JSON.parse(readFileSync(CLASSES_FILE, "utf8")) as Record<
      string,
      { smallImage?: unknown; largeImage?: unknown }
    >;
    const portraits = validatePortraitPackaging(
      referencedPortraitFilenames(classes),
      ART_DIR,
    );
    if (!portraits.ok) {
      this.error(
        `Missing class portraits referenced by content: ${portraits.missing.join(", ")}`,
      );
      return;
    }
    for (const { filename, onDisk } of portraits.packaged) {
      this.emitFile({
        type: "asset",
        fileName: `art/${PORTRAITS_SUBDIR}/${filename}`,
        source: readFileSync(join(ART_DIR, PORTRAITS_SUBDIR, onDisk)),
      });
    }
  },
});

export default defineConfig({
  plugins: [tailwindcss(), svelte(), APIMiddleware(), artServingPlugin()],
  server: {
    host: true, // listen on all interfaces so LAN devices can connect
    // Allow serving files from repo root (so art images and data files are reachable)
    fs: {
      allow: [REPO_ROOT],
    },
    // Open browser on startup
    open: true,
  },
});
