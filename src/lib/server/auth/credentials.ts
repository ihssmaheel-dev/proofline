import { and, desc, eq, isNull } from 'drizzle-orm';
import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import type { DbClient } from '../db/client';
import { API_SCOPES, apiCredentials, users, type ApiScope } from '../db/schema';
import { randomToken, sha256Hex } from './crypto';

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
		scopes: JSON.parse(row.scopesJson) as ApiScope[]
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
			expiresAt: apiCredentials.expiresAt
		})
		.from(apiCredentials)
		.innerJoin(users, eq(apiCredentials.userId, users.id))
		.where(and(eq(apiCredentials.tokenHash, tokenHash), isNull(apiCredentials.revokedAt)))
		.limit(1);

	const hit = rows[0];
	if (!hit) return null;
	if (hit.expiresAt && hit.expiresAt <= nowIso) return null;

	await db
		.update(apiCredentials)
		.set({ lastUsedAt: nowIso })
		.where(eq(apiCredentials.id, hit.credId));

	const scopes = (JSON.parse(hit.scopesJson) as string[]).filter((s) =>
		(API_SCOPES as readonly string[]).includes(s)
	);

	return {
		userId: hit.userId,
		email: hit.email,
		name: hit.name,
		actorType: 'tris',
		actorId: `cred:${hit.credId}`,
		scopes
	};
}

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
	let jwks: ReturnType<typeof createRemoteJWKSet> | ReturnType<typeof createLocalJWKSet>;

	if (config.testJwksJson) {
		const parsed = JSON.parse(config.testJwksJson) as JSONWebKeySet;
		jwks = createLocalJWKSet(parsed);
	} else if (config.jwksUri) {
		jwks = createRemoteJWKSet(new URL(config.jwksUri));
	} else {
		return null;
	}

	if (!config.issuer) return null;

	const { payload } = await jwtVerify(token, jwks, {
		issuer: config.issuer,
		audience: config.resourceUrl
	});

	const sub = String(payload.sub ?? '');
	const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : undefined;

	if (!sub) return null;
	if (config.allowedSubject && sub !== config.allowedSubject) return null;
	if (config.allowedEmail) {
		if (payload.email_verified === false) return null;
		if (email !== config.allowedEmail.toLowerCase()) return null;
	}
	if (!config.allowedSubject && !config.allowedEmail) return null;

	const ownerRows = await db.select().from(users).limit(1);
	const owner = ownerRows[0];
	if (!owner) return null;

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
