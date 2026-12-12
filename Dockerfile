# syntax=docker/dockerfile:1
# [AI ASSISTED CODE] Hevy Coach — production image.
#
#   docker build -t hevy-coach .
#   docker run -d -p 3000:3000 -v hevy-data:/data --env-file .env hevy-coach
#
# better-sqlite3 v13 ships prebuilt SQLite binaries for linux-x64/arm64 in both glibc
# and musl flavours, so this image never runs node-gyp: no python, make or g++ anywhere.
# Node 22 is the floor — better-sqlite3@13 requires >=22 and adapter-node wants a modern
# fetch/stream stack.

# --------------------------------------------------------------------------- build
FROM node:22-alpine AS build
WORKDIR /app

# Dependencies first so the layer is reused when only sources change.
#
# --ignore-scripts is deliberate: better-sqlite3@13 ships prebuilt SQLite binaries for
# linux/darwin/win32 x64+arm64 (glibc *and* musl) and npm still tries node-gyp because of
# the bundled binding.gyp. Skipping scripts keeps that compile — and python/gcc — out of
# the image; lib/binding.js falls back to prebuilds/linux-x64.node or
# prebuilds/linuxmusl-x64.node. Vite/esbuild/rollup need no postinstall: their platform
# binaries come from optionalDependencies.
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# .dockerignore keeps .env, data/, .git, node_modules and build out of this copy.
COPY . .

# Kit bundles the server (better-sqlite3 stays external, see vite.config.ts).
RUN npm run build

# Production dependencies only — `npm prune --omit=dev` keeps dev deps in npm 10, so the
# runtime tree comes from a clean install instead: better-sqlite3 + node-addon-api.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

# -------------------------------------------------------------------------- run
FROM node:22-alpine AS runtime
WORKDIR /app

# PORT/HOST are read by adapter-node; HEVY_DB_PATH is resolved by src/lib/server/db.ts.
# Absolute, and on a volume, so the mirror survives container replacement.
ENV NODE_ENV=production \
	PORT=3000 \
	HOST=0.0.0.0 \
	HEVY_DB_PATH=/data/hevy.db

COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node --from=deps /app/node_modules ./node_modules
COPY --chown=node:node --from=build /app/build ./build

# SQLite needs a writable directory (WAL + shm files live next to the db).
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]

USER node
EXPOSE 3000

# Static assets are served before the password gate, so /favicon.svg is a free liveness
# probe: 200 means the listener is up and SvelteKit's asset layer is answering.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
	CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/favicon.svg').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

# Graceful shutdown: adapter-node handles SIGTERM/SIGINT, so Docker's default stop works.
CMD ["node", "build/index.js"]
