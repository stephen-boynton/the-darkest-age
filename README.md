# The Darkest Age

A multiplayer card-battle game. Authoritative server (`src/server/`), Vite
web client (`src/client/`), and a standalone card editor (`src/card-editor/`).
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
- **Client** — Vite dev server on port **5173**.

### Auto-generated room URLs

Right after the startup banner, the server prints **two copy-paste URLs for the
same room** — one for this machine and one for a second device on the LAN —
so you can start testing immediately without hand-assembling the query string:

```
room entry URLs (same room — copy one per device):
  host: http://localhost:5173/?server=ws://<host>:8787/ws&room=playtest&mode=pve
  lan:  http://<lan-ip>:5173/?server=ws://<host>:8787/ws&room=playtest&mode=pve
```

Open the **host** URL here and the **lan** URL on the second device to land in
that room together. The room and mode default to `playtest` / `pve` and are
overridable via `TDA_PLAYTEST_ROOM` and `TDA_PLAYTEST_MODE` (the client page
origin differs from the server origin, so each URL carries the explicit
`?server=` override the client needs). You can also build your own URL:

```
http://localhost:5173/?server=ws://localhost:8787&room=<room>&mode=<mode>
```

>`<room>` matches the protocol room pattern; `<mode>` is `pve`, `coop`, or
>`pvp`. Because the Vite page origin (`:5173`) differs from the game server
>(`:8787`), the explicit `?server=` override is required — the client never
>assumes the page's origin is the game server.

## Two devices on one LAN

Start the stack with LAN-capable bindings and a `--host` client:

```sh
pnpm dev:lan
```

From the **host's server banner**, read the advertised LAN address and port
(e.g. `ws://192.168.1.10:8787`). Share one URL with the second device:

```
http://<lan-ip>:5173/?server=ws://<lan-ip>:8787&room=<room>&mode=<mode>
```

Verification and the full acceptance checklist (firewall notes, health check,
non-guarantees) are in [`docs/lan-playtest.md`](docs/lan-playtest.md).

## Server endpoint configuration

The server resolves its bind and advertised URLs from environment variables
(see `src/server/endpoint-config.ts` for the full precedence rules):

| Env var | Effect |
| --- | --- |
| `TDA_PORT` (then `PORT`) | Server port (default **8787**) |
| `TDA_BIND_HOST` | Explicit bind host (wins over the loopback flag) |
| `TDA_LOOPBACK_ONLY=1` | Bind `127.0.0.1` only |
| `TDA_CLIENT_ORIGIN` | Split-deployment browser origin override |
| `TDA_WS_URL` | Explicit browser WebSocket endpoint override |
| `TDA_CLIENT_PORT` | Client (Vite) port used in the auto-generated room URLs (default **5173**) |
| `TDA_PLAYTEST_ROOM` | Room id for the auto-generated room URLs (default `playtest`) |
| `TDA_PLAYTEST_MODE` | Mode for the auto-generated room URLs (default `pve`) |

The startup banner prints the effective bind, the advertised browser URL, the
WebSocket endpoint (`/ws`), and a development-limitations notice. The server
also serves a health/readiness endpoint:

- `GET /health` or `GET /healthz` → HTTP **200** with
  `{ "ready": true, ... }` when ready (HTTP 503 with a `reason` otherwise).

## Running the checks

The repository's single supported verification workflow (ADR 0004) runs from
the root:

```sh
pnpm verify
```

This runs, across the game **and** the card editor: type checks, lint, unit
tests, content validation, asset checks, and production builds. Run the
individual pieces:

| Script | Purpose |
| --- | --- |
| `pnpm test` | Game unit tests (`tsx --test test/**/*.test.ts`) |
| `pnpm test -- <pattern>` | A subset of game tests by pattern |
| `pnpm build` | Game type-check (`tsc --noEmit`) |
| `pnpm lint` | ESLint over the repo |
| `pnpm build:client` | Production client build (`vite build`) to `dist/` |

The editor ships its own scripts — see
[`src/card-editor/README.md`](src/card-editor/README.md) for `npm run dev`,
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
  false start).
- **Another device can't reach the server** — check that firewalls (macOS
  Application Firewall, Windows Defender, `ufw`, …) allow **8787/TCP** and
  **5173/TCP**, and that both devices are on the same trusted LAN.
- **Restart loses every session** — sessions are process-local and
  unauthenticated. After a server restart, players must re-enter via a fresh
  page load. No TLS, no NAT traversal, no internet relay — development/LAN
  only.

## Related docs

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — four-layer architecture and seams
- [`CONTEXT.md`](CONTEXT.md) — ubiquitous language and ADR index
- [`SPEC.md`](SPEC.md) — game and epic specs
- [`docs/lan-playtest.md`](docs/lan-playtest.md) — two-device playtest guide
- [`src/card-editor/README.md`](src/card-editor/README.md) — the card editor