import { eq } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { userPreferences, users } from '../db/schema';

export interface OwnerSeedInput {
	email: string;
	name: string;
	issuer?: string;
	subject?: string;
}

const ownerCacheByClient = new WeakMap<object, Map<string, Promise<typeof users.$inferSelect>>>();

async function ensureOwnerUserUncached(db: DbClient, owner: OwnerSeedInput) {
	const normalizedEmail = owner.email.trim().toLowerCase();
	const existing = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
	if (existing[0]) {
		await db.insert(userPreferences).values({ userId: existing[0].id }).onConflictDoNothing();
		return existing[0];
	}

	// Single-owner guarantee: if any owner row already exists, return it instead of creating a second account.
	const anyOwner = await db.select().from(users).limit(1);
	if (anyOwner[0]) {
		await db.insert(userPreferences).values({ userId: anyOwner[0].id }).onConflictDoNothing();
		return anyOwner[0];
	}

	const userId = crypto.randomUUID();
	const now = new Date().toISOString();
	await db.insert(users).values({
		id: userId,
		email: normalizedEmail,
		name: owner.name.trim() || 'Owner',
		issuer: owner.issuer ?? 'local',
		subject: owner.subject ?? `owner:${normalizedEmail}`,
		role: 'owner',
		createdAt: now,
		updatedAt: now
	});

	await db.insert(userPreferences).values({
		userId,
		timezone: 'Asia/Kolkata',
		weeklyTarget: 10,
		followUpDays: 5,
		secondFollowUpDays: 10,
		dailyActionMinutes: 45,
		updatedAt: now
	});

	const created = await db.select().from(users).where(eq(users.id, userId)).limit(1);
	return created[0];
}

export async function ensureOwnerUser(db: DbClient, owner: OwnerSeedInput) {
	const clientKey = (db as { $client?: object }).$client ?? db;
	const cacheKey = owner.email.trim().toLowerCase();
	let byEmail = ownerCacheByClient.get(clientKey);
	if (!byEmail) {
		byEmail = new Map();
		ownerCacheByClient.set(clientKey, byEmail);
	}

	const cached = byEmail.get(cacheKey);
	if (cached) {
		return cached;
	}

	const pending = ensureOwnerUserUncached(db, owner).catch((err) => {
		byEmail.delete(cacheKey);
		throw err;
	});
	byEmail.set(cacheKey, pending);
	return pending;
}
