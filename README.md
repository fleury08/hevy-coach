# Hevy Coach

<!-- [AI ASSISTED CODE] -->

[![CI](https://github.com/fleury08/hevy-coach/actions/workflows/ci.yml/badge.svg)](https://github.com/fleury08/hevy-coach/actions/workflows/ci.yml)

A local mirror of your Hevy training history plus an LLM coach that reads that mirror and
writes programs back into Hevy — after you approve them.

Hevy stays the source of truth. This app never edits your history: the only write path is
creating a **routine**, and only when you press *Push to Hevy* on a draft.

## What it does

| Piece | Behaviour |
| --- | --- |
| **Mirror** | Pages through the Hevy Public API into SQLite (`data/hevy.db`). Full sync pulls workouts, exercise templates, routines, folders and body measurements — and prunes mirrored routines that no longer exist upstream (deleted in the Hevy app). Incremental sync uses `/v1/workouts/events`, so edits and deletions upstream are reflected locally. |
| **Memory** | Builds a ~1–2k token markdown brief from the mirror: weekly volume, sets per muscle group, top sets, estimated 1RM (Epley), RPE, rest gaps, bodyweight. This is what the coach actually reads. |
| **Coach** | An agent loop over any OpenAI-compatible endpoint with 12 read-only tools (history, per-exercise progression, muscle balance, PRs, routine search…) and one write tool, `propose_routine`, which creates a local draft. Tools travel in the OpenAI `{type:'function',function:{…}}` envelope, and repeated lookups are answered from the earlier result instead of burning a round. |
| **Chat editing** | Every message can be rewritten, re-run or deleted from the chat: editing the first prompt renames the thread, resending drops that answer and everything after it, deleting removes the message and everything after it. Re-running uses no tools and no tool-call history as a last resort, so endpoints whose chat template chokes on tool turns still answer. |
| **Drafts** | Every proposal is validated (exercise ids must exist, every set needs reps/range/duration/distance) and shown for review. Pushing is a human action, pre-checked against the free plan's 4-routine limit. Decided drafts can be hidden — kept for history but out of the list — or removed (two-click confirm + short undo window), which deletes only the local row and leaves pushed routines in Hevy. Mirrored routines can likewise be hidden locally via the “In Hevy” tab. |
| **Dashboard** | Weekly working sets, muscle-group load, personal records, recent sessions that expand to set-level detail (same component as `/history`). Pure CSS/SVG charts — no chart library. |
| **Theme** | Dark / light toggle persisted in `settings` (`theme`), pre-painted via `app.html` to avoid flash. Server is canonical; `localStorage['hevy-theme']` mirrors it for first paint. |
| **Shortcuts** | `/` focuses search on History/Exercises, `s` triggers incremental sync, `g`+letter jumps to nav sections (`g+d/h/e/r/c/s`). Keyboard-friendly, disabled while typing. |
| **PWA** | Web manifest + service worker for install on mobile. SW precaches only hashed build/static assets, never `/api/*`, `/login`, `/logout`. Icons and theme-color meta included. |
| **Export** | `GET /api/export?format=json|csv` dumps the mirror: workouts+sets, routines, drafts, coach threads, measurements, settings (API keys excluded). Settings page shows counts and download links. |
| **Access** | One shared password (`APP_PASSWORD`) gates every page and every `/api` route. Signed httpOnly cookie for 30 days, lockout after 8 wrong attempts. |

Working sets exclude warmups throughout. Weeks start on Monday, using the configured timezone.

## Stack

- **SvelteKit 3** (`@sveltejs/adapter-node`) — route handlers proxy Hevy so the API key never
  reaches the browser.
- **better-sqlite3** — the mirror and the coach's conversation/draft store.
- **Hand-rolled OpenAI-compatible client** (`src/lib/server/llm.ts`) — SSE parsing plus
  streaming tool-call assembly, so OpenAI, OpenRouter, Ollama, LM Studio or a private gateway
  all work with the same code.
- **NDJSON streaming** on `POST /api/coach` (`delta`, `tool`, `draft`, `usage`, `status`, `error`, `done`).
- Long syncs run in the background and are polled, so a big library can't time out a request.

## Setup

```bash
npm install
cp .env.example .env      # then fill it in
npm run dev               # http://127.0.0.1:5177
```

`.env`:

| Variable | Notes |
| --- | --- |
| `HEVY_API_KEY` | Hevy Pro → hevy.com → Settings → Developer. Server-side only, masked in the UI, never sent to the browser. |
| `LLM_BASE_URL` | Root that exposes `/chat/completions`, e.g. `https://api.openai.com/v1`, `https://openrouter.ai/api/v1`, `http://localhost:11434/v1`. |
| `LLM_API_KEY` | Local endpoints usually accept any non-empty string. |
| `LLM_MODEL` | A model with tool calling. Small local models often ignore tools — the client retries without them if the endpoint rejects them outright. |
| `HEVY_DB_PATH` | Defaults to `data/hevy.db`. Delete the file to start over; Hevy itself is untouched. |
| `APP_PASSWORD` | Gates every page and every `/api` route. Empty or missing = open app. Changing it signs all browsers out. |

Values saved in **Settings** are stored in SQLite and win over `.env`, so the app can be
re-configured without a restart. Changing the timezone rebuilds the cached session dates.

## Production

```bash
npm run build
PORT=3000 node build/index.js
```

On boot the server refreshes the mirror in the background if the last sync is older than 6h
(`src/hooks.server.ts`). To keep it fresh on a schedule:

```bash
npm run sync:cron    # curl -X POST /api/sync {"mode":"incremental"}
```

`sync:cron` takes `APP_PASSWORD` from the environment and falls back to reading it from `.env`.

## Docker

```bash
docker build -t hevy-coach .
docker run -d -p 3000:3000 -v hevy-data:/data --env-file .env hevy-coach
```

or with compose, which interpolates the same values out of `./.env`:

```bash
docker compose up -d --build     # http://127.0.0.1:3000
docker compose logs -f
```

`Dockerfile` is a three-stage `node:22-alpine` build (~190 MB). What matters when you change it:

- **No compiler in the image.** `npm ci --ignore-scripts` is deliberate: better-sqlite3@13
  ships prebuilt SQLite binaries (`prebuilds/linux-x64.node`, `linuxmusl-x64.node`, arm64
  too), and npm would otherwise still try `node-gyp rebuild` because of the bundled
  `binding.gyp`. The image builds for `linux/amd64` and `linux/arm64` without python or g++.
  The runtime tree comes from a separate `npm ci --omit=dev` stage, so the container carries
  only `better-sqlite3` + `node-addon-api` (~27 MB, mostly the bundled prebuilds); Vite,
  Svelte and Tailwind stay in the build stage. The built server needs nothing else — its
  only bare import is `better-sqlite3`, everything else is bundled into `build/server`.
- **The mirror lives on a volume.** `HEVY_DB_PATH=/data/hevy.db`, `/data` is a `VOLUME`
  owned by `node` (uid 1000). With a bind mount instead of a named volume, `chown -R
  1000:1000 ./data` first, and keep it on local disk — SQLite's WAL/shm files do not like
  network filesystems. `data/` is git- and docker-ignored, so the DB never becomes a layer.
- **Secrets are never baked in.** `.dockerignore` drops `.env`; pass `HEVY_API_KEY`,
  `LLM_API_KEY`, `APP_PASSWORD` with `-e`, `--env-file` or compose. Note that a settings
  value saved through `/settings` is stored in SQLite and wins over the environment, so a
  key set in the UI survives an image rebuild but not a wiped volume.
- **Runs as `node`, not root**, and stops cleanly: adapter-node handles `SIGTERM`/`SIGINT`.
- **Healthcheck** polls `/favicon.svg`. Static assets are served before the password gate,
  so it passes without a session; `/api/*` would answer 401 instead.
- **Behind a TLS reverse proxy** the session cookie's `Secure` flag already follows
  `X-Forwarded-Proto` on its own. Only set `PROTOCOL_HEADER` / `HOST_HEADER` if the proxy
  rewrites those headers — otherwise a client can spoof them.

### CI and the published image

`.github/workflows/ci.yml` runs `npm run check` and `npm test` on Node 22 and 24, then builds
the same `Dockerfile` for `linux/amd64` **and** `linux/arm64` (QEMU + BuildKit) and publishes it
to GitHub Packages:

| Event | Result |
| --- | --- |
| Push to `main` | `ghcr.io/fleury08/hevy-coach:main`, `:latest`, `:sha-<short>` |
| Tag `v1.2.3` | `:1.2.3`, `:1.2`, `:latest` |
| Pull request into `main` | image is built, nothing is pushed |

To run a published image instead of building one:

```bash
docker login ghcr.io -u <github-user> --password-stdin   # only needed if the repo is private
docker pull ghcr.io/fleury08/hevy-coach:latest
docker run -d -p 3000:3000 -v hevy-data:/data --env-file .env ghcr.io/fleury08/hevy-coach:latest
```

A GHCR package inherits its repository's visibility, so a private repo means a private image:
log in first with a PAT that has `read:packages` (`gh auth token | docker login ghcr.io -u
<user> --password-stdin` works too). Publishing needs **no repository secrets** — the job uses
the built-in `GITHUB_TOKEN` with `packages: write`. Nothing secret is passed to the build:
`APP_PASSWORD`, `HEVY_API_KEY` and `LLM_API_KEY` are read from the environment at run time, and
`.dockerignore` keeps `.env` out of the build context even on CI.

## Password protection

Set `APP_PASSWORD` in `.env` and the whole app is behind a sign-in screen: `src/hooks.server.ts`
rejects unauthenticated requests, sending pages to `/login` and answering `/api/*` with 401.
A correct password sets an httpOnly `SameSite=Lax` cookie holding an HMAC of the secret, so
restarting the server keeps browsers signed in while changing the password revokes all of them.
Eight wrong attempts from one client lock it for 15 minutes; the counter is in memory only.

Sign-in is `POST /api/login` with JSON, like every other write here — not a form action, because
adapter-node assumes `https` unless `PROTOCOL_HEADER` is set and Kit then rejects plain-http form
POSTs as cross-site. Scripts and cron jobs skip the cookie with `Authorization: Bearer <password>`.

* Behind TLS, send `X-Forwarded-Proto` from the proxy: that is what decides whether the session
  cookie gets the `Secure` flag.
* Sign out forgets that browser only — there is no session store to revoke a stolen cookie.
  Change `APP_PASSWORD` to kick everyone out.
* Leaving `APP_PASSWORD` empty means no gate. That is fine on `127.0.0.1`, not on a host
  others can reach.

## Routes

Pages: `/login` sign-in · `/` dashboard with expandable recent sessions · `/history` sessions with set-level drill-down · `/exercises` library and progression · `/exercises/[id]` curve + session log · `/routines` drafts and mirrored routines · `/coach` chat + memory pack viewer · `/settings` keys, model, locale, mirror status, export links, access. `GET /logout` drops the session cookie.

API: `/api/login` (POST) · `/api/settings` (GET/PUT/POST-verify) · `/api/sync` (GET status, POST start) · `/api/workouts[/id]` (list supports `q`, `muscle`, `since`, `until`) · `/api/exercises[/id]` · `/api/analytics` · `/api/memory` · `/api/routines` (GET) · `/api/routines/[id]` (PATCH to hide/unhide locally) · `/api/drafts/[id]` (GET, PATCH to hide/unhide, DELETE to remove it) · `/api/drafts/[id]/push` · `/api/drafts/[id]/discard` · `/api/coach[/threadId]` (GET thread, DELETE thread) · `/api/coach/[threadId]/[messageId]` (GET, PATCH to rewrite a message, DELETE to drop it and everything after it) · `POST /api/coach` also accepts `regenerateFrom` to re-run a stored prompt · `/api/llm/models` · `/api/export?format=json|csv` (mirror backup, API keys excluded).

## Layout

```
src/lib/server/
  auth.ts        password gate, signed session cookie, per-client lockout
  hevy.ts        typed API client, throttle + 429 backoff
  sync.ts        full/incremental mirror, progress reporting
  db.ts          schema (settings, templates, workouts, sets, routines, drafts, threads)
  analytics.ts   volume, muscle balance, progression, PRs, session paging
  memory.ts      the training-memory pack handed to the model
  llm.ts         OpenAI-compatible streaming + tool calls
  coach.ts       agent loop, tool definitions, thread persistence
  drafts.ts      validation + the single Hevy write path
tests/           vitest: dates, analytics/mirror, drafts/push, llm stream, markdown, auth
```

## Tests

```bash
npm test      # 153 tests: date maths, mirror upserts/cascades/prune, analytics maths (incl. `since`
              # filter), draft validation, hide/remove/undo and the draft endpoints, the routine-limit
              # pre-check on push, the exact Hevy POST body, SSE/tool-call
              # reassembly, the password gate (cookie signing, bearer auth, lockout, open-redirect guard),
              # theme, shortcuts, export, PWA assets
npm run check # svelte-check
npm run build
```

## Notes and limits

- Hevy's public API requires **Pro**. `POST /v1/routines` answers 403 on the free plan.
- There is no delete endpoint for routines in the public API — delete in the Hevy app if you
  push something you don't want.
- Estimated 1RM is a heuristic (Epley), ignores sets above 20 reps and warmups, and is only as
  good as what you log. RPE is only available where you recorded it.
- The coach is grounded in the mirror but can still be wrong; it cannot push anything itself.
