# GrowEasy — AI-Powered CSV Importer

Upload **any** CSV of leads — Facebook Lead exports, Google Ads exports, real-estate CRM dumps, hand-made spreadsheets — and an LLM maps the arbitrary columns into the 15-field GrowEasy CRM schema. Preview first, confirm, watch batches process live, then download clean CRM-ready records.

**Stack:** Next.js 15 (App Router) · Express 5 + TypeScript · Gemini / OpenAI / Claude (pluggable, plain fetch — no SDKs) · stateless, no database.

---

## Quick start (60 seconds, no API key)

Needs Node 20+.

```bash
npm install
npm run dev        # backend on :4000 (mock AI provider) + frontend on :3000
```

Open http://localhost:3000 and drag in a file from [`samples/`](samples/). The backend defaults to `AI_PROVIDER=mock` (naive header matching) when no `.env` exists, so the **entire flow works with zero credentials** — upload → preview → confirm → live progress → results → CSV download.

### With real AI

```bash
cp backend/.env.example backend/.env
# set: AI_PROVIDER=gemini and GEMINI_API_KEY=...   (free tier: aistudio.google.com)
# or:  AI_PROVIDER=openai / anthropic with the matching key
npm run dev
```

### Docker

```bash
docker compose up --build                      # mock provider
AI_PROVIDER=gemini GEMINI_API_KEY=... docker compose up --build   # real AI
```

### Tests

```bash
npm test           # 61 vitest unit + integration tests (backend)
```

---

## How it works

```
Next.js (client)                        Express API
┌──────────────────────┐               ┌─────────────────────────────────────┐
│ 1 Upload (drag&drop) │               │ POST /api/import (multipart CSV)    │
│ 2 Preview (papaparse,│   confirm     │  ├─ parse: BOM strip, delimiter     │
│   client-side only)  │ ────────────▶ │  │  sniff, header dedupe            │
│ 3 Progress bar       │ ◀──────────── │  ├─ chunk into batches of 20        │
│   (NDJSON stream)    │  start/batch/ │  ├─ LLM calls, concurrency 2,       │
│ 4 Results + download │  done events  │  │  retry w/ corrective feedback    │
└──────────────────────┘               │  ├─ reconcile row_index, normalize  │
                                       │  └─ enforce enums/dates/skip rules  │
                                       └─────────────────────────────────────┘
```

1. **Preview is client-side, import is server-side.** papaparse renders a raw preview instantly; on *Confirm Import* the untouched `File` is uploaded and the backend re-parses it authoritatively (`csv-parse`), so the AI never sees a lossy re-serialization.
2. **Batching + streaming.** Rows are chunked (default 20/batch) and processed with bounded concurrency (default 2). The response is a **streamed NDJSON** body: a `start` event, one `batch` event per finished batch (drives the live progress bar), then a self-contained `done` event with all records — or a terminal `error` event.
3. **The LLM extracts; the server enforces.** The model maps arbitrary columns to CRM fields guided by a detailed prompt ([`backend/src/llm/prompt.ts`](backend/src/llm/prompt.ts)). Every spec rule is then **re-validated deterministically** ([`normalize.service.ts`](backend/src/services/normalize.service.ts)): status/source enums, `new Date()`-parseable dates, first-email/first-mobile with extras moved to `crm_note`, newline escaping, and the skip rule (no email **and** no mobile → skipped). A hallucinated value can never corrupt an import.
4. **Row reconciliation.** The model must echo each row's `row_index`. Dropped rows are re-requested (within the retry budget), duplicates and hallucinated indices are discarded, and the run asserts `imported + skipped === totalRows`.

### API

| Endpoint | Description |
|---|---|
| `GET /api/health` | `{status, provider, model, uptime}` |
| `POST /api/import` | multipart field `file`; streams `application/x-ndjson` events |

Pre-stream validation failures return plain JSON: `400 NO_FILE / INVALID_FILE_TYPE / INVALID_CSV / EMPTY_CSV`, `413 FILE_TOO_LARGE` (5 MB), `422 TOO_MANY_ROWS` (2000 rows). Event and record shapes are documented in [`backend/src/types/events.ts`](backend/src/types/events.ts).

### Environment variables (backend)

| Variable | Default | Notes |
|---|---|---|
| `AI_PROVIDER` | `gemini` | `gemini` \| `openai` \| `anthropic` \| `mock` |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` | — | key for the chosen provider |
| `LLM_MODEL` | per provider | defaults: `gemini-2.5-flash` / `gpt-4o-mini` / `claude-opus-4-8` |
| `BATCH_SIZE` | `20` | rows per LLM call |
| `LLM_CONCURRENCY` | `2` | parallel LLM calls (kept low for free-tier rate limits) |
| `MAX_RETRIES` | `2` | retries per batch (exp. backoff + jitter, honors `Retry-After`) |
| `LLM_TIMEOUT_MS` | `60000` | per-call timeout |
| `MAX_FILE_SIZE_MB` / `MAX_ROWS` | `5` / `2000` | upload caps (oversized input is rejected, never silently truncated) |
| `PORT` / `FRONTEND_ORIGIN` | `4000` / `http://localhost:3000` | server port / CORS origin |

Frontend: `NEXT_PUBLIC_API_URL` (default `http://localhost:4000`).

---

## Design decisions & tradeoffs

- **NDJSON over POST instead of SSE/polling** — SSE (`EventSource`) is GET-only so it can't carry the file; polling would need server-side job state, breaking statelessness. NDJSON gives real progress over the same request, and per-batch events double as proxy keepalives. The `done` event is self-contained so the UI never depends on having caught every intermediate event; headers are flushed early and compression is deliberately absent so nothing buffers the stream.
- **No heuristic fallback when AI fails** — a batch that fails all retries is reported as skipped (`AI_FAILED`) with the reason, not silently mapped by a second, worse engine. A transparently skipped lead beats a silently mis-mapped one in a CRM. (The `mock` provider is opt-in dev tooling, not a fallback.)
- **Retry with corrective feedback** — malformed JSON or missing rows trigger a retry whose prompt includes what was wrong (`"you did not return records for row_index 7..."`); most model failures self-correct in one attempt. Provider misconfiguration (bad key) aborts the run immediately instead of burning 50 doomed requests.
- **Client disconnect cancels the run** — closing the tab aborts in-flight LLM calls server-side, protecting provider quota.
- **Shared API types are duplicated, not extracted** — one small mirrored `types` file per app beats a shared workspace package that would complicate both Dockerfiles for ~100 lines.
- **Preview ≠ import counts** — the client preview is labeled a preview; the server's parse is canonical and its numbers win on pathological files.
- **Custom virtualized table (no dependency)** — fixed row height + spacer rows + sticky header in ~100 lines; smooth at the 2000-row cap in both preview and results.

### Known limits / future work

- Batch bisection (split a failing batch in half before giving up) — skipped to keep the retry state machine simple; `AI_FAILED` + downloadable skipped CSV covers the operator workflow.
- Frontend component tests — the backend pipeline (the risky part) is tested; UI testing wasn't worth the harness cost for this scope.
- Import history / auth — deliberately stateless per the assignment.

---

## Project structure

```
backend/
  src/
    config/env.ts             zod-validated env, fail-fast
    routes/ controllers/      HTTP layer (multer upload → NDJSON stream)
    services/csv.service.ts   delimiter sniffing, header dedupe, BOM handling
    services/extraction...    batching, concurrency, retry, reconciliation
    services/normalize...     deterministic enforcement of every spec rule
    llm/prompt.ts             the extraction prompt (schema, rules, few-shot)
    llm/*.provider.ts         gemini | openai | anthropic | mock (plain fetch)
    utils/                    retry, worker pool, ndjson writer, chunk, strings
  tests/                      61 vitest tests incl. supertest integration
frontend/
  src/app/page.tsx            4-step wizard (useReducer state machine)
  src/components/             Dropzone, VirtualTable, Stepper, steps, ThemeToggle
  src/lib/                    NDJSON stream reader, preview parser, CSV download
samples/                      3 messy fixtures: FB export, semicolon-delimited
                              Google Ads, real-estate CRM (dup headers, multi-
                              email cells, embedded newlines, Excel phone notation)
```

---

## Deployment

**Backend → Render** (or Railway): new Web Service from this repo, root directory `backend`, build `npm install && npm run build`, start `npm start`, health check `/api/health`. Set `AI_PROVIDER`, the API key, and `FRONTEND_ORIGIN=<your Vercel URL>`.

**Frontend → Vercel:** import the repo, root directory `frontend`, framework Next.js (defaults work). Set `NEXT_PUBLIC_API_URL=<your Render URL>`.

Order matters only for the env vars: deploy backend first, point the frontend at it, then set the backend's `FRONTEND_ORIGIN` to the final frontend URL.

---

## Manual test script

1. `npm run dev`, open http://localhost:3000.
2. Import each file in `samples/` — verify: semicolon delimiter handled, duplicate `Contact` columns both preserved, multi-email cell → first email + rest in `crm_note`, `9.19812345671E+11` expanded to a real phone, statuses mapped to the 4 enums, campaign names mapped to allowed `data_source` values only, rows without contact info in the Skipped tab with reasons.
3. Download both CSVs; confirm records stay single-line (`\n`-escaped notes).
4. Try a 6 MB file (rejected), an `.xlsx` (rejected), a header-only CSV (rejected).
5. Kill the backend mid-import → the UI reports the broken stream with partial results.
