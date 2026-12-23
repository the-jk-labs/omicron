# syntax=docker/dockerfile:1
# Backend: Deno + Hono + Fedify + Drizzle.
# Built from the repository root (see docker-compose.yml), so the API contract in packages/contract is in reach:
#   docker build -f apps/backend/Dockerfile .
# The image keeps the repository's layout, which the app's `link:../../packages/contract` dependency relies on.

# --- deps: resolve node_modules from the lockfiles ---------------------------
FROM ghcr.io/pnpm/pnpm:12 AS deps
RUN pnpm runtime set node 24.22.3 -g
WORKDIR /app/packages/contract
COPY packages/contract/package.json packages/contract/pnpm-lock.yaml packages/contract/pnpm-workspace.yaml ./
# Store lives outside /pnpm/store so the mount doesn't hide the Node runtime
RUN --mount=type=cache,id=pnpm,target=/var/cache/pnpm \
    pnpm install --store-dir /var/cache/pnpm --frozen-lockfile --prod
WORKDIR /app/apps/backend
COPY apps/backend/package.json apps/backend/pnpm-lock.yaml apps/backend/pnpm-workspace.yaml ./
COPY apps/backend/patches ./patches
# Runtime dependencies only: Deno runs the TypeScript itself, and migrations go
# through drizzle-orm, so the type checker, linters, test runner and drizzle-kit
# have no place in the image.
RUN --mount=type=cache,id=pnpm,target=/var/cache/pnpm \
    pnpm install --store-dir /var/cache/pnpm --frozen-lockfile --prod

# --- runtime: Deno with the installed dependencies --------------------------
FROM denoland/deno:2.9.10

WORKDIR /app/packages/contract
COPY packages/contract/package.json ./
COPY packages/contract/src ./src
COPY --from=deps /app/packages/contract/node_modules ./node_modules

WORKDIR /app/apps/backend
COPY apps/backend/deno.json apps/backend/package.json ./
COPY --from=deps /app/apps/backend/node_modules ./node_modules
COPY apps/backend/src ./src
COPY apps/backend/drizzle ./drizzle
# The bundled font the generated share card is drawn in (lib/ogCard.ts). Without
# it every card render fails and posts without an image share the brand tile —
# which is the failure this exists to fix, and a silent one.
COPY apps/backend/assets ./assets
# The one-off maintenance tasks (`deno task backfill:*`), so an operator can run
# one against the live database with `docker compose exec backend`. They are
# never started by the container itself.
COPY apps/backend/scripts ./scripts

# App-owned writable data dirs; /app stays root-owned so the runtime cannot
# modify its own code. `deno` is uid/gid 1993 (distinct from Anubis's 1000).
RUN mkdir -p /data/uploads /data/state \
 && chown deno:deno /data/uploads /data/state
ENV UPLOADS_DIR=/data/uploads
ENV STATE_DIR=/data/state

USER deno

# Pre-compile / cache modules, the scripts included — a backfill run inside a
# container should not have to reach the network for its dependencies.
RUN deno cache src/main.ts scripts/*.ts

# main.ts runs migrations on startup, then serves.
EXPOSE 8000
CMD ["deno", "run", "-A", "src/main.ts"]
