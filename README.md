# Hevy Coach

<!-- [AI ASSISTED CODE] -->

A local mirror of your Hevy training history plus an LLM coach that reads that mirror and
writes programs back into Hevy — after you approve them.

Hevy stays the source of truth. This app never edits your history: the only write path is
creating a **routine**, and only when you press *Push to Hevy* on a draft.

## What it does

| Piece | Behaviour |
| --- | --- |
| **Mirror** | Pages through the Hevy Public API into SQLite (`data/hevy.db`). Full sync pulls workouts, exercise templates, routines, folders and body measurements. Incremental sync uses `/v1/workouts/events`, so edits and deletions upstream are reflected locally. |
| **Memory** | Builds a ~1–2k token markdown brief from the mirror: weekly volume, sets per muscle group, top sets, estimated 1RM (Epley), RPE, rest gaps, bodyweight. This is what the coach actually reads. |
| **Coach** | An agent loop over any OpenAI-compatible endpoint with 12 read-only tools (history, per-exercise progression, muscle balance, PRs, routine search…) and one write tool, `propose_routine`, which creates a local draft. Tools travel in the OpenAI `{type:'function',function:{…}}` envelope, and repeated lookups are answered from the earlier result instead of burning a round. |
| **Chat editing** | Every message can be rewritten, re-run or deleted from the chat: editing the first prompt renames the thread, resending drops that answer and everything after it, deleting removes the message and everything after it. Re-running uses no tools and no tool-call history as a last resort, so endpoints whose chat template chokes on tool turns still answer. |
| **Drafts** | Every proposal is validated (exercise ids must exist, every set needs reps/range/duration/distance) and shown for review. Pushing is a human action. |
| **Dashboard** | Weekly working sets, muscle-group load, personal records, session list. Pure CSS/SVG charts — no chart library. |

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

## Routes

Pages: `/` dashboard · `/history` sessions with set-level drill-down · `/exercises` library and
progression · `/exercises/[id]` curve + session log · `/routines` drafts and mirrored routines ·
`/coach` chat + memory pack viewer · `/settings` keys, model, locale, mirror status.

API: `/api/settings` (GET/PUT/POST-verify) · `/api/sync` (GET status, POST start) ·
`/api/workouts[/id]` · `/api/exercises[/id]` · `/api/analytics` · `/api/memory` · `/api/routines` ·
`/api/drafts/[id]` (GET/DELETE) · `/api/drafts/[id]/push` · `/api/coach[/threadId]` (GET thread, DELETE thread) ·
`/api/coach/[threadId]/[messageId]` (GET, PATCH to rewrite a message, DELETE to drop it and everything after it) ·
`POST /api/coach` also accepts `regenerateFrom` to re-run a stored prompt · `/api/llm/models`.

## Layout

```
src/lib/server/
  hevy.ts        typed API client, throttle + 429 backoff
  sync.ts        full/incremental mirror, progress reporting
  db.ts          schema (settings, templates, workouts, sets, routines, drafts, threads)
  analytics.ts   volume, muscle balance, progression, PRs, session paging
  memory.ts      the training-memory pack handed to the model
  llm.ts         OpenAI-compatible streaming + tool calls
  coach.ts       agent loop, tool definitions, thread persistence
  drafts.ts      validation + the single Hevy write path
tests/           vitest: dates, analytics/mirror, drafts/push, llm stream, markdown
```

## Tests

```bash
npm test      # 51 tests: date maths, mirror upserts/cascades, analytics maths,
              # draft validation, the exact Hevy POST body, SSE/tool-call reassembly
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
