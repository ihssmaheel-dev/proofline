import { lt, sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { idempotencyKeys, oauthStates, previewBatches, rateLimitBuckets } from '../db/schema';

export interface RateLimitResult {
	allowed: boolean;
	remaining: number;
	resetAt: number;
}

const memoryBuckets = new Map<string, { count: number; resetAt: number }>();
const PRUNE_INTERVAL_MS = 30 * 60 * 1000;
const lastPruneByClient = new WeakMap<object, number>();

/**
 * In-memory fixed-window limiter for low-risk owner UI reads (avoids DB writes
 * on every search keystroke while bounding bursts within a warm instance).
 */
export function checkMemoryRateLimit(
	key: string,
	maxRequests: number,
	windowSeconds: number
): RateLimitResult {
	const nowSec = Math.floor(Date.now() / 1000);
	const current = memoryBuckets.get(key);
	if (!current || current.resetAt <= nowSec) {
		if (memoryBuckets.size >= 5000) {
			memoryBuckets.clear();
		}
		const resetAt = nowSec + windowSeconds;
		memoryBuckets.set(key, { count: 1, resetAt });
		return { allowed: true, remaining: Math.max(0, maxRequests - 1), resetAt };
	}
	current.count += 1;
	return {
		allowed: current.count <= maxRequests,
		remaining: Math.max(0, maxRequests - current.count),
		resetAt: current.resetAt
	};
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

/**
 * Lazily purges expired transient rows (OAuth states, rate-limit windows,
 * idempotency keys, uncommitted preview batches) at most once every 30 min
 * per DB client so free-tier SQLite storage stays compact.
 */
export async function pruneExpiredEphemeralData(db: DbClient): Promise<void> {
	const clientKey = (db as { $client?: object }).$client ?? db;
	const nowMs = Date.now();
	const lastRun = lastPruneByClient.get(clientKey) ?? 0;
	if (nowMs - lastRun < PRUNE_INTERVAL_MS) return;
	lastPruneByClient.set(clientKey, nowMs);

	const nowIso = new Date(nowMs).toISOString();
	const expiredBucketSec = Math.floor(nowMs / 1000) - 3600;
	try {
		await Promise.all([
			db.delete(oauthStates).where(lt(oauthStates.expiresAt, nowIso)),
			db.delete(idempotencyKeys).where(lt(idempotencyKeys.expiresAt, nowIso)),
			db.delete(previewBatches).where(lt(previewBatches.expiresAt, nowIso)),
			db.delete(rateLimitBuckets).where(lt(rateLimitBuckets.resetAt, expiredBucketSec))
		]);
	} catch {
		// Best-effort housekeeping; never fail primary request
	}
}
