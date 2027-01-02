import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { dev } from '$app/env';
import {
	ALLOW_LOCAL_LOGIN,
	APP_BASE_URL,
	DATABASE_URL,
	MCP_OAUTH_ISSUER,
	MCP_OAUTH_JWKS_URI,
	MCP_RESOURCE_URL,
	MCP_TEST_JWKS_JSON,
	OAUTH_ALLOWED_EMAIL,
	OAUTH_ALLOWED_SUBJECT,
	OAUTH_CLIENT_ID,
	OAUTH_CLIENT_SECRET,
	OAUTH_PROVIDER,
	OWNER_EMAIL,
	OWNER_NAME,
	OWNER_PASSCODE,
	OWNER_PASSCODE_HASH
} from '$app/env/private';
import { logStructured } from '#lib/server/audit/logger';
import { checkMemoryRateLimit, pruneExpiredEphemeralData } from '#lib/server/audit/rate-limit';
import { resolveBearerCredentialActor, verifyMcpOAuthToken } from '#lib/server/auth/credentials';
import { isSecureRequest } from '#lib/server/auth/crypto';
import { ensureOwnerUser } from '#lib/server/auth/owner';
import { resolveSessionActor, SESSION_COOKIE_NAME } from '#lib/server/auth/session';
import { assertProductionRuntimeEnv } from '#lib/server/config/runtime';
import { db } from '#lib/server/db';

const FALLBACK_CSP_DIRECTIVES = [
	"default-src 'self'",
	"script-src 'self'",
	"style-src 'self' 'unsafe-inline'",
	"font-src 'self' data:",
	"img-src 'self' data: https:",
	"connect-src 'self'",
	"manifest-src 'self'",
	"worker-src 'self'",
	"object-src 'none'",
	"frame-ancestors 'none'",
	"base-uri 'self'",
	"form-action 'self'"
].join('; ');

function applySecurityHeaders(
	response: Response,
	requestId: string,
	event: { url: URL; request: Request }
): Response {
	const headers = new Headers(response.headers);
	const pathname = event.url.pathname;
	headers.set('x-request-id', requestId);
	headers.set('x-content-type-options', 'nosniff');
	headers.set('x-frame-options', 'DENY');
	headers.set('referrer-policy', 'strict-origin-when-cross-origin');
	headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
	if (!headers.has('content-security-policy')) {
		headers.set('content-security-policy', FALLBACK_CSP_DIRECTIVES);
	}
	if (isSecureRequest(event.url, event.request)) {
		headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
	}
	const isPublicCacheable =
		pathname === '/api/v1/openapi.json' || pathname.startsWith('/.well-known/');
	if (!isPublicCacheable && !headers.has('cache-control')) {
		headers.set('cache-control', 'private, no-store');
	}
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}

export const handle: Handle = async ({ event, resolve }) => {
	assertProductionRuntimeEnv({
		isDev: dev,
		isVitest: process.env.VITEST === 'true',
		nodeEnv: process.env.NODE_ENV,
		vercel: process.env.VERCEL,
		vercelEnv: process.env.VERCEL_ENV,
		databaseUrl: DATABASE_URL,
		appBaseUrl: APP_BASE_URL,
		ownerEmail: OWNER_EMAIL,
		allowLocalLogin: ALLOW_LOCAL_LOGIN,
		ownerPasscode: OWNER_PASSCODE,
		ownerPasscodeHash: OWNER_PASSCODE_HASH,
		oauthProvider: OAUTH_PROVIDER,
		oauthClientId: OAUTH_CLIENT_ID,
		oauthClientSecret: OAUTH_CLIENT_SECRET
	});

	const requestId = event.request.headers.get('x-request-id')?.slice(0, 64) || crypto.randomUUID();
	event.locals.requestId = requestId;
	event.locals.actor = null;

	const startMs = Date.now();
	const pathname = event.url.pathname;

	// Restrict dev styleguide route strictly to development mode before auth/DB work
	if (pathname.startsWith('/dev/styleguide') && !dev) {
		return applySecurityHeaders(new Response('Not Found', { status: 404 }), requestId, event);
	}

	const authHeader = event.request.headers.get('authorization');
	const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
	const sessionToken = event.cookies.get(SESSION_COOKIE_NAME);

	// Rate-limit anonymous traffic in-memory before hitting Turso on bot probes
	if (
		!bearerToken &&
		!sessionToken &&
		pathname !== '/api/v1/health' &&
		!pathname.startsWith('/.well-known/') &&
		!pathname.startsWith('/_app/')
	) {
		let clientIp: string;
		try {
			clientIp = event.getClientAddress() || 'unknown';
		} catch {
			clientIp = 'unknown';
		}
		const anonLimit = checkMemoryRateLimit(`anon:ip:${clientIp}`, 120, 60);
		if (!anonLimit.allowed) {
			return applySecurityHeaders(
				new Response(JSON.stringify({ error: 'Rate limit exceeded', requestId }), {
					status: 429,
					headers: { 'content-type': 'application/json' }
				}),
				requestId,
				event
			);
		}
	}

	if (pathname === '/mcp') {
		if (bearerToken) {
			await ensureOwnerUser(db, { email: OWNER_EMAIL, name: OWNER_NAME });
			try {
				const resourceUrl = MCP_RESOURCE_URL ?? `${event.url.origin}/mcp`;
				event.locals.actor = await verifyMcpOAuthToken(db, bearerToken, {
					issuer: MCP_OAUTH_ISSUER,
					jwksUri: MCP_OAUTH_JWKS_URI,
					resourceUrl,
					allowedSubject: OAUTH_ALLOWED_SUBJECT,
					allowedEmail: OAUTH_ALLOWED_EMAIL ?? (OAUTH_ALLOWED_SUBJECT ? undefined : OWNER_EMAIL),
					testJwksJson: MCP_TEST_JWKS_JSON
				});
			} catch (err) {
				logStructured('warn', 'mcp_oauth_verify_failed', {
					requestId,
					reason: err instanceof Error ? err.message : 'invalid_token'
				});
			}
		}
	} else if (pathname.startsWith('/api/v1/')) {
		if (bearerToken) {
			event.locals.actor = await resolveBearerCredentialActor(db, bearerToken);
		}
		if (!event.locals.actor && sessionToken) {
			event.locals.actor = await resolveSessionActor(db, sessionToken);
		}
	} else if (sessionToken) {
		event.locals.actor = await resolveSessionActor(db, sessionToken);
	}

	if (event.locals.actor) {
		await ensureOwnerUser(db, { email: OWNER_EMAIL, name: OWNER_NAME });
		void pruneExpiredEphemeralData(db);
	}

	// CSRF Origin & Fetch-Metadata protection for non-bearer state-changing browser requests
	const method = event.request.method.toUpperCase();
	const isUnsafeMethod = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
	if (isUnsafeMethod && !bearerToken && pathname !== '/mcp') {
		const origin = event.request.headers.get('origin');
		const secFetchSite = event.request.headers.get('sec-fetch-site');
		const crossOrigin = Boolean(origin && origin !== event.url.origin);
		const nonSameOriginFetch = Boolean(
			!origin && secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none'
		);
		if (crossOrigin || nonSameOriginFetch) {
			logStructured('warn', 'csrf_origin_mismatch', {
				requestId,
				pathname,
				origin,
				secFetchSite
			});
			return applySecurityHeaders(
				new Response(JSON.stringify({ error: 'Cross-origin mutation rejected', requestId }), {
					status: 403,
					headers: { 'content-type': 'application/json' }
				}),
				requestId,
				event
			);
		}
	}

	const response = await resolve(event);
	const durationMs = Date.now() - startMs;

	logStructured('info', 'http_request', {
		requestId,
		method,
		pathname,
		status: response.status,
		durationMs,
		actorType: event.locals.actor?.actorType ?? 'anonymous'
	});

	return applySecurityHeaders(response, requestId, event);
};

export const handleError: HandleServerError = ({ error, event }) => {
	const requestId = event.locals?.requestId ?? crypto.randomUUID();
	logStructured('error', 'unhandled_server_error', {
		requestId,
		pathname: event.url.pathname,
		message: error instanceof Error ? error.message : 'Unknown error'
	});

	return {
		message: 'An unexpected server error occurred.',
		requestId
	};
};
