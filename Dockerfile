# Runs the game (server + Vite client) and the card editor in dev mode on
# boynblat-server: the editor's save API only exists as Vite dev middleware,
# and dev mode is what hot-reloads saved content (tsx watch restarts the
# server; Vite HMR reloads the client).
FROM node:24-bookworm-slim

WORKDIR /app

RUN npm install -g pnpm@12.5.1

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY src/cms/package.json src/cms/package-lock.json src/cms/
RUN npm --prefix src/cms ci

COPY . .

# Loopback only: caddy (host network) is the way in from the LAN.
# BROWSER=none stops the editor's `open: true` from launching a browser.
ENV TDA_BIND_HOST=127.0.0.1 TDA_PORT=8787 BROWSER=none

CMD ["pnpm", "exec", "concurrently", "-k", "-n", "server,client,cms", \
     "tsx watch --include 'src/content/data/*.json' src/server/index.ts", \
     "vite --port 5173 --strictPort", \
     "cd src/cms && vite --host 127.0.0.1 --port 5174 --strictPort"]
