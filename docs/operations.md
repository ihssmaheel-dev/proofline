# Operations, Security & Deployment Runbook

## Environment Configuration

Copy `.env.example` to `.env` for local development. **Never commit `.env` or `.db` files.**

| Variable                                                                                                                       | Local Default / Purpose                              | Vercel Production Requirement                      |
| ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- | -------------------------------------------------- |
| `DATABASE_URL`                                                                                                                 | `file:local.db` (libSQL file or `libsql://...`)      | Required: Turso/libSQL HTTPS or `libsql://` URL    |
| `DATABASE_AUTH_TOKEN`                                                                                                          | Empty for local file                                 | Required for hosted libSQL/Turso                   |
| `SESSION_SECRET`                                                                                                               | `>= 32` random bytes                                 | Required Secret (`SESSION_SECRET`)                 |
| `APP_BASE_URL`                                                                                                                 | `http://localhost:5173`                              | Required (`https://...`)                           |
| `OWNER_NAME`                                                                                                                   | Single-owner display name                            | Required                                           |
| `OWNER_EMAIL`                                                                                                                  | Single-owner email allowlist                         | Required                                           |
| `ALLOW_LOCAL_LOGIN`                                                                                                            | `true` locally with passcode                         | Set `false` in production (use OIDC OAuth)         |
| `OWNER_PASSCODE`, `OWNER_PASSCODE_HASH`                                                                                        | Local/staging passcode (`scrypt$...` hash preferred) | Omit / empty when OAuth allowlist is enabled       |
| `OAUTH_PROVIDER`, `OAUTH_CLIENT_ID`, `OAUTH_CLIENT_SECRET`, `OAUTH_ISSUER_URL`, `OAUTH_ALLOWED_EMAIL`, `OAUTH_ALLOWED_SUBJECT` | Optional locally (`github` \| `google` \| `oidc`)    | Required for production single-owner OAuth sign-in |
| `MCP_OAUTH_ISSUER`, `MCP_OAUTH_JWKS_URI`, `MCP_RESOURCE_URL`                                                                   | Optional locally                                     | Required for `/mcp` remote OAuth 2.1 verification  |

## Database Operations

- **Generate migration after schema change**: `pnpm run db:generate` (includes `0000_*` baseline and `0001_minor_winter_soldier.sql` for `prep_items`, `prep_item_versions`, `prep_assignments`, and `prep_attempts`)
- **Apply pending migrations**: `pnpm run db:migrate` (run against `DATABASE_URL` before deploying app code)
- **Import private JSON interview bank locally**: `pnpm run import:prep -- private-data/Career_Studio_Interview_Bank.json` (dry-run preview; pass `--commit` after reviewing diffs; keep `private-data/` untracked)
- **Seed fictional demo workspace (local/staging only)**: `pnpm run db:seed`

## ChatGPT Dot / Scheduled MCP Runtime Verification Checklist

Before granting MCP/OAuth connector access (`Tris` or ChatGPT Dot / scheduled tasks):

1. Verify `MCP_OAUTH_ISSUER` uses HTTPS and matches OIDC discovery metadata `issuer` exactly.
2. Confirm `/.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/mcp` advertise `prep:read`, `prep:write`, `tasks:read`, `tasks:write`, etc.
3. Confirm access tokens carry `sub`, numeric `exp`, `iss`, `aud` matching `MCP_RESOURCE_URL`, an asymmetric signature (`RS256`/`ES256`/`PS256`/`EdDSA`), and explicit `email_verified: true`.
4. Smoke-test read-only `get_career_overview`, `get_preparation_today`, and `list_preparation_items` first, verifying zero unintended rows created in `daily_plans` or `tasks`.
5. Wait for explicit owner authorization before running production migrations or `vercel deploy`.

## Security Checklist

- `ALLOW_LOCAL_LOGIN=false` in production.
- `/dev/styleguide` returns HTTP `404` automatically whenever `dev === false` (production build).
- CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Strict-Transport-Security` (HTTPS) are applied centrally in `src/hooks.server.ts`.
- All integration credentials (`cs_live_...`) are hashed via SHA-256 and never displayed after creation. Rotate or revoke compromised keys immediately in `/settings`.
- All owner sessions can be invalidated simultaneously via **Settings -> Revoke all sessions** (`POST /settings?/revokeAllSessions`).
- Structured logs redact sensitive keys (`token`, `passcode`, `secret`, `authorization`, `cookie`, `emailBody`, etc.).

## Backup & Recovery

1. Export full workspace JSON regularly via `/settings` or `GET /api/v1/export?format=json`.
2. Re-running spreadsheet import on an existing workspace compares checksums cleanly via `source_record_mappings` without duplicating records.
3. For hosted Turso/libSQL, enable point-in-time recovery (PITR) snapshots in Turso alongside exported JSON snapshots.

## Vercel Deployment (Manual Owner Step)

This project uses `@sveltejs/adapter-vercel` targeting `nodejs22.x`:

1. Ensure external Turso/libSQL database is created and `DATABASE_URL` + `DATABASE_AUTH_TOKEN` are set.
2. Run `pnpm run db:migrate` pointing to production `DATABASE_URL`.
3. Configure Vercel project environment variables cleanly as Secret / Sensitive values.
4. Build and deploy via Git integration or `vercel build && vercel deploy --prebuilt`.
