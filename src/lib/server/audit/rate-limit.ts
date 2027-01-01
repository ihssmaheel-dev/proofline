import { sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { rateLimitBuckets } from '../db/schema';

export interface RateLimitResult {
	allowed: boolean;
	remaining: number;
	resetAt: number;
}

/**
 * Fixed-window rate limiter backed by SQLite/libSQL so limits hold across
 * concurrent serverless invocations without in-memory process state.
 */
export async function checkRateLimit(
	db: DbClient,
	key: string,
	maxRequests: number,
	windowSeconds: number
): Promise<RateLimitResult> {
	const nowSec = Math.floor(Date.now() / 1000);
	const windowReset = nowSec + windowSeconds;

	const rows = await db
		.insert(rateLimitBuckets)
		.values({
			key,
			count: 1,
			resetAt: windowReset
		})
		.onConflictDoUpdate({
			target: rateLimitBuckets.key,
			set: {
				count: sql`CASE WHEN ${rateLimitBuckets.resetAt} <= ${nowSec} THEN 1 ELSE ${rateLimitBuckets.count} + 1 END`,
				resetAt: sql`CASE WHEN ${rateLimitBuckets.resetAt} <= ${nowSec} THEN ${windowReset} ELSE ${rateLimitBuckets.resetAt} END`
			}
		})
		.returning();

	const row = rows[0];
	const count = row?.count ?? 1;
	const resetAt = row?.resetAt ?? windowReset;
	return {
		allowed: count <= maxRequests,
		remaining: Math.max(0, maxRequests - count),
		resetAt
	};
}
