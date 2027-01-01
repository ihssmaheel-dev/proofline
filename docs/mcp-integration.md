# Remote MCP Server & OAuth 2.1 Integration (`Tris` / ChatGPT)

Proofline exposes a remote MCP Streamable HTTP endpoint at `/mcp` plus RFC 9728 OAuth 2.1 Protected Resource Metadata so ChatGPT or external MCP clients can read workspace context and run bounded, audited research/triage actions.

## Endpoints

- **MCP endpoint**: `POST /mcp` (also supports `GET` / `DELETE` per MCP Streamable HTTP spec via `WebStandardStreamableHTTPServerTransport`, JSON response mode, stateless per request for Vercel serverless compatibility).
- **Protected Resource Metadata (RFC 9728)**:
  - `GET /.well-known/oauth-protected-resource`
  - `GET /.well-known/oauth-protected-resource/mcp`
  - Advertises `resource`, `authorization_servers`, `scopes_supported`, `bearer_methods_supported: ["header"]`, and `resource_documentation`.

## OAuth 2.1 Security Model

1. Unauthenticated `/mcp` requests and browser cookie sessions (even valid owner cookies!) return HTTP `401` with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp"`.
2. Bearer tokens are verified cryptographically via `jose` against `MCP_OAUTH_JWKS_URI` (or `MCP_TEST_JWKS_JSON` in tests) enforcing:
   - Exact issuer match (`MCP_OAUTH_ISSUER`)
   - Exact audience (`MCP_RESOURCE_URL` or `<origin>/mcp`)
   - Owner allowlist (`OAUTH_ALLOWED_SUBJECT` and/or `OAUTH_ALLOWED_EMAIL`)
   - Token expiration (`exp`)
3. Rate limiting applies per actor via DB-backed `rate_limit_buckets` (`120 requests / 60s`).

## Exposed MCP Tools & Safety Boundaries

| Tool                                     | Required Scope       | Safety Behavior                                                      |
| ---------------------------------------- | -------------------- | -------------------------------------------------------------------- |
| `get_career_overview`                    | `overview:read`      | Read-only Today snapshot                                             |
| `list_opportunities` / `get_opportunity` | `jobs:read`          | Read-only filtered jobs                                              |
| `list_applications` / `get_application`  | `applications:read`  | Read-only pipeline & timelines                                       |
| `list_contacts`                          | `contacts:read`      | Read-only contacts with verification tier                            |
| `list_tasks`                             | `tasks:read`         | Read-only tasks                                                      |
| `get_recent_audit`                       | `audit:read`         | Bounded (max 50) redacted audit entries                              |
| `preview_job_upserts`                    | `jobs:write`         | Two-phase preview returning expiring `previewId` + `checksum`        |
| `commit_job_upserts`                     | `jobs:write`         | Preserves owner `manualNotes`; queues fuzzy duplicates               |
| `archive_opportunity`                    | `jobs:write`         | Reversible archive with explicit `reason`                            |
| `mark_application_submitted`             | `applications:write` | Requires `actuallySubmitted: true`; records prior manual submit only |
| `record_application_event`               | `applications:write` | Appends immutable timeline evidence                                  |
| `upsert_email_events`                    | `email-events:write` | Deduplicates by `messageId`; ambiguous emails go to review queue     |
| `record_sync_run`                        | `sync-runs:write`    | Records assistant sync counts & cursor                               |
| `upsert_contact`                         | `contacts:write`     | Preserves owner notes & explicit verification flags                  |
| `upsert_task` / `upsert_daily_plan`      | `tasks:write`        | Can create/snooze tasks; **cannot** mark tasks `done`                |

**Explicitly excluded capabilities**: no tool exists to send emails, send LinkedIn messages, auto-apply on external job portals, erase audit logs, or mark owner tasks complete.

## Configuring Your External OAuth IdP

1. Register an OAuth 2.1 Authorization Server (e.g., Auth0, Clerk, Cognito, Cloudflare Zero Trust, or Entra ID) supporting Dynamic Client Registration / PKCE for ChatGPT and issuing RS256/ES256 JWT access tokens with `aud` set to `https://<your-domain>/mcp`.
2. Set in Vercel / environment config:
   - `MCP_OAUTH_ISSUER`
   - `MCP_OAUTH_JWKS_URI`
   - `MCP_RESOURCE_URL=https://<your-domain>/mcp`
   - `OAUTH_ALLOWED_SUBJECT` and/or `OAUTH_ALLOWED_EMAIL`
3. Connect `https://<your-domain>/mcp` in your MCP client and authenticate once via OAuth.
