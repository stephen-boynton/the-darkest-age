# LAN playtest guide (milestone: two devices on one LAN)

One documented command starts the LAN-playtest stack from a clean checkout.
Direct room entry is preserved — no matchmaking or lobby is introduced, and
PvE/co-op/PvP mode selection stays governed by the authoritative runtime.

## Prerequisites (clean checkout)

```sh
pnpm install
```

Node with pnpm, as for every other workflow in this repository (the single supported check
workflow is ADR 0004, `docs/adr/0004-integrated-check-workflow.md`).

## One command to start the stack

```sh
pnpm dev:lan
```

This starts, together:

- **dev:server** — the game server (`src/server/index.ts`), bound to `0.0.0.0`
  (LAN-capable) on port `8787` by default. `TDA_PORT`/`PORT`, `TDA_BIND_HOST`,
  and `TDA_LOOPBACK_ONLY=1` override this (see `src/server/endpoint-config.ts`).
- **dev:client** — the Vite dev client with `--host`, so it is reachable from
  other devices on the LAN (default port `5173`).

Watch the startup banners. The **server banner** prints the **effective bind
address and port**, the advertised **browser URL**, the **WebSocket endpoint**,
and the development-limitations notice; the Vite banner prints its own
local/network URLs. The server banner is the source of truth for the
effective bind (the advertised URLs use the machine's LAN
address when one is discoverable).

## Sharing one usable URL from host to player

For the **host machine** itself, localhost works but still needs the server
override (the Vite page origin is not the game server):
`http://localhost:5173/?server=ws://localhost:8787&room=<room>&mode=<mode>`.

For the **second device** on the LAN, share one URL that carries both the
client origin and the explicit server override (split client/server
deployment — the Vite page origin is not the game server, so the
`?server=` override documented in `src/client/battle-client.ts` is required
in this split client/server setup):

```
http://<lan-ip>:5173/?server=ws://<lan-ip>:8787&room=<room>&mode=<mode>
```

- `<lan-ip>` is the same LAN address shown in the server's startup banner.
- `<room>` must match the protocol room pattern; `<mode>` is `pve`, `coop`,
  or `pvp`. This is direct room entry: the player opens the URL and joins —
  no matchmaking step.
- The client shows connection diagnostics (ticket 05) before room entry, so a
  player who typed a wrong address sees the failure reason on screen.

## Assumptions and explicit non-guarantees

**Assumptions**

- Both devices are on the same trusted LAN.
- The browser on the second device is a current desktop or mobile browser
  with WebSocket support.
- Host firewalls (macOS Application Firewall, Windows Defender Firewall,
  `ufw`, …) allow inbound connections on the server port (default **8787**,
  TCP) and the Vite client port (default **5173**, TCP). The first run may
  prompt — accept for private networks.

**This milestone does not guarantee**

- **No internet reachability** — the setup is LAN-only.
- **No authentication** — sessions are process-local and unauthenticated.
- **No persistence** — a server restart loses all process-local sessions and
  seat ownership; players must re-enter through a fresh page load.
- **No scaling** — this is a two-device playtest setup, not a service.
- **No TLS** — plain `http://` and `ws://` only; do not use on untrusted
  networks.
- **No NAT traversal** — devices must be on the same LAN; no relay or hole
  punching.
- Additionally, an idle room disposal terminates sessions still owning its
  seats — process-local session loss, never durable recovery.

## Manual two-device acceptance checklist

Run through this on the actual playtest hardware and record the evidence
below; it feeds the follow-on connection-and-ownership-hardening spec.

| Step | What to do | Pass criterion |
| --- | --- | --- |
| 1 | Start `pnpm dev:lan` from a clean checkout | Both banners print; no startup failure output |
| 2 | Note the effective bind address and port from the server banner | e.g. `0.0.0.0:8787`, advertised `ws://<lan-ip>:8787` |
| 3 | On the **second device**, open the health check in a browser: `http://<lan-ip>:8787/health` | HTTP 200 JSON body with `"ready": true` |
| 4 | On the **second device**, open the shared playtest URL | Battle screen starts; connection diagnostics do not report a failure |
| 5 | Join the same room from the host device | Both seats fill; mode behaviour (PvE/co-op/PvP) is authoritative and unchanged |
| 6 | Note any firewall or browser restrictions encountered | Recorded below |

**Evidence to record**

- Host OS and browser (host device): ______________
- Second-device OS and browser: ______________
- Effective bind address and port (from the server banner): ______________
- Health check from second device: ☐ succeeded (HTTP 200, `ready: true`) ☐ failed — details: ______________
- Firewall restrictions encountered: ______________
- Browser restrictions encountered (mixed-content warnings, permissions,
  blocked WebSockets, etc.): ______________
- Other observations for the hardening spec: ______________
