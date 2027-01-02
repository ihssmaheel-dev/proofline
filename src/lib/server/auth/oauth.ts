import { and, eq, gt } from 'drizzle-orm';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { DbClient } from '../db/client';
import { oauthStates } from '../db/schema';
import { pkceChallengeS256, randomToken } from './crypto';

export const OAUTH_TX_COOKIE_NAME = 'cs_oauth_tx';
export const ALLOWED_ID_TOKEN_ALGS = [
	'RS256',
	'RS384',
	'RS512',
	'ES256',
	'ES384',
	'ES512',
	'PS256'
];

export type OAuthProviderKind = 'github' | 'google' | 'oidc';

export interface OAuthConfig {
	provider: OAuthProviderKind;
	clientId: string;
	clientSecret: string;
	issuerUrl?: string;
	allowedEmail?: string;
	allowedSubject?: string;
	baseUrl: string;
}

interface ProviderEndpoints {
	authorizationEndpoint: string;
	tokenEndpoint: string;
	userinfoEndpoint?: string;
	jwksUri?: string;
	issuer: string;
	scope: string;
}

const OAUTH_FETCH_TIMEOUT_MS = 8000;
const OIDC_DISCOVERY_CACHE_TTL_MS = 60 * 60 * 1000;
const discoveryCache = new Map<string, { expiresAt: number; endpoints: ProviderEndpoints }>();
const oauthJwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function getCachedOAuthJwks(jwksUrl: URL): ReturnType<typeof createRemoteJWKSet> {
	const key = jwksUrl.toString();
	let jwks = oauthJwksCache.get(key);
	if (!jwks) {
		if (oauthJwksCache.size >= 16) {
			const oldest = oauthJwksCache.keys().next().value;
			if (oldest) oauthJwksCache.delete(oldest);
		}
		jwks = createRemoteJWKSet(jwksUrl);
		oauthJwksCache.set(key, jwks);
	}
	return jwks;
}

async function resolveEndpoints(config: OAuthConfig): Promise<ProviderEndpoints> {
	if (config.provider === 'github') {
		return {
			authorizationEndpoint: 'https://github.com/login/oauth/authorize',
			tokenEndpoint: 'https://github.com/login/oauth/access_token',
			userinfoEndpoint: 'https://api.github.com/user',
			issuer: 'https://github.com',
			scope: 'read:user user:email'
		};
	}

	if (config.provider === 'google') {
		return {
			authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
			tokenEndpoint: 'https://oauth2.googleapis.com/token',
			userinfoEndpoint: 'https://openidconnect.googleapis.com/v1/userinfo',
			jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
			issuer: 'https://accounts.google.com',
			scope: 'openid email profile'
		};
	}

	if (!config.issuerUrl) {
		throw new Error('OAUTH_ISSUER_URL is required when OAUTH_PROVIDER=oidc');
	}
	const expectedIssuer = config.issuerUrl.replace(/\/$/, '');
	const cached = discoveryCache.get(expectedIssuer);
	if (cached && cached.expiresAt > Date.now()) {
		return cached.endpoints;
	}

	const discoveryUrl = `${expectedIssuer}/.well-known/openid-configuration`;
	const res = await fetch(discoveryUrl, { signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS) });
	if (!res.ok) {
		throw new Error(`OIDC discovery failed with status ${res.status}`);
	}
	const doc = (await res.json()) as {
		authorization_endpoint: string;
		token_endpoint: string;
		userinfo_endpoint?: string;
		jwks_uri?: string;
		issuer: string;
	};
	if (!doc.issuer || doc.issuer.replace(/\/$/, '') !== expectedIssuer) {
		throw new Error('OIDC discovery issuer mismatch.');
	}
	const resolved: ProviderEndpoints = {
		authorizationEndpoint: doc.authorization_endpoint,
		tokenEndpoint: doc.token_endpoint,
		userinfoEndpoint: doc.userinfo_endpoint,
		jwksUri: doc.jwks_uri,
		issuer: doc.issuer,
		scope: 'openid email profile'
	};
	if (discoveryCache.size >= 8) {
		const oldest = discoveryCache.keys().next().value;
		if (oldest) discoveryCache.delete(oldest);
	}
	discoveryCache.set(expectedIssuer, {
		expiresAt: Date.now() + OIDC_DISCOVERY_CACHE_TTL_MS,
		endpoints: resolved
	});
	return resolved;
}

export function sanitizeRelativeRedirect(
	raw: string | null | undefined,
	fallback = '/today'
): string {
	if (!raw) return fallback;
	const trimmed = raw.trim();
	if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
		return fallback;
	}
	try {
		const parsed = new URL(trimmed, 'https://local.invalid');
		if (parsed.origin !== 'https://local.invalid') return fallback;
		const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
		if (normalized.startsWith('/login')) return fallback;
		return normalized;
	} catch {
		return fallback;
	}
}

export async function beginOAuthAuthorization(
	db: DbClient,
	config: OAuthConfig,
	redirectTo: string
): Promise<{ authUrl: string; state: string }> {
	const endpoints = await resolveEndpoints(config);
	const state = randomToken(24);
	const codeVerifier = randomToken(32);
	const nonce = randomToken(24);
	const safeRedirect = sanitizeRelativeRedirect(redirectTo);

	await db.insert(oauthStates).values({
		state,
		codeVerifier,
		nonce,
		provider: config.provider,
		redirectTo: safeRedirect,
		expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString()
	});

	const callbackUrl = `${config.baseUrl.replace(/\/$/, '')}/login/callback`;
	const authUrl = new URL(endpoints.authorizationEndpoint);
	authUrl.searchParams.set('client_id', config.clientId);
	authUrl.searchParams.set('redirect_uri', callbackUrl);
	authUrl.searchParams.set('response_type', 'code');
	authUrl.searchParams.set('scope', endpoints.scope);
	authUrl.searchParams.set('state', state);
	authUrl.searchParams.set('code_challenge', pkceChallengeS256(codeVerifier));
	authUrl.searchParams.set('code_challenge_method', 'S256');
	if (config.provider !== 'github') {
		authUrl.searchParams.set('nonce', nonce);
	}
	return { authUrl: authUrl.toString(), state };
}

export async function completeOAuthCallback(
	db: DbClient,
	config: OAuthConfig,
	params: { code: string; state: string }
): Promise<{
	issuer: string;
	subject: string;
	email: string;
	name: string;
	redirectTo: string;
}> {
	const nowIso = new Date().toISOString();
	const stateRows = await db
		.select()
		.from(oauthStates)
		.where(
			and(
				eq(oauthStates.state, params.state),
				eq(oauthStates.provider, config.provider),
				gt(oauthStates.expiresAt, nowIso)
			)
		)
		.limit(1);

	const saved = stateRows[0];
	if (!saved) {
		throw new Error('Invalid or expired OAuth state parameter.');
	}
	await db.delete(oauthStates).where(eq(oauthStates.state, params.state));

	const endpoints = await resolveEndpoints(config);
	const callbackUrl = `${config.baseUrl.replace(/\/$/, '')}/login/callback`;

	const tokenBody = new URLSearchParams({
		grant_type: 'authorization_code',
		code: params.code,
		redirect_uri: callbackUrl,
		client_id: config.clientId,
		client_secret: config.clientSecret,
		code_verifier: saved.codeVerifier
	});

	const tokenRes = await fetch(endpoints.tokenEndpoint, {
		method: 'POST',
		headers: {
			Accept: 'application/json',
			'Content-Type': 'application/x-www-form-urlencoded'
		},
		body: tokenBody.toString(),
		signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS)
	});

	if (!tokenRes.ok) {
		throw new Error(`OAuth token exchange failed (${tokenRes.status}).`);
	}

	const tokens = (await tokenRes.json()) as {
		access_token?: string;
		id_token?: string;
	};

	let subject: string;
	let email: string;
	let emailVerified: boolean;
	let name: string;

	if (config.provider === 'github') {
		if (!tokens.access_token) throw new Error('Missing GitHub access token.');
		const headers = {
			Authorization: `Bearer ${tokens.access_token}`,
			Accept: 'application/vnd.github+json',
			'User-Agent': 'proofline'
		};
		const userRes = await fetch('https://api.github.com/user', {
			headers,
			signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS)
		});
		if (!userRes.ok) throw new Error('Failed to fetch GitHub user profile.');
		const profile = (await userRes.json()) as { id: number; login: string; name?: string | null };
		subject = `github:${profile.id}`;
		name = profile.name || profile.login;

		const emailsRes = await fetch('https://api.github.com/user/emails', {
			headers,
			signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS)
		});
		if (!emailsRes.ok) throw new Error('Failed to fetch GitHub verified emails.');
		const emails = (await emailsRes.json()) as Array<{
			email: string;
			verified: boolean;
			primary: boolean;
		}>;
		const primaryVerified =
			emails.find((e) => e.verified && e.primary) ?? emails.find((e) => e.verified);
		if (!primaryVerified) throw new Error('No verified email on GitHub account.');
		email = primaryVerified.email.toLowerCase();
		emailVerified = primaryVerified.verified;
	} else {
		if (!tokens.id_token || !endpoints.jwksUri) {
			throw new Error('OIDC id_token and JWKS are required.');
		}
		const jwksUrl = new URL(endpoints.jwksUri);
		const isLocalDev = jwksUrl.hostname === '127.0.0.1' || jwksUrl.hostname === 'localhost';
		if (jwksUrl.protocol !== 'https:' && !isLocalDev) {
			throw new Error('OIDC JWKS endpoint must use HTTPS.');
		}
		const jwks = getCachedOAuthJwks(jwksUrl);
		const verified = await jwtVerify(tokens.id_token, jwks, {
			issuer: endpoints.issuer,
			audience: config.clientId,
			algorithms: ALLOWED_ID_TOKEN_ALGS,
			requiredClaims: ['sub', 'exp', 'iss', 'aud', 'nonce']
		});
		if (verified.payload.nonce !== saved.nonce) {
			throw new Error('OIDC nonce verification failed.');
		}
		subject = typeof verified.payload.sub === 'string' ? verified.payload.sub : '';
		email = typeof verified.payload.email === 'string' ? verified.payload.email.toLowerCase() : '';
		emailVerified = verified.payload.email_verified === true;
		name = typeof verified.payload.name === 'string' ? verified.payload.name : email;
	}

	if (!emailVerified || !subject) {
		throw new Error('Account identity could not be verified.');
	}

	// Strict owner allowlist enforcement
	if (config.allowedEmail && email !== config.allowedEmail.trim().toLowerCase()) {
		throw new Error('Account is not on the owner allowlist.');
	}
	if (config.allowedSubject && subject !== config.allowedSubject.trim()) {
		throw new Error('Account subject does not match the owner allowlist.');
	}
	if (!config.allowedEmail && !config.allowedSubject) {
		throw new Error('Owner allowlist is not configured on the server.');
	}

	return {
		issuer: endpoints.issuer,
		subject,
		email,
		name,
		redirectTo: saved.redirectTo
	};
}
