# The Darkest Age

A multiplayer card-battle game. Authoritative server (`src/server/`), Vite
web client (`src/client/`), and a standalone card editor (`src/cms/`).
This document covers **running and testing locally**.

The client is presentation-only — it receives authoritative battle views from
the WebSocket server and never simulates or resolves anything itself. The
architecture (Content → Rules → Session → Transport/Server) is described in
[`ARCHITECTURE.md`](ARCHITECTURE.md); domain language lives in
[`CONTEXT.md`](CONTEXT.md).

## Prerequisites

- **Node** and **pnpm** (the project uses pnpm; `npm`/`yarn` lockfiles are not
  used at the repo root).

From a clean checkout:

```sh
pnpm install
```

## Quick start (single machine)

One command starts both the game server and the Vite dev client:

```sh
pnpm dev
```

- **Game server** — `src/server/index.ts`, bound to `0.0.0.0:8787` by default.
- **Client** — Vite dev server on port **5173**, started with `--host` so
  other devices on the LAN can reach it too. It proxies `/ws` (the game
  WebSocket) and `/health` to the game server, so a browser only ever talks
  to port 5173.

### Auto-generated lobby URLs

Right after the startup banner, the server prints **two copy-paste lobby
URLs** — one for this machine and one for a second device on the LAN:

```
lobby URLs (open one per device, then create or join a room):
  host: http://localhost:5173/
  lan:  http://<lan-ip>:5173/
```

The client connects to `/ws` on the page origin, which the Vite dev server
(`vite.config.ts`) proxies to the game server on `TDA_PORT`/`PORT`
(default 8787), so the URLs need no `?server=` override. An explicit
`?server=ws://<host>:<port>/ws` still wins when given.

### Playing through the lobby

1. Enter a display name in the chip at the top right. The browser remembers it.
2. The left rail lists every room on the server, live. Click an open room to
   join it, or press **New room** for Solo vs AI, Co-op vs AI, or Player vs
   Player. Whoever creates a room is its **Host** (♛).
3. Pick a deck for your seat from the gallery. The Host can click an AI seat
   to choose its deck.
4. Press **Ready**. When every human seat is filled and ready, the Host
   presses **Start ▶**.
5. When the battle ends, press **Return to lobby** on the banner: same seats
   and decks, ready cleared, so a rematch is one ready and one start away.
   **Leave** in the battle header ends the battle for everyone.

Reloading a tab puts you back in your seat. Each browser tab is a separate
player, so you can test a multi-seat room from one machine.

## Two devices on one LAN

`pnpm dev` is already LAN-reachable; `pnpm dev:lan` starts the same stack and
is the command the playtest guide documents:

```sh
pnpm dev:lan
```

1. From the **host's server banner**, copy the **lan** lobby URL
   (`http://<lan-ip>:5173/`) to the second device. No `?server=` parameter is
   needed.
2. Optional sanity check from the second device:
   `http://<lan-ip>:5173/health` should return `"ready": true`.
3. Both players enter a name and meet in the lobby: one creates a room, the
   other joins it from the room list, both pick decks and ready, and the Host
   starts.

Only the client port (**5173/TCP**) has to be reachable from the second
device; the game server port (8787) stays behind the Vite proxy.

Verification and the full acceptance checklist (firewall notes, health check,
non-guarantees) are in [`docs/lan-playtest.md`](docs/lan-playtest.md).

## Server endpoint configuration

The server resolves its bind and advertised URLs from environment variables
(see `src/server/endpoint-config.ts` for the full precedence rules):

| Env var                  | Effect                                                                      |
| ------------------------ | --------------------------------------------------------------------------- |
| `TDA_PORT` (then `PORT`) | Server port (default **8787**)                                              |
| `TDA_BIND_HOST`          | Explicit bind host (wins over the loopback flag)                            |
| `TDA_LOOPBACK_ONLY=1`    | Bind `127.0.0.1` only                                                       |
| `TDA_CLIENT_ORIGIN`      | Split-deployment browser origin override                                    |
| `TDA_WS_URL`             | Explicit browser WebSocket endpoint override                                |
| `TDA_CLIENT_PORT`        | Client (Vite) port used in the auto-generated lobby URLs (default **5173**) |

The startup banner prints the effective bind, the advertised browser URL, the
WebSocket endpoint (`/ws`), and a development-limitations notice. The server
also serves a health/readiness endpoint:

- `GET /health` or `GET /healthz` → HTTP **200** with
  `{ "ready": true, ... }` when ready (HTTP 503 with a `reason` otherwise).
  During development `/health` is also reachable through the client at
  `http://<host>:5173/health`.

## Running the checks

The repository's single supported verification workflow (ADR 0004) runs from
the root:

```sh
pnpm verify
```

This runs, across the game **and** the card editor: type checks, lint, unit
tests, content validation, asset checks, and production builds. Run the
individual pieces:

| Script                   | Purpose                                           |
| ------------------------ | ------------------------------------------------- |
| `pnpm test`              | Game unit tests (`tsx --test test/**/*.test.ts`)  |
| `pnpm test -- <pattern>` | A subset of game tests by pattern                 |
| `pnpm build`             | Game type-check (`tsc --noEmit`)                  |
| `pnpm lint`              | ESLint over the repo                              |
| `pnpm build:client`      | Production client build (`vite build`) to `dist/` |

The editor ships its own scripts — see
[`src/cms/README.md`](src/cms/README.md) for `npm run dev`,
`check`, `test`, and `build`.

### Testing quotes & rule engine in isolation

The rules/domain code (`src/rules/`, `src/content/`, `src/session/`) is
plain TypeScript with no network or DOM dependency, so tests run fast under
`tsx` with no browser. Add tests as `test/**/*.test.ts`; the server seams
(`bootstrap`, `endpoint-config`, `health`, `player-sessions`) are built to be
injected and tested without opening sockets.

## Troubleshooting

- **Client shows connection diagnostics before battle** — if a player typed a
  wrong address, the failure reason appears on screen (there is no page-level
  false start). A WebSocket handshake that gets no answer within 5 seconds is
  abandoned and retried with backoff rather than hanging on "Connecting…".
- **Stale `?server=` links** — older lobby URLs carried
  `?server=ws://<host>:8787/ws`. They still work if port 8787 is open, but the
  plain `http://<host>:5173/` URL is preferred.
- **Dropped connection mid-battle** — the client reconnects and resumes the
  seat automatically. A player gone longer than the 5-minute grace period
  loses their seat, which abandons the battle for everyone.
- **Another device can't reach the server** — check that firewalls (macOS
  Application Firewall, Windows Defender, `ufw`, …) allow **5173/TCP** (the
  game server is reached through the Vite proxy), and that both devices are on the same trusted LAN.
- **Restart loses every session** — sessions and rooms are process-local and
  unauthenticated. After a server restart, players must re-enter via a fresh
  page load. No TLS, no NAT traversal, no internet relay — development/LAN
  only.

## Related docs

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — four-layer architecture and seams
- [`CONTEXT.md`](CONTEXT.md) — ubiquitous language and ADR index
- [`SPEC.md`](SPEC.md) — game and epic specs
- [`docs/lan-playtest.md`](docs/lan-playtest.md) — two-device playtest guide
- [`src/cms/README.md`](src/cms/README.md) — the card editor
