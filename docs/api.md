# Proofline REST API (`/api/v1`)

All REST handlers share transactional domain services and Zod validation contracts with the web UI and remote MCP server. The machine-readable OpenAPI 3.1 contract lives at `GET /api/v1/openapi.json` and is generated into [docs/openapi.json](./openapi.json) via `pnpm run openapi:generate`.

## Authentication & Authorization

- **Human UI / browser API calls**: Signed, HTTP-only session cookie (`cs_session`, SHA-256 hashed at rest in `sessions`). State-changing cookie requests also enforce same-origin checks in `src/hooks.server.ts`.
- **Assistants & CLI (`Tris`, scripts)**: Scoped bearer token (`Authorization: Bearer cs_live_...`), issued once in **Settings** (`api_credentials`), stored as SHA-256 hash with explicit least-privilege scopes (`overview:read`, `jobs:read`, `jobs:write`, `applications:read`, `applications:write`, `contacts:read`, `contacts:write`, `tasks:read`, `tasks:write`, `email-events:write`, `sync-runs:write`, `audit:read`).
- Revoked or expired credentials immediately fail closed with HTTP `401`.
- Missing required scope fails with HTTP `403`.

## Concurrency, Idempotency & Rate Limiting

- **Optimistic concurrency**: Mutable `PATCH` endpoints check `expectedVersion` and return HTTP `409 Conflict` when stale.
- **Idempotency keys**: Write endpoints (`POST /jobs`, `POST /jobs/upsert-batch/*`, `POST /jobs/[id]/mark-applied`, `POST /applications`, `POST /contacts/upsert`, `POST /companies/upsert`, `POST /email-events/upsert-batch`, etc.) store SHA-256 request hashes per `(userId, routeKey, Idempotency-Key)` for 24 hours. Replays return the exact recorded response; key reuse with a different payload returns `409 Conflict`.
- **DB-backed rate limits**: `rate_limit_buckets` enforces sliding/fixed windows per actor (`240 reads/min`, `90 writes/min`) across serverless instances.

## Core Endpoints

| Endpoint                                     | Methods                | Purpose & Notes                                                                                                                                          |
| -------------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/health`                             | `GET`                  | Minimal unauthenticated database connectivity check (`200 ok` / `503 degraded`)                                                                          |
| `/api/v1/me`                                 | `GET`                  | Authenticated actor identity and granted scopes                                                                                                          |
| `/api/v1/overview`                           | `GET`                  | Computed Today overview metrics, daily plan, follow-ups due, next interview, top shortlist                                                               |
| `/api/v1/search`                             | `GET`                  | Unified workspace search across jobs, applications, contacts, and companies (`?q=`)                                                                      |
| `/api/v1/openapi.json`                       | `GET`                  | Live OpenAPI 3.1.0 specification generated from Zod schemas                                                                                              |
| `/api/v1/jobs`                               | `GET`, `POST`          | Filterable paginated opportunities list (`stage`, `q`, `country`, `visa`, `freshness`, `sort`, `page`, `limit`) and create                               |
| `/api/v1/jobs/{id}`                          | `GET`, `PATCH`         | Full job detail with ETag / versioned update                                                                                                             |
| `/api/v1/jobs/upsert-batch/preview`          | `POST`                 | Two-phase write preview with canonical URL + fuzzy duplicate conflict check                                                                              |
| `/api/v1/jobs/upsert-batch/commit`           | `POST`                 | Commit previewed batch by `previewId` + `checksum`                                                                                                       |
| `/api/v1/jobs/{id}/mark-applied`             | `POST`                 | Requires `actuallySubmitted: true`; atomically creates/links application and follow-up task                                                              |
| `/api/v1/jobs/{id}/archive` & `/restore`     | `POST`                 | Reversible archive with reason and restore                                                                                                               |
| `/api/v1/applications`                       | `GET`, `POST`          | Filtered pipeline listing (`status`, `view=calendar`, `q`, `page`, `limit`) and standalone creation (`actuallySubmitted: true` unless `status: "saved"`) |
| `/api/v1/applications/{id}`                  | `GET`                  | Full application detail, immutable event timeline, interviews, offers, tasks                                                                             |
| `/api/v1/applications/{id}/status`           | `PATCH`                | State-transition checked status change with required `evidence` string                                                                                   |
| `/api/v1/applications/{id}/events`           | `POST`                 | Append immutable timeline event                                                                                                                          |
| `/api/v1/applications/{id}/interviews`       | `POST`                 | Schedule interview preserving UTC + original IANA timezone                                                                                               |
| `/api/v1/interviews/{id}`                    | `PATCH`                | Update interview status / prep / debrief                                                                                                                 |
| `/api/v1/applications/{id}/offers`           | `POST`                 | Record written offer terms                                                                                                                               |
| `/api/v1/offers/{id}`                        | `PATCH`                | Update offer terms or decision status                                                                                                                    |
| `/api/v1/applications/{id}/follow-up`        | `POST`                 | Record or clear follow-up schedule on active application                                                                                                 |
| `/api/v1/contacts`, `/contacts/upsert`       | `GET`, `POST`          | Manage verified recruiter/hiring contacts and outreach follow-up states                                                                                  |
| `/api/v1/companies`, `/companies/upsert`     | `GET`, `POST`          | Manage target company watchlist and sponsor confidence                                                                                                   |
| `/api/v1/tasks`, `/tasks/{id}`               | `GET`, `POST`, `PATCH` | Create, snooze, reschedule, and track action items                                                                                                       |
| `/api/v1/daily-plans`, `/daily-plans/upsert` | `GET`, `POST`          | Daily briefing plans (`daily_plans`)                                                                                                                     |
| `/api/v1/email-events/upsert-batch`          | `POST`                 | Idempotent `messageId` email metadata ingest with review-queue fallback for ambiguity                                                                    |
| `/api/v1/sync-runs/start`, `/{id}/finish`    | `POST`                 | Record external assistant sync runs and checkpoints                                                                                                      |
| `/api/v1/audit`                              | `GET`                  | Read redacted immutable `audit_log` entries                                                                                                              |
| `/api/v1/export`                             | `GET`                  | Full JSON backup snapshot (`?format=json`) or formula-safe CSV (`?format=csv&entity=...`)                                                                |

## Owner CLI Fallback

See [scripts/proofline-cli.ts](../scripts/proofline-cli.ts) for a lightweight REST wrapper when using a terminal:

```bash
PROOFLINE_URL=http://127.0.0.1:5173 PROOFLINE_TOKEN=cs_live_... pnpm exec tsx scripts/proofline-cli.ts overview
```
