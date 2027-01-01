import { redirect } from '@sveltejs/kit';
import { and, count, desc, eq, inArray, ne } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { applications, jobs, reviewQueue, syncRuns, tasks } from '#lib/server/db/schema';
import { formatDateTimeInZone } from '#lib/server/domain/dates';
import { getUserPreferences } from '#lib/server/domain/insights';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, url }) => {
	if (!locals.actor || locals.actor.actorType !== 'owner') {
		const next = encodeURIComponent(`${url.pathname}${url.search}`);
		redirect(303, `/login?next=${next}`);
	}

	const userId = locals.actor.userId;

	const [prefs, latestSync, openTasksRes, activeOppsRes, activeAppsRes, pendingReviewRes] =
		await Promise.all([
			getUserPreferences(db, userId),
			db
				.select()
				.from(syncRuns)
				.where(eq(syncRuns.userId, userId))
				.orderBy(desc(syncRuns.startedAt))
				.limit(1),
			db
				.select({ c: count() })
				.from(tasks)
				.where(and(eq(tasks.userId, userId), eq(tasks.status, 'open'))),
			db
				.select({ c: count() })
				.from(jobs)
				.where(and(eq(jobs.userId, userId), ne(jobs.opportunityStage, 'archived'))),
			db
				.select({ c: count() })
				.from(applications)
				.where(
					and(
						eq(applications.userId, userId),
						eq(applications.isCurrentAttempt, true),
						inArray(applications.status, [
							'applied',
							'screening',
							'assessment',
							'interview',
							'offer'
						])
					)
				),
			db
				.select({ c: count() })
				.from(reviewQueue)
				.where(and(eq(reviewQueue.userId, userId), eq(reviewQueue.status, 'pending')))
		]);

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
			openTasks: openTasksRes[0]?.c ?? 0,
			actionableOpportunities: activeOppsRes[0]?.c ?? 0,
			activeApplications: activeAppsRes[0]?.c ?? 0,
			pendingReview: pendingReviewRes[0]?.c ?? 0
		}
	};
};
