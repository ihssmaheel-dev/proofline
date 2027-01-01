import { and, asc, desc, eq, gte, inArray, like, or, sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import {
	applications,
	auditLog,
	companies,
	contacts,
	interviews,
	jobs,
	syncRuns,
	tasks,
	userPreferences
} from '../db/schema';
import { addDaysToIsoDate, formatDateInZone, getIsoWeekBounds } from './dates';
import { getPreparationToday } from './preparation';
import { getPersistedDailyPlan } from './tasks';

export async function getTodayOverview(db: DbClient, userId: string) {
	const prefs = (
		await db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1)
	)[0];
	const timezone = prefs?.timezone ?? 'Asia/Kolkata';
	const weeklyTarget = prefs?.weeklyTarget ?? 10;
	const dailyActionMinutes = prefs?.dailyActionMinutes ?? 45;

	const todayDate = formatDateInZone(new Date(), timezone);
	const { weekStart, weekEnd } = getIsoWeekBounds(todayDate);
	const nowIso = new Date().toISOString();

	const [
		{ plan, tasks: planTasks },
		preparation,
		allApps,
		openTasks,
		nextInterviews,
		topOpportunities,
		recentAudits,
		latestSync
	] = await Promise.all([
		getPersistedDailyPlan(db, userId, todayDate),
		getPreparationToday(db, userId, todayDate),
		db.select().from(applications).where(eq(applications.userId, userId)),
		db
			.select()
			.from(tasks)
			.where(and(eq(tasks.userId, userId), eq(tasks.status, 'open')))
			.orderBy(asc(tasks.dueDate), asc(tasks.priority)),
		db
			.select({
				interview: interviews,
				companyName: applications.companyNameSnapshot,
				roleTitle: applications.roleTitleSnapshot
			})
			.from(interviews)
			.innerJoin(applications, eq(interviews.applicationId, applications.id))
			.where(
				and(
					eq(interviews.userId, userId),
					eq(interviews.status, 'scheduled'),
					gte(sql`coalesce(${interviews.endAtUtc}, ${interviews.scheduledAtUtc})`, nowIso)
				)
			)
			.orderBy(asc(interviews.scheduledAtUtc))
			.limit(3),
		db
			.select({
				job: jobs,
				companyName: companies.name
			})
			.from(jobs)
			.innerJoin(companies, eq(jobs.companyId, companies.id))
			.where(
				and(eq(jobs.userId, userId), inArray(jobs.opportunityStage, ['ready', 'verify_first']))
			)
			.orderBy(desc(jobs.priorityScore), desc(jobs.updatedAt))
			.limit(5),
		db
			.select()
			.from(auditLog)
			.where(eq(auditLog.userId, userId))
			.orderBy(desc(auditLog.createdAt))
			.limit(6),
		db
			.select()
			.from(syncRuns)
			.where(eq(syncRuns.userId, userId))
			.orderBy(desc(syncRuns.startedAt))
			.limit(1)
	]);

	// Submitted applications this week (strictly excluding `saved`)
	const submittedApps = allApps.filter((a) => a.status !== 'saved');
	const weeklyApplicationsCount = submittedApps.filter(
		(a) => a.appliedDate && a.appliedDate >= weekStart && a.appliedDate <= weekEnd
	).length;

	const followUpsDueCount = openTasks.filter(
		(t) => t.kind === 'follow_up' && t.dueDate && t.dueDate <= todayDate
	).length;

	// Build 6-week velocity mini series with real ISO week starts
	const weeklyTrend: Array<{ weekStart: string; label: string; count: number }> = [];
	for (let w = 5; w >= 0; w -= 1) {
		const wStart = addDaysToIsoDate(weekStart, -w * 7);
		const wEnd = addDaysToIsoDate(wStart, 6);
		const count = submittedApps.filter(
			(a) => a.appliedDate && a.appliedDate >= wStart && a.appliedDate <= wEnd
		).length;
		weeklyTrend.push({
			weekStart: wStart,
			label: wStart.slice(5),
			count
		});
	}

	// Merge only urgent / current due tasks not in the daily plan, avoiding duplicate IDs or infinite backlog
	const dedupedPlanTasks: typeof planTasks = [];
	const seenTaskIds = new Set<string>();
	for (const t of planTasks) {
		if (seenTaskIds.has(t.id)) continue;
		seenTaskIds.add(t.id);
		dedupedPlanTasks.push(t);
	}

	const hasPrepBank = preparation.summary7d.totalItems > 0;
	let plannedMinutesUsed = dedupedPlanTasks.reduce((s, t) => s + t.estimatedMinutes, 0);
	const additionalDueTasks: typeof planTasks = [];
	let overdueBacklogCount = 0;

	for (const t of openTasks) {
		if (seenTaskIds.has(t.id)) continue;
		if (t.dueDate && t.dueDate > todayDate) continue;
		// Hide stale past generic or old skipped-day practice placeholders when bank items exist
		if (hasPrepBank && t.kind === 'practice' && !t.linkedEntityId) continue;
		if (t.dedupKey?.startsWith('prep:') && t.dueDate !== todayDate) continue;

		const isUrgentInterview = t.kind === 'interview_prep' || t.linkedEntityType === 'interview';
		const isDueTodayOrOwner = t.dueDate === todayDate || t.generatedBy === 'owner';

		if (
			isUrgentInterview ||
			(isDueTodayOrOwner &&
				additionalDueTasks.length < 3 &&
				plannedMinutesUsed + t.estimatedMinutes <= dailyActionMinutes + 15)
		) {
			seenTaskIds.add(t.id);
			additionalDueTasks.push(t);
			plannedMinutesUsed += t.estimatedMinutes;
		} else if (t.dueDate && t.dueDate < todayDate) {
			overdueBacklogCount += 1;
		}
	}

	return {
		asOf: nowIso,
		todayDate,
		timezone,
		dailyActionMinutes,
		weekBounds: { weekStart, weekEnd },
		metrics: {
			weeklyApplications: weeklyApplicationsCount,
			weeklyTarget,
			savedDrafts: allApps.length - submittedApps.length,
			followUpsDue: followUpsDueCount,
			upcomingInterviews: nextInterviews.length
		},
		dailyPlan: plan,
		todayTasks: [...dedupedPlanTasks, ...additionalDueTasks],
		overdueBacklogCount,
		preparation,
		nextInterview: nextInterviews[0] ?? null,
		upcomingInterviews: nextInterviews,
		weeklyTrend,
		topOpportunities: topOpportunities.map((row) => ({
			...row.job,
			companyName: row.companyName
		})),
		recentActivity: recentAudits,
		lastSync: latestSync[0] ?? null
	};
}

export async function globalSearchWorkspace(db: DbClient, userId: string, query: string) {
	const clean = query.trim();
	if (!clean) {
		return { jobs: [], applications: [], contacts: [], companies: [] };
	}
	const term = `%${clean}%`;

	const [matchedJobs, matchedApps, matchedContacts, matchedCompanies] = await Promise.all([
		db
			.select({
				id: jobs.id,
				title: jobs.title,
				country: jobs.country,
				stage: jobs.opportunityStage,
				score: jobs.priorityScore,
				companyName: companies.name
			})
			.from(jobs)
			.innerJoin(companies, eq(jobs.companyId, companies.id))
			.where(
				and(
					eq(jobs.userId, userId),
					or(like(jobs.title, term), like(companies.name, term), like(jobs.technicalFitText, term))
				)
			)
			.orderBy(desc(jobs.priorityScore))
			.limit(8),
		db
			.select({
				id: applications.id,
				companyName: applications.companyNameSnapshot,
				roleTitle: applications.roleTitleSnapshot,
				status: applications.status,
				appliedDate: applications.appliedDate
			})
			.from(applications)
			.where(
				and(
					eq(applications.userId, userId),
					or(
						like(applications.companyNameSnapshot, term),
						like(applications.roleTitleSnapshot, term)
					)
				)
			)
			.orderBy(desc(applications.updatedAt))
			.limit(8),
		db
			.select({
				id: contacts.id,
				name: contacts.name,
				roleTitle: contacts.roleTitle,
				publicWorkEmail: contacts.publicWorkEmail,
				isVerified: contacts.isVerified
			})
			.from(contacts)
			.where(
				and(
					eq(contacts.userId, userId),
					or(like(contacts.name, term), like(contacts.roleTitle, term))
				)
			)
			.limit(6),
		db
			.select({
				id: companies.id,
				name: companies.name,
				country: companies.country,
				researchStatus: companies.researchStatus
			})
			.from(companies)
			.where(and(eq(companies.userId, userId), like(companies.name, term)))
			.limit(6)
	]);

	return {
		jobs: matchedJobs,
		applications: matchedApps,
		contacts: matchedContacts,
		companies: matchedCompanies
	};
}
