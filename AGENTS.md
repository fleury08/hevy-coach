# AGENTS.md — memory for the next agent working in this repo

<!-- [AI ASSISTED CODE] -->

Hevy Coach: SvelteKit 3 + better-sqlite3 local mirror of a Hevy account + LLM coach.
The ONLY write path to Hevy is creating a routine via an approved draft ("Push to Hevy").
Read README.md first for setup, routes, env vars and the full architecture.

## Finding (asked 2026-12-11): can saved routines be REMOVED in this app?

Short answer: only the local **coach drafts** can be removed. Routines inside the Hevy
account **cannot** be deleted through this app — that has to happen in the Hevy app itself.

### What exists today

- `/routines` has two tabs:
  - **Coach drafts** (`routine_drafts` table, `src/lib/server/drafts.ts`) — full lifecycle:
    - Push to Hevy — `POST /api/drafts/[id]/push` (only Hevy write path, `hevy.createRoutine`)
    - Discard — `POST /api/drafts/[id]/discard` → status `discarded`, kept in history
    - Hide/Unhide — `PATCH /api/drafts/[id]` `{hidden: bool}` (kept in DB, out of the lists)
    - Remove — `DELETE /api/drafts/[id]` → two-click confirm, deletes ONLY the local row.
      A pushed draft's routine stays in the Hevy account (see UI hint in DraftCard.svelte).
  - **In Hevy** — read-only list from the SQLite mirror (`routines` table,
    `src/lib/server/routines.ts`, served by `GET /api/routines`). No edit/delete UI, no
    delete API route for mirrored routines.

### Why Hevy-side deletion is impossible from this app

- `src/lib/server/hevy.ts`: routine methods are only `listRoutines`, `getRoutine`,
  `createRoutine`, `listRoutineFolders`. `RequestOptions.method` is typed
  `'GET' | 'POST' | 'PUT'` — DELETE is not even expressible without a code change.
- Hevy's public API has **no** `DELETE /v1/routines/{id}` — verified against
  https://developers.hevy.com/openapi.json on 2026-12-11: `/v1/routines` supports
  GET/POST, `/v1/routines/{routineId}` supports GET/PUT only. The only DELETE in the
  whole spec is `/v1/pinned_notes/{noteId}`. (README "Notes and limits" says the same.)
- Consequence: to remove a routine from the Hevy account, the user must do it in the
  Hevy app (Workout tab → ⋯ → Delete Routine).

### Mirror caveat if you touch this area

- `syncRoutines()` in `src/lib/server/sync.ts` writes with
  `INSERT ... ON CONFLICT(id) DO UPDATE` **and then** prunes rows it did not see upstream
  (`pruneRoutinesNotSeen`, reported as `SyncReport.routinesPruned`) — quick win #6, done
  2026-12-11. A routine deleted in the Hevy app therefore disappears from the "In Hevy"
  tab after the next **full** sync; an incremental sync does not prune (it has no routine
  events endpoint).
- Workout deletions DO propagate via `/v1/workouts/events` (`deleted` events), so sessions
  removed in the Hevy app disappear from the mirror after an Update.
- `routines.hidden` / `routine_drafts.hidden` are local-only display flags: hiding a
  mirrored routine does not remove it from Hevy, and the next full sync does not unhide it
  (pruning only deletes rows, never touches the flag).
- Never try to delete upstream — the Hevy API has no routine DELETE (see above).

## Review fixes applied 2026-12-11 (tests in `tests/ai/review_fixes.test.ts`)

- `+layout.svelte` polls `/api/sync` from an effect keyed on the derived `syncing` boolean
  (the old cleanup killed the interval after one tick and never restarted it). Keep the
  interval out of any effect that re-runs on each poll update.
- `syncProgress()` reclaims a `running: true` flag older than `STALE_SYNC_MS` (30 min) and
  rewrites it as `stage: 'Interrupted'`, so a crashed sync cannot lock the mirror forever.
  Any new sync state must stay recoverable — never assume `running` implies alive.
- `http.intParam(url, name, fallback, min, max)` — every integer query parameter goes
  through it; `Number('abc')` binds into better-sqlite3 as NaN and fails with
  "datatype mismatch" (a 500).
- `PUT /api/settings` rejects non-string fields with 400, and `null`/`""` now **clears** a
  stored setting (falls back to `.env`); date recomputation compares the *effective* zone.
- `deleteThread()` returns a boolean so `DELETE /api/coach/[threadId]` answers 404.
- `pushDraftToHevy()` is serialised by a promise-chain mutex: the free-plan routine-slot
  check and `POST /v1/routines` are two round-trips and must not interleave.
- Kept each blocks must use unique keys — a draft may list the same exercise twice, so
  `DraftCard` keys on `${template_id}:${index}`.

## QOL suggestions (brainstormed 2026-12-11)

Quick wins 1–6 were **implemented on 2026-12-11** (tests in `tests/ai/`). Items 7–11 were **implemented on 2026-12-12** (tests in `tests/ai/`). Item 12 remains out of scope.

Quick wins:

1. **Header sync status when idle** — `+layout.svelte` shows only Update/Full sync buttons
   when not syncing; the `sync.lastReport` counts already exist in state. Show
   "synced 2h ago · +12 / −3" next to Update so freshness is visible everywhere.
2. **Stale-mirror chip on dashboard** — `memory.ts` already computes `staleDays`; render a
   warn chip "mirror N days stale — run Update" when > 1 day (currently only the coach
   sees the warning).
3. **Debounced live search** on `/history` and `/exercises` (today: Enter/button only) +
   quick date chips (7/30/90 days) on `/history`; URL query sync already exists there.
4. **Soft-delete + undo for draft Remove** — `DELETE /api/drafts/[id]` is permanent today.
   Keep the two-click confirm, then hide the row with an "Undo" toast (~5 s) before the
   hard delete fires.
5. **Pre-check the Hevy routine limit before Push** — free plans cap at 4 routines and
   `POST /v1/routines` then fails with 403 `routine-limit-exceeded`. Compare
   `listRoutines` count with `user/info.is_pro` and show "delete one in the Hevy app —
   the API cannot delete routines" instead of a raw error.
6. **Hide mirrored routines locally** — the "In Hevy" tab is read-only; add the same
   `hidden` flag drafts use, and prune `routines` rows missing from a full sync
   (`syncRoutines` is upsert-only), so routines deleted in the Hevy app stop showing.

Medium effort (implemented 2026-12-12):

7. **Light theme toggle** — palette is fixed dark (`@theme` tokens + `color-scheme: dark`
   in `app.css`); add a light variant via CSS vars toggled on `<html>`, persisted in `settings`.
   Implemented: `src/app.css` tokens, `src/app.html` pre-paint script, `src/lib/server/config.ts`,
   header toggle + `theme-color` meta in `+layout.svelte`, `PUT /api/settings` validates `dark|light`.
8. **Keyboard shortcuts** — `/` focuses the search box on history/exercises, `s` triggers
   incremental sync, `g`+letter jumps between nav sections. Implemented: `src/lib/shortcuts.ts`,
   wired in `+layout.svelte`, nav titles `Jump with g+x`, footer hint, `data-search-input` on search boxes.
9. **PWA install** — add a web manifest + service worker so the app installs on the phone
   (it is used at the gym). Implemented: `static/manifest.webmanifest`, icons, `src/service-worker/index.ts`
   (asset-only caching, never caches `/api/*`), `app.html` links, `hooks.server.ts` `PUBLIC_ASSETS`.
10. **Export the mirror** — a Settings button / endpoint that dumps workouts+sets,
    routines, drafts and settings as JSON (or CSV) for a local backup independent of Hevy.
    Implemented: `src/lib/server/export.ts`, `GET /api/export?format=json|csv`, Settings UI
    links, counts exported, API keys excluded.
11. **Clickable dashboard sessions** — recent-session rows on `/` should expand to the same
    set-level detail `/history` already fetches via `/api/workouts/[id]`. Implemented:
    `src/lib/components/SessionDetail.svelte` shared component, dashboard and history wired to
    `fetch('/api/workouts/[id]')`, collapsible rows.

12. **(Optional, bigger, out of scope)** edit a pushed routine via `PUT /v1/routines/{id}` — the API
    supports it and `RequestOptions.method` already allows PUT, but it changes the
    "app never edits Hevy" design rule in README, so the user decided to skip this.

## Container notes (Dockerfile + compose added 2026-12-12)

- `Dockerfile` has three stages — `build` (full `npm ci`, `vite build`), `deps`
  (`npm ci --omit=dev`) and `runtime` (`node:22-alpine`, ~190 MB total, runtime `node_modules`
  is only better-sqlite3 + node-addon-api). The runtime keeps `build/`,
  `package.json`/`package-lock.json` and that prod tree: the Kit server bundle has no `#lib/*`
  imports left (they survive only in `.map` files) and its only bare import is
  `better-sqlite3`, so `src/` is not needed at runtime, and `static/` is already copied into
  `build/client` by adapter-node.
- **`npm ci --ignore-scripts` is load-bearing.** better-sqlite3@13 ships `prebuilds/*.node`
  for linux/darwin/win32 x64+arm64 including musl, but npm still runs `node-gyp rebuild`
  because the tarball carries `binding.gyp` — which fails in a slim image with no python.
  Verified on `node:22-alpine` x64: install with `--ignore-scripts`, then `new Database()`
  works from `prebuilds/linuxmusl-x64.node` (`lib/binding.js` falls back to prebuilds when
  `build/Release` is absent). Do not add a toolchain to "fix" the install.
- Mirror path in the image is `/data/hevy.db` (`HEVY_DB_PATH` ENV + `VOLUME /data`, chowned
  to `node`, uid 1000). `dbPath()` resolves `HEVY_DB_PATH` against `process.cwd()`, so the
  absolute path is what keeps the mirror outside the container filesystem. `.dockerignore`
  excludes `data/` and `.env` — never let either become a layer.
- Healthcheck probes `/favicon.svg`: adapter-node serves assets before the auth hook runs,
  so it is 200 even with `APP_PASSWORD` set, while `/api/*` would answer 401.
- `PROTOCOL_HEADER`/`HOST_HEADER` are deliberately **not** set: `auth.ts` already decides the
  cookie's `Secure` flag from `x-forwarded-proto`, and trusting raw client headers for host
  or protocol is only safe behind a proxy that overwrites them.
- Local caveat: this host cannot create veth pairs, so `docker build`/`docker run` need
  `--network=host` here. `docker compose config -q` validates; `compose up` needs working
  bridge networking. The same restriction blocks the `docker-container` buildx driver
  (`docker buildx create --driver docker-container` fails when booting buildkit), so
  multi-platform builds cannot be exercised locally — only single-arch ones, e.g.
  `docker build --network=host --platform linux/arm64 .` after registering QEMU with
  `docker run --privileged --network=host --rm tonistiigi/binfmt --install arm64`.

## CI workflow (`.github/workflows/ci.yml`, added 2026-12-12)

Two jobs: `test` (matrix Node 22 + 24, `npm ci` → `npm run check` → `npm test`) and `image`
(`needs: test`, buildx, GHCR push).

- Action majors used: `actions/checkout@v7`, `actions/setup-node@v7`,
  `docker/setup-qemu-action@v4`, `docker/setup-buildx-action@v4`, `docker/login-action@v4`,
  `docker/metadata-action@v6`, `docker/build-push-action@v7`. All of them run on Node 24,
  which needs runner ≥ 2.327.1 — fine on GitHub-hosted runners, a problem on a pinned
  self-hosted one.
- Publishing needs no repo secret: the `image` job sets `permissions: packages: write` and logs
  in to `ghcr.io` with `GITHUB_TOKEN`. The package inherits the repo's visibility, so a private
  repo requires `read:packages` login to pull.
- Triggers: push to `main`, `v*` tags, PR into `main`, `workflow_dispatch`. Tags come from
  `docker/metadata-action`: branch name, `pr-<n>`, semver `{{version}}` + `{{major}}.{{minor}}`,
  `sha-<7>`, and `latest` only on the default branch. Image name is `ghcr.io/${{ github.repository }}`
  (GHCR requires lowercase — `github.repository` already is).
- **PRs build but never push**: `push: ${{ github.event_name != 'pull_request' }}`, the GHCR login
  step is skipped on PRs, and `cache-to` is the empty string on PRs
  (`${{ github.event_name != 'pull_request' && 'type=gha,mode=max,ignore-error=true' || '' }}`).
  Keep that pairing: a `cache-to` write or a login on a fork PR has no token rights and would
  fail the job. `cache-from: type=gha` is always set, and GitHub lets a run read the caches of
  its branch, its base branch and the default branch — so PR runs reuse `main`'s layers.
  Empty input is safe: build-push-action's `getList('')` returns `[]`, so no `--cache-to` flag
  is passed. If you ever add `pull_request_target`, `issue_comment` or `pull_request` with
  `types: [closed]`, those events get **read-only** Actions cache in the default-branch context:
  keep `cache-from`, drop `cache-to`.
- Multi-arch (`linux/amd64,linux/arm64`) works only because `setup-qemu-action` runs **before**
  `setup-buildx-action`, and because the image installs with `--ignore-scripts`: better-sqlite3
  ships `prebuilds/linuxmusl-arm64.node`, so no compiler is needed on either arch. If someone
  ever drops `--ignore-scripts` or adds `--platform linux/arm/v7`, that prebuild does not exist.
- No secret reaches the build: `.dockerignore` drops `.env`, and the app reads its keys from the
  environment at run time. Do not add `build-args` with credentials to this workflow.
- Default provenance/SBOM attestations stay on, which shows an `unknown/unknown` entry in the
  GHCR manifest list. That is expected; `provenance: false` would hide it and lose the attestation.
- **Tests must be portable.** `tests/auth.test.ts` used to `process.chdir('/tmp/opencode')` — a
  scratch directory that exists on this host only, so CI failed with
  `ENOENT: no such file or directory, chdir <repo> -> /tmp/opencode`. It now uses
  `mkdtempSync(tmpdir() + '/hevyauth-')` like the other suites and chdir's back in `finally`.
  The `test` job greps `src tests static Dockerfile docker-compose.yml` for
  `/tmp/opencode|/home/[a-z0-9_.-]+` and fails on a hit; `mkdtempSync(tmpdir() + '/prefix-')`
  is the pattern to use instead. The workflow's own comment text is deliberately outside that
  grep's file list, otherwise the guard would match itself.
- CI has **no `.env`** (git-ignored), so `readEnv()` falls back to nothing there. The suite
  passes with and without a local `.env` — keep it that way, since a test that depends on a
  value from your `.env` breaks on the runner.
