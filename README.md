# Proofline

Private, single-owner personal career operating system built with **SvelteKit 3**, **Svelte 5** (runes mode), **TypeScript strict mode**, **Drizzle ORM** + **Turso/libSQL**, and **@sveltejs/adapter-vercel**.

## Core Capabilities

- **Today (`/today`) & Preparation (`/preparation`)**: Daily focus budget (45 min shared default), compact 4-slot **Preparation** section (`HR / Behavioral`, `Technical`, `Spoken English`, `Coding`), interactive Question -> Attempt -> Reveal -> Follow-up -> Evidence -> Confidence -> Owner Completion workflow (no AI code generation or unsafe execution), spaced short-interval review queue, and archive keeping attempt history.
- **Workhorse Opportunities Pipeline (`/opportunities`)**: Stage tabs (`Ready`, `Verify first`, `Saved`, `Applied`, `Archive`, `All`), URL-persisted filters, explainable 0–100 rubric scoring + hard visa/freshness/source gates, detail drawer & standalone `/opportunities/[id]`, bulk actions, reversible archiving, and explicit human-confirmed `Mark as applied` conversion (Proofline never auto-applies).
- **Applications & Interview Lifecycle (`/applications`)**: Unified Table, Stage Board, and Calendar views backed by one relational dataset; application detail page (`/applications/[id]`) with immutable status/evidence timeline, interview scheduler (IANA timezone preservation), offer compensation breakdown, and automatic terminal follow-up cancellation.
- **Resume Builder (`/resumes`)**: Tailored resume versions per application with 18 A4 templates, dual heading/body fonts, custom sections, live preview with autosave + optimistic locking, manual version snapshots with restore, real PDF export (pdf-lib, clickable links), JSON import/backup, and optional expiring/passcode-protected share links (`/s/[token]`).
- **Contacts, Watchlists & Outreach Drafts (`/contacts`)**: Explicit `Verified` vs `No verified contact` separation, agency verification tracking, communication events, and internal manual-approval outreach drafts (never auto-sends).
- **Insights & Career Evidence (`/insights`)**: Submitted-only funnel cohorts (excluding `Saved`), true-date velocity charts, isolated 30-day preparation practice metrics, country/sponsorship breakdown, production vs personal career proof library, and integration sync audit.
- **Settings, Scoped APIs, Remote MCP & Migration (`/settings`, `/settings/import`)**:
  - Versioned REST API (`/api/v1/*`) + OpenAPI 3.1 contract (`/api/v1/openapi.json` and [docs/openapi.json](./docs/openapi.json)), including `/api/v1/preparation/*` and `prep:read` / `prep:write` scopes.
  - Remote Streamable HTTP MCP server (`/mcp`) with RFC 9728 protected-resource metadata and RS256 OAuth 2.1 JWKS verification.
  - Header-mapped `.xlsx` / `.csv` / `.json` spreadsheet dry-run preview, validated Preparation Bank JSON importer, formula/URL safety checks, pre-commit backup snapshots, idempotent import commits, and formula-escaped CSV/JSON exports.

## Documentation

- [Architecture & Domain Boundaries](./docs/architecture.md)
- [Visual & Interaction Design Spec](./docs/design.md)
- [REST API Reference](./docs/api.md) & [OpenAPI 3.1 Schema](./docs/openapi.json)
- [Remote MCP & OAuth 2.1 Integration](./docs/mcp-integration.md)
- [Spreadsheet Import & Safe Export](./docs/import.md) & [Migration Report Template](./docs/migration-report-template.md)
- [Operations, Env Vars & Deployment Runbook](./docs/operations.md)

## Quick Start (Local Development)

Requires **Node.js `^22.23.2 || ^24.0.0`** and **pnpm `^10.34.5`**.

```bash
# 1. Install dependencies
pnpm install

# 2. Configure local environment variables
cp .env.example .env

# 3. Run SQLite migrations and optionally seed strictly fictional demo data
pnpm run db:migrate
pnpm run db:seed

# 4. Start development server
pnpm run dev
```

Navigate to `http://localhost:5173/login` and enter the `OWNER_PASSCODE` from `.env` (local login only; set `ALLOW_LOCAL_LOGIN=false` with OAuth allowlist in production). A dev-only UI token & component gallery is available at `/dev/styleguide` during development (`404` in production builds).

## Scripts & Verification

```bash
pnpm run format            # Format repository with Oxfmt
pnpm run lint              # Oxfmt check + ESLint
pnpm run check             # SvelteKit sync + svelte-check TypeScript verification
pnpm run test:unit -- --run  # Vitest unit, DB transaction, import/export, API & MCP tests
pnpm run test:e2e          # Playwright end-to-end, Axe WCAG 2.2 AA & scale checks
pnpm run build             # Production build via @sveltejs/adapter-vercel
pnpm run openapi:generate  # Regenerate docs/openapi.json from Zod schemas
pnpm run import:sheet -- <file.xlsx|csv|json> [--commit]
```
