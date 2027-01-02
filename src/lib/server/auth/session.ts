import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Cookies } from '@sveltejs/kit';
import type { DbClient } from '../db/client';
import { API_SCOPES, sessions, users } from '../db/schema';
import { randomToken, sha256Hex } from './crypto';

export const SESSION_COOKIE_NAME = 'cs_session';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;

export async function createOwnerSession(
	db: DbClient,
	params: {
		userId: string;
		authMethod: string;
		userAgent?: string | null;
		ipAddress?: string | null;
	}
): Promise<{ sessionId: string; rawToken: string; expiresAt: string }> {
	const rawToken = randomToken(32);
	const tokenHash = sha256Hex(rawToken);
	const sessionId = crypto.randomUUID();
	const now = new Date().toISOString();
	const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

	await db.insert(sessions).values({
		id: sessionId,
		userId: params.userId,
		tokenHash,
		authMethod: params.authMethod,
		expiresAt,
		userAgent: params.userAgent?.slice(0, 240) ?? null,
		ipHash: params.ipAddress ? sha256Hex(params.ipAddress) : null,
		lastSeenAt: now,
		createdAt: now
	});

	return { sessionId, rawToken, expiresAt };
}

export function setSessionCookie(cookies: Cookies, rawToken: string, isSecure: boolean): void {
	cookies.set(SESSION_COOKIE_NAME, rawToken, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecure,
		maxAge: Math.floor(SESSION_TTL_MS / 1000)
	});
}

export function clearSessionCookie(cookies: Cookies, isSecure: boolean): void {
	cookies.delete(SESSION_COOKIE_NAME, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecure
	});
}

export async function resolveSessionActor(
	db: DbClient,
	rawToken: string | undefined
): Promise<App.Locals['actor']> {
	if (!rawToken || rawToken.length < 20) return null;
	const tokenHash = sha256Hex(rawToken);
	const nowIso = new Date().toISOString();

	const rows = await db
		.select({
			sessionId: sessions.id,
			userId: users.id,
			email: users.email,
			name: users.name,
			lastSeenAt: sessions.lastSeenAt
		})
		.from(sessions)
		.innerJoin(users, eq(sessions.userId, users.id))
		.where(
			and(
				eq(sessions.tokenHash, tokenHash),
				isNull(sessions.revokedAt),
				gt(sessions.expiresAt, nowIso)
			)
		)
		.limit(1);

	const hit = rows[0];
	if (!hit) return null;

	const idleAgeMs = Date.now() - new Date(hit.lastSeenAt).getTime();
	if (Number.isFinite(idleAgeMs) && idleAgeMs > SESSION_IDLE_MS) {
		await db.update(sessions).set({ revokedAt: nowIso }).where(eq(sessions.id, hit.sessionId));
		return null;
	}

	// Throttle lastSeenAt updates to every 5 minutes to avoid unnecessary writes
	if (idleAgeMs > 5 * 60 * 1000) {
		await db.update(sessions).set({ lastSeenAt: nowIso }).where(eq(sessions.id, hit.sessionId));
	}

	return {
		userId: hit.userId,
		email: hit.email,
		name: hit.name,
		actorType: 'owner',
		actorId: hit.userId,
		scopes: [...API_SCOPES],
		sessionId: hit.sessionId
	};
}

export async function revokeSession(
	db: DbClient,
	sessionId: string,
	userId: string
): Promise<void> {
	await db
		.update(sessions)
		.set({ revokedAt: new Date().toISOString() })
		.where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));
}

export async function revokeAllOwnerSessions(db: DbClient, userId: string): Promise<void> {
	await db
		.update(sessions)
		.set({ revokedAt: new Date().toISOString() })
		.where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}
