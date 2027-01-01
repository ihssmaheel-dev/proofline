# Proofline — Architecture

Proofline is a private, single-owner career operating system built with **SvelteKit 3**, **Svelte 5** (runes mode), **TypeScript strict mode**, **Drizzle ORM**, and **Turso/libSQL**.

## Core Architectural Principles

1. **One Relational Source of Truth**: Roles (`jobs`), `applications`, `interviews`, `offers`, `tasks`, `daily_plans`, preparation banks (`prep_items`, `prep_item_versions`, `prep_assignments`, `prep_attempts`), `contacts`, and `companies` live in one normalized relational schema. Every UI route, REST endpoint (`/api/v1/*`), MCP tool (`/mcp`), and import/export CLI invokes the exact same transactional domain services under `src/lib/server/domain/`.
2. **Serverless-Ready & Portable**: Configured for SvelteKit SSR on Vercel (`@sveltejs/adapter-vercel`) with zero reliance on in-memory locks or persistent local disk in production. Sessions, OAuth state/PKCE verifiers, idempotency keys, preview batches, and rate-limit buckets are stored in Turso/libSQL. Read-only endpoints (`GET /api/v1/overview`, `GET /api/v1/daily-plans`, `GET /api/v1/preparation/*`, and read MCP tools) perform zero mutations; daily plans and tasks use atomic conditional updates and unique constraints instead of process-local locks.
3. **Owner-Scoped Isolation & Least Privilege**: Every query and mutation enforces `userId` ownership predicates and validates linked entities (`taskCreateSchema`, `upsertDailyPlan`). Browser authentication uses `httpOnly`, `SameSite=Lax`, `Secure` (in production) session cookies backed by hashed session tokens in SQLite/libSQL plus origin/CSRF validation. Practice attempt recording/completion and task completion stay owner-only.
4. **Assistant Integration (Tris)**:
   - REST API under `/api/v1` authenticated with scoped, SHA-256 hashed integration tokens (`api_credentials`) or owner sessions, documented with generated OpenAPI 3.1 from Zod v4 schemas.
   - Remote Streamable HTTP MCP server at `/mcp` acting as an OAuth 2.1 Resource Server (`RFC 9728` protected resource metadata, `WWW-Authenticate` challenges, JWKS JWT verification via `jose`, explicit `iss`/`aud`/`exp`/`sub`/scope checks).
   - Never exposes raw SQL, arbitrary URL fetching, unredacted credentials, automatic external application submission, or outbound email/LinkedIn messaging.
5. **Immutable Audit & Safe Provenance**: All significant mutations write redacted entries to `audit_log` with correlation `requestId`, actor attribution (`owner`, `tris`, `cli`, `system`), and changed fields. Automated enrichment never overwrites `manualNotes`.

## Directory Layout

- `src/env.ts` — Typed private/public environment schema using SvelteKit `@sveltejs/kit/env`.
- `src/lib/server/db/` — Drizzle client (`client.ts`), normalized schema (`schema.ts`), and Drizzle Kit SQL migrations (`migrations/`).
- `src/lib/server/domain/` — Shared business logic and transactions (`jobs.ts`, `applications.ts`, `interviews.ts`, `offers.ts`, `contacts.ts`, `tasks.ts`, `preparation.ts`, `insights.ts`, `overview.ts`, `scoring.ts`).
- `src/lib/server/auth/` — Session management, OAuth/OIDC allowlist login (`oauth.ts`), scoped integration tokens (`credentials.ts`), and MCP OAuth 2.1 JWT verifier.
- `src/lib/server/imports/` — Header-mapped CSV/XLSX/Sheets-JSON validator, staging dry-run diff engine, transactional batch committer, and formula-escaped CSV/JSON exporter (backup schema `1.1` including preparation entities).
- `src/lib/server/integrations/` — OpenAPI 3.1 generator and Streamable HTTP MCP tool bindings.
- `src/lib/server/audit/` — Structured redacted logger, DB-backed rate limiter, idempotency helpers, and audit writer.
- `src/lib/validation/` — Zod v4 schemas shared by UI forms, REST API, OpenAPI, and MCP.
- `src/routes/(auth)/login/` — Owner login (OAuth allowlist + optional dev/staging passphrase gate).
- `src/routes/(app)/` — Authenticated workspace (`today`, `preparation`, `opportunities`, `applications`, `contacts`, `insights`, `settings`).
- `src/routes/dev/styleguide/` — Development-only component gallery (returns 404 in production).
- `src/routes/api/v1/` — Versioned REST API + `openapi.json`.
- `src/routes/mcp/` — Remote Streamable HTTP MCP endpoint + `.well-known/oauth-protected-resource`.
- `scripts/import-workbook.ts` & `scripts/import-prep-bank.ts` — Owner-run CLIs for dry-run and transactional migration from private spreadsheets and JSON interview banks (`private-data/` stays gitignored).
