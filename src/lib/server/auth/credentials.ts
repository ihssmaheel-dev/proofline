import { and, desc, eq, isNull } from 'drizzle-orm';
import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { isTestJwksAllowed } from '../config/runtime';
import type { DbClient } from '../db/client';
import { API_SCOPES, apiCredentials, users, type ApiScope } from '../db/schema';
import { randomToken, sha256Hex } from './crypto';

const LAST_USED_THROTTLE_MS = 5 * 60 * 1000;
const remoteJwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function getCachedRemoteJwks(jwksUrl: URL): ReturnType<typeof createRemoteJWKSet> {
	const key = jwksUrl.toString();
	let jwks = remoteJwksCache.get(key);
	if (!jwks) {
		if (remoteJwksCache.size >= 16) {
			const oldest = remoteJwksCache.keys().next().value;
			if (oldest) remoteJwksCache.delete(oldest);
		}
		jwks = createRemoteJWKSet(jwksUrl);
		remoteJwksCache.set(key, jwks);
	}
	return jwks;
}

function parseScopesJson(raw: string): ApiScope[] {
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(
			(s): s is ApiScope => typeof s === 'string' && (API_SCOPES as readonly string[]).includes(s)
		);
	} catch {
		return [];
	}
}

export interface CreatedApiCredential {
	id: string;
	name: string;
	tokenPrefix: string;
	rawToken: string;
	scopes: ApiScope[];
	expiresAt: string | null;
	createdAt: string;
}

export async function createApiCredential(
	db: DbClient,
	params: {
		userId: string;
		name: string;
		scopes: ApiScope[];
		expiresInDays?: number | null;
	}
): Promise<CreatedApiCredential> {
	const rawToken = `cs_live_${randomToken(32)}`;
	const tokenPrefix = rawToken.slice(0, 14);
	const tokenHash = sha256Hex(rawToken);
	const id = crypto.randomUUID();
	const now = new Date().toISOString();
	const expiresAt = params.expiresInDays
		? new Date(Date.now() + params.expiresInDays * 86_400_000).toISOString()
		: null;

	await db.insert(apiCredentials).values({
		id,
		userId: params.userId,
		name: params.name,
		tokenPrefix,
		tokenHash,
		scopesJson: JSON.stringify(params.scopes),
		expiresAt,
		createdAt: now
	});

	return {
		id,
		name: params.name,
		tokenPrefix,
		rawToken,
		scopes: params.scopes,
		expiresAt,
		createdAt: now
	};
}

export async function listApiCredentials(db: DbClient, userId: string) {
	const rows = await db
		.select({
			id: apiCredentials.id,
			name: apiCredentials.name,
			tokenPrefix: apiCredentials.tokenPrefix,
			scopesJson: apiCredentials.scopesJson,
			expiresAt: apiCredentials.expiresAt,
			lastUsedAt: apiCredentials.lastUsedAt,
			revokedAt: apiCredentials.revokedAt,
			createdAt: apiCredentials.createdAt
		})
		.from(apiCredentials)
		.where(eq(apiCredentials.userId, userId))
		.orderBy(desc(apiCredentials.createdAt));

	return rows.map((row) => ({
		...row,
		scopes: parseScopesJson(row.scopesJson)
	}));
}

export async function revokeApiCredential(
	db: DbClient,
	userId: string,
	credentialId: string
): Promise<boolean> {
	const result = await db
		.update(apiCredentials)
		.set({ revokedAt: new Date().toISOString() })
		.where(
			and(
				eq(apiCredentials.id, credentialId),
				eq(apiCredentials.userId, userId),
				isNull(apiCredentials.revokedAt)
			)
		)
		.returning({ id: apiCredentials.id });

	return result.length > 0;
}

export async function resolveBearerCredentialActor(
	db: DbClient,
	rawToken: string
): Promise<App.Locals['actor']> {
	if (!rawToken.startsWith('cs_live_')) return null;
	const tokenHash = sha256Hex(rawToken);
	const nowIso = new Date().toISOString();

	const rows = await db
		.select({
			credId: apiCredentials.id,
			userId: users.id,
			email: users.email,
			name: users.name,
			scopesJson: apiCredentials.scopesJson,
			expiresAt: apiCredentials.expiresAt,
			lastUsedAt: apiCredentials.lastUsedAt
		})
		.from(apiCredentials)
		.innerJoin(users, eq(apiCredentials.userId, users.id))
		.where(and(eq(apiCredentials.tokenHash, tokenHash), isNull(apiCredentials.revokedAt)))
		.limit(1);

	const hit = rows[0];
	if (!hit) return null;
	if (hit.expiresAt && hit.expiresAt <= nowIso) return null;

	// Throttle lastUsedAt writes to once every 5 minutes to avoid a DB write per API read
	if (!hit.lastUsedAt || Date.now() - new Date(hit.lastUsedAt).getTime() > LAST_USED_THROTTLE_MS) {
		await db
			.update(apiCredentials)
			.set({ lastUsedAt: nowIso })
			.where(eq(apiCredentials.id, hit.credId));
	}

	const scopes = parseScopesJson(hit.scopesJson);

	return {
		userId: hit.userId,
		email: hit.email,
		name: hit.name,
		actorType: 'tris',
		actorId: `cred:${hit.credId}`,
		scopes
	};
}

const ALLOWED_MCP_JWT_ALGS = ['RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512', 'PS256'];

export interface McpOAuthVerificationConfig {
	issuer?: string;
	jwksUri?: string;
	resourceUrl: string;
	allowedSubject?: string;
	allowedEmail?: string;
	testJwksJson?: string;
}

export async function verifyMcpOAuthToken(
	db: DbClient,
	token: string,
	config: McpOAuthVerificationConfig
): Promise<App.Locals['actor']> {
	if (!token || !config.issuer || !config.resourceUrl) return null;
	if (!config.allowedSubject && !config.allowedEmail) return null;

	let jwks: ReturnType<typeof createRemoteJWKSet> | ReturnType<typeof createLocalJWKSet>;

	if (config.testJwksJson && isTestJwksAllowed()) {
		const parsed = JSON.parse(config.testJwksJson) as JSONWebKeySet;
		jwks = createLocalJWKSet(parsed);
	} else if (config.jwksUri) {
		const jwksUrl = new URL(config.jwksUri);
		const isLocalDev = jwksUrl.hostname === '127.0.0.1' || jwksUrl.hostname === 'localhost';
		if (jwksUrl.protocol !== 'https:' && !isLocalDev) {
			return null;
		}
		jwks = getCachedRemoteJwks(jwksUrl);
	} else {
		return null;
	}

	const { payload } = await jwtVerify(token, jwks, {
		issuer: config.issuer,
		audience: config.resourceUrl,
		algorithms: ALLOWED_MCP_JWT_ALGS,
		requiredClaims: ['sub', 'exp', 'iss', 'aud']
	});

	if (typeof payload.exp !== 'number') return null;

	const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
	const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : undefined;

	if (!sub) return null;
	if (config.allowedSubject && sub !== config.allowedSubject) return null;
	if (config.allowedEmail) {
		if (payload.email_verified !== true) return null;
		if (email !== config.allowedEmail.trim().toLowerCase()) return null;
	}

	const ownerRows = await db.select().from(users).limit(1);
	const owner = ownerRows[0];
	if (!owner) return null;

	// If owner account is bound to this same external OAuth issuer, subject must match the persisted owner subject.
	if (owner.issuer !== 'local' && owner.issuer === config.issuer && owner.subject !== sub) {
		return null;
	}

	const rawScopeStr =
		typeof payload.scope === 'string'
			? payload.scope
			: Array.isArray(payload.scp)
				? payload.scp.join(' ')
				: '';

	const tokenScopes = rawScopeStr
		.split(/\s+/)
		.map((s) => s.trim())
		.filter((s) => (API_SCOPES as readonly string[]).includes(s));

	return {
		userId: owner.id,
		email: owner.email,
		name: owner.name,
		actorType: 'tris',
		actorId: `mcp:${sub}`,
		scopes: tokenScopes
	};
}

export function hasRequiredScope(actor: App.Locals['actor'], scope: ApiScope): boolean {
	if (!actor) return false;
	return actor.scopes.includes(scope);
}
