import { redirect } from '@sveltejs/kit';
import { desc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { syncRuns } from '#lib/server/db/schema';
import { formatDateTimeInZone } from '#lib/server/domain/dates';
import { getUserPreferences } from '#lib/server/domain/insights';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, url }) => {
	if (!locals.actor || locals.actor.actorType !== 'owner') {
		const next = encodeURIComponent(`${url.pathname}${url.search}`);
		redirect(303, `/login?next=${next}`);
	}

	const userId = locals.actor.userId;

	// Consolidate all 4 badge counts into 1 scalar-subquery roundtrip to conserve DB quota
	const [prefs, latestSync, countsResult] = await Promise.all([
		getUserPreferences(db, userId),
		db
			.select({
				status: syncRuns.status,
				startedAt: syncRuns.startedAt,
				finishedAt: syncRuns.finishedAt
			})
			.from(syncRuns)
			.where(eq(syncRuns.userId, userId))
			.orderBy(desc(syncRuns.startedAt))
			.limit(1),
		db.$client.execute({
			sql: `SELECT
				(SELECT count(*) FROM tasks WHERE user_id = ? AND status = 'open') AS open_tasks,
				(SELECT count(*) FROM jobs WHERE user_id = ? AND opportunity_stage != 'archived') AS active_opps,
				(SELECT count(*) FROM applications WHERE user_id = ? AND is_current_attempt = 1 AND status IN ('applied', 'screening', 'assessment', 'interview', 'offer')) AS active_apps,
				(SELECT count(*) FROM review_queue WHERE user_id = ? AND status = 'pending') AS pending_review`,
			args: [userId, userId, userId, userId]
		})
	]);

	const countsRow = (countsResult.rows[0] ?? {}) as Record<string, unknown>;
	const syncRow = latestSync[0];
	const lastSyncLabel = syncRow
		? `Synced ${formatDateTimeInZone(syncRow.finishedAt ?? syncRow.startedAt, prefs.timezone)}`
		: 'No sync recorded';

	const theme: 'light' | 'dark' | 'system' =
		prefs.theme === 'light' || prefs.theme === 'dark' ? prefs.theme : 'system';
	const density: 'comfortable' | 'dense' = prefs.density === 'dense' ? 'dense' : 'comfortable';

	return {
		ownerName: locals.actor.name,
		timezone: prefs.timezone,
		theme,
		density,
		lastSyncLabel,
		lastSyncStatus: syncRow?.status ?? null,
		navCounts: {
			openTasks: Number(countsRow.open_tasks ?? 0),
			actionableOpportunities: Number(countsRow.active_opps ?? 0),
			activeApplications: Number(countsRow.active_apps ?? 0),
			pendingReview: Number(countsRow.pending_review ?? 0)
		}
	};
};
