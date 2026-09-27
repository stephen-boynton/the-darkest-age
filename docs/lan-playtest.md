# LAN playtest guide (milestone: two devices on one LAN)

One documented command starts the LAN-playtest stack from a clean checkout.
Players find each other in the in-game lobby: a live room list, rooms per
mode, deck selection, ready, and a Host-started battle. There is no
matchmaking queue and no room URL.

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

The server banner prints two lobby URLs. For the **host machine** itself use
the **host** one: `http://localhost:5173/`.

For the **second device** on the LAN, share the **lan** one:

```
http://<lan-ip>:5173/
```

Neither needs a `?server=` override: the client connects to `/ws` on the page
origin, and the Vite dev server (`vite.config.ts`) proxies that to the game
server. A `?server=` override (documented with `deriveServerUrl` in
`src/client/connection-client.ts`) still wins when given, for split setups.

- `<lan-ip>` is the same LAN address shown in the server's startup banner.
- Each player enters a display name, then one creates a room for the mode
  (`Solo vs AI`, `Co-op vs AI`, or `Player vs Player`) and the other joins it
  from the room list. Everyone picks a deck and readies; the Host starts.
- The client shows connection diagnostics in its Connecting…/Reconnecting…
  overlay, so a player who typed a wrong address sees the failure reason on
  screen.
- Reloading a tab resumes that player's session and seat. Each tab is a
  separate player.

## Assumptions and explicit non-guarantees

**Assumptions**

- Both devices are on the same trusted LAN.
- The browser on the second device is a current desktop or mobile browser
  with WebSocket support.
- Host firewalls (macOS Application Firewall, Windows Defender Firewall,
  `ufw`, …) allow inbound connections on the Vite client port (default
  **5173**, TCP). The second device reaches the game server through the Vite
  proxy, so the server port (default **8787**) only needs to be open for a
  `?server=` override that points at it directly. The first run may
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
- A player whose connection stays down past the 5-minute reconnect grace
  period loses their seat; mid-battle, that abandons the battle for everyone.

## Manual two-device acceptance checklist

Run through this on the actual playtest hardware and record the evidence
below; it feeds the follow-on connection-and-ownership-hardening spec.

| Step | What to do | Pass criterion |
| --- | --- | --- |
| 1 | Start `pnpm dev:lan` from a clean checkout | Both banners print; no startup failure output |
| 2 | Note the effective bind address and port from the server banner | e.g. `0.0.0.0:8787`, advertised `ws://<lan-ip>:8787` |
| 3 | On the **second device**, open the health check in a browser: `http://<lan-ip>:5173/health` (proxied to the server) | HTTP 200 JSON body with `"ready": true` |
| 4 | On the **second device**, open the shared lobby URL and enter a name | The lobby shows the room list; connection diagnostics do not report a failure |
| 5 | Create a co-op or PvP room on one device and join it from the other; both ready, the Host starts | Both seats fill; the battle starts on both devices with each player's chosen deck |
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
