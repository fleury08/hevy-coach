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

- `syncRoutines()` in `src/lib/server/sync.ts` is **upsert-only**
  (`INSERT ... ON CONFLICT(id) DO UPDATE`); it never deletes rows absent upstream.
- Workout deletions DO propagate via `/v1/workouts/events` (`deleted` events), but there
  is no routine-events endpoint — so a routine deleted in the Hevy app **stays in the local
  mirror** (and keeps showing on the "In Hevy" tab) until `data/hevy.db` is reset.
- If implementing "hide/remove a mirrored routine" locally, mirror the drafts pattern
  (a `hidden` flag) and/or prune rows whose `synced_at` predates the current full sync —
  do NOT try to delete upstream, the API won't allow it.

## QOL suggestions (brainstormed 2026-12-11)

Quick wins 1–6 below were **implemented on 2026-12-11** (tests in `tests/ai/`). Items 7–12 are
still open.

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

Medium effort:

7. **Light theme toggle** — palette is fixed dark (`@theme` tokens + `color-scheme: dark`
   in `app.css`); add a light variant via CSS vars toggled on `<html>`, persisted in `settings`.
8. **Keyboard shortcuts** — `/` focuses the search box on history/exercises, `s` triggers
   incremental sync, `g`+letter jumps between nav sections.
9. **PWA install** — add a web manifest + service worker so the app installs on the phone
   (it is used at the gym).
10. **Export the mirror** — a Settings button / endpoint that dumps workouts+sets,
    routines, drafts and settings as JSON (or CSV) for a local backup independent of Hevy.
11. **Clickable dashboard sessions** — recent-session rows on `/` should expand to the same
    set-level detail `/history` already fetches via `/api/workouts/[id]`.
12. **(Optional, bigger)** edit a pushed routine via `PUT /v1/routines/{id}` — the API
    supports it and `RequestOptions.method` already allows PUT, but it changes the
    "app never edits Hevy" design rule in README, so decide explicitly.
