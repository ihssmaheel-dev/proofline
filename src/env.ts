import { defineEnvVars } from '@sveltejs/kit/env';

const optionalString = (value: string | undefined): string | undefined => {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
};

const booleanEnv =
	(fallback: boolean) =>
	(value: string | undefined): boolean => {
		const trimmed = value?.trim().toLowerCase();
		if (!trimmed) return fallback;
		return trimmed === 'true' || trimmed === '1' || trimmed === 'yes';
	};

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'libSQL / Turso connection URL (e.g. libsql://... or file:local.db).'
	},
	DATABASE_AUTH_TOKEN: {
		description: 'Auth token for remote Turso databases; optional for local file SQLite.',
		schema: optionalString
	},
	SESSION_SECRET: {
		description: 'HMAC signing key for CSRF/state tokens and session hardening.',
		schema: (value) => optionalString(value) ?? 'dev-only-insecure-session-secret-change-in-prod'
	},
	APP_BASE_URL: {
		description: 'Canonical base URL for OAuth callbacks and RFC 9728 metadata.',
		schema: optionalString
	},
	OWNER_NAME: {
		description: 'Owner display name (server-side only).',
		schema: (value) => optionalString(value) ?? 'Owner'
	},
	OWNER_EMAIL: {
		description: 'Owner primary email for single-owner record initialization (server-side only).',
		schema: (value) => optionalString(value) ?? 'owner@example.invalid'
	},
	ALLOW_LOCAL_LOGIN: {
		description: 'Whether local passcode login is enabled on /login.',
		schema: booleanEnv(false)
	},
	OWNER_PASSCODE: {
		description:
			'Plaintext local/test passcode when ALLOW_LOCAL_LOGIN=true (prefer OWNER_PASSCODE_HASH).',
		schema: optionalString
	},
	OWNER_PASSCODE_HASH: {
		description: 'scrypt$<saltHex>$<hashHex> passcode hash for local/staging login.',
		schema: optionalString
	},
	OAUTH_PROVIDER: {
		description: 'Owner login OAuth provider: github, google, or oidc.',
		schema: optionalString
	},
	OAUTH_CLIENT_ID: {
		description: 'OAuth client ID for owner sign-in.',
		schema: optionalString
	},
	OAUTH_CLIENT_SECRET: {
		description: 'OAuth client secret for owner sign-in.',
		schema: optionalString
	},
	OAUTH_ISSUER_URL: {
		description: 'OIDC issuer discovery URL when OAUTH_PROVIDER=oidc.',
		schema: optionalString
	},
	OAUTH_ALLOWED_EMAIL: {
		description: 'Verified email required for OAuth owner allowlist.',
		schema: optionalString
	},
	OAUTH_ALLOWED_SUBJECT: {
		description: 'Verified OAuth subject identifier required for owner allowlist.',
		schema: optionalString
	},
	MCP_OAUTH_ISSUER: {
		description: 'External OAuth 2.1 Authorization Server issuer URL for /mcp.',
		schema: optionalString
	},
	MCP_OAUTH_JWKS_URI: {
		description: 'External OAuth 2.1 JWKS endpoint URL for /mcp token verification.',
		schema: optionalString
	},
	MCP_RESOURCE_URL: {
		description: 'Canonical protected resource URL for /mcp RFC 9728 metadata and aud validation.',
		schema: optionalString
	},
	MCP_TEST_JWKS_JSON: {
		description: 'Optional inline JWKS JSON used strictly in local/staging tests.',
		schema: optionalString
	}
});
