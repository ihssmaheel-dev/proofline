import { and, asc, count, desc, eq, gte, ne, or, sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { containsLike } from '../db/like';
import {
	applications,
	auditLog,
	companies,
	contacts,
	dailyPlans,
	interviews,
	jobs,
	prepAttempts,
	prepItems,
	syncRuns,
	tasks,
	userPreferences,
	users
} from '../db/schema';
import { addDaysToIsoDate, formatDateInZone, getIsoWeekBounds } from './dates';
import { getPreparationToday } from './preparation';
import { getPersistedDailyPlan } from './tasks';

export interface TodayMilestone {
	id: string;
	date: string;
	kind: 'practice' | 'application' | 'interview' | 'task';
	title: string;
	detail: string;
	href: string;
}

export async function getTodayOverview(
	db: DbClient,
	userId: string,
	preloaded?: {
		prefs?: typeof userPreferences.$inferSelect;
		planData?: {
			plan: typeof dailyPlans.$inferSelect | null;
			tasks: Array<typeof tasks.$inferSelect>;
			planDate: string;
		};
	}
) {
	const [prefsRow, userRow] = await Promise.all([
		preloaded?.prefs
			? Promise.resolve([preloaded.prefs])
			: db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1),
		db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1)
	]);
	const prefs = prefsRow[0];
	const ownerName = userRow[0]?.name ?? 'Owner';
	const timezone = prefs?.timezone ?? 'Asia/Kolkata';
	const weeklyTarget = prefs?.weeklyTarget ?? 10;
	const dailyActionMinutes = prefs?.dailyActionMinutes ?? 45;
	const offerTargetDate = prefs?.offerTargetDate ?? null;

	const todayDate = preloaded?.planData?.planDate ?? formatDateInZone(new Date(), timezone);
	const { weekStart, weekEnd } = getIsoWeekBounds(todayDate);
	const nowIso = new Date().toISOString();

	const planResult =
		preloaded?.planData ?? (await getPersistedDailyPlan(db, userId, todayDate, timezone));
	const { plan, tasks: planTasks } = planResult;

	const [
		preparation,
		allApps,
		openTasks,
		doneRecentTasks,
		nextInterviews,
		upcomingInterviewTotalRow,
		readyRoles,
		verifyFirstRoles,
		verifyFirstTotalRow,
		recentPrepAttempts,
		recentAudits,
		latestSync
	] = await Promise.all([
		getPreparationToday(db, userId, todayDate, timezone, { plan }),
		db
			.select({
				id: applications.id,
				status: applications.status,
				appliedDate: applications.appliedDate,
				companyNameSnapshot: applications.companyNameSnapshot,
				roleTitleSnapshot: applications.roleTitleSnapshot
			})
			.from(applications)
			.where(eq(applications.userId, userId)),
		db
			.select()
			.from(tasks)
			.where(and(eq(tasks.userId, userId), eq(tasks.status, 'open')))
			.orderBy(asc(tasks.dueDate), asc(tasks.priority)),
		db
			.select()
			.from(tasks)
			.where(and(eq(tasks.userId, userId), eq(tasks.status, 'done')))
			.orderBy(desc(tasks.updatedAt))
			.limit(4),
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
			.select({ total: count() })
			.from(interviews)
			.where(
				and(
					eq(interviews.userId, userId),
					eq(interviews.status, 'scheduled'),
					gte(sql`coalesce(${interviews.endAtUtc}, ${interviews.scheduledAtUtc})`, nowIso)
				)
			),
		db
			.select({
				job: jobs,
				companyName: companies.name
			})
			.from(jobs)
			.innerJoin(companies, eq(jobs.companyId, companies.id))
			.where(and(eq(jobs.userId, userId), eq(jobs.opportunityStage, 'ready')))
			.orderBy(desc(jobs.priorityScore), desc(jobs.updatedAt))
			.limit(3),
		db
			.select({
				job: jobs,
				companyName: companies.name
			})
			.from(jobs)
			.innerJoin(companies, eq(jobs.companyId, companies.id))
			.where(and(eq(jobs.userId, userId), eq(jobs.opportunityStage, 'verify_first')))
			.orderBy(desc(jobs.priorityScore), desc(jobs.updatedAt))
			.limit(3),
		db
			.select({ total: count() })
			.from(jobs)
			.where(and(eq(jobs.userId, userId), eq(jobs.opportunityStage, 'verify_first'))),
		db
			.select({
				attempt: prepAttempts,
				stableId: prepItems.stableId,
				category: prepItems.category,
				theme: prepItems.theme
			})
			.from(prepAttempts)
			.innerJoin(prepItems, eq(prepAttempts.prepItemId, prepItems.id))
			.where(and(eq(prepAttempts.userId, userId), ne(prepAttempts.resultStatus, 'skipped')))
			.orderBy(desc(prepAttempts.createdAt))
			.limit(4),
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

	// Submitted applications this week (strictly excluding `saved` and future dates)
	const submittedApps = allApps.filter((a) => a.status !== 'saved');
	const weeklyApplicationsCount = submittedApps.filter(
		(a) =>
			a.appliedDate &&
			a.appliedDate >= weekStart &&
			a.appliedDate <= weekEnd &&
			a.appliedDate <= todayDate
	).length;

	const dueFollowUps = openTasks.filter(
		(t) => t.kind === 'follow_up' && t.dueDate && t.dueDate <= todayDate
	);
	const followUpsDueCount = dueFollowUps.length;
	const urgentFollowUpsCount = dueFollowUps.filter(
		(t) => t.priority <= 1 || (t.dueDate !== null && t.dueDate < todayDate)
	).length;

	// Build 6-week velocity mini series with real ISO week starts
	const weeklyTrend: Array<{
		weekStart: string;
		weekEnd: string;
		label: string;
		count: number;
		isCurrentWeek: boolean;
		isPartialWeek: boolean;
	}> = [];
	for (let w = 5; w >= 0; w -= 1) {
		const wStart = addDaysToIsoDate(weekStart, -w * 7);
		const wEnd = addDaysToIsoDate(wStart, 6);
		const countVal = submittedApps.filter(
			(a) =>
				a.appliedDate &&
				a.appliedDate >= wStart &&
				a.appliedDate <= wEnd &&
				a.appliedDate <= todayDate
		).length;
		weeklyTrend.push({
			weekStart: wStart,
			weekEnd: wEnd,
			label: wStart.slice(5),
			count: countVal,
			isCurrentWeek: w === 0,
			isPartialWeek: wEnd > todayDate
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
	const olderBacklogTasks: typeof openTasks = [];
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
			if (olderBacklogTasks.length < 12) {
				olderBacklogTasks.push(t);
			}
		}
	}

	const combinedTodayTasks = [...dedupedPlanTasks, ...additionalDueTasks];
	const prepTaskIdSet = new Set([
		...preparation.assignments.map((a) => a.taskId),
		...combinedTodayTasks
			.filter((t) => t.linkedEntityType === 'prep_item' || t.linkedEntityType === 'prep_assignment')
			.map((t) => t.id)
	]);

	let prepPlannedMinutes = 0;
	let prepCompletedMinutes = 0;
	let careerPlannedMinutes = 0;
	let careerCompletedMinutes = 0;
	let completedActionsCount = 0;

	for (const t of combinedTodayTasks) {
		const mins = t.estimatedMinutes ?? 0;
		const isDone = t.status === 'done';
		if (isDone) completedActionsCount += 1;
		if (prepTaskIdSet.has(t.id)) {
			prepPlannedMinutes += mins;
			if (isDone) prepCompletedMinutes += mins;
		} else {
			careerPlannedMinutes += mins;
			if (isDone) careerCompletedMinutes += mins;
		}
	}

	const careerOpenTasks = combinedTodayTasks.filter(
		(t) => !prepTaskIdSet.has(t.id) && t.status !== 'done'
	);
	const urgentOpenInterview = careerOpenTasks.find(
		(t) => t.kind === 'interview_prep' || t.linkedEntityType === 'interview'
	);
	const firstOpenFollowUpOrCareer = urgentOpenInterview ?? careerOpenTasks[0] ?? null;
	const firstOpenPrepSlot = preparation.assignments.find((a) => a.task.status !== 'done') ?? null;

	const nextAction = urgentOpenInterview
		? {
				kind: 'career' as const,
				title: urgentOpenInterview.title,
				subtitle: urgentOpenInterview.reason,
				estimatedMinutes: urgentOpenInterview.estimatedMinutes,
				href: urgentOpenInterview.linkedEntityId
					? '/applications?view=calendar'
					: '/today#career-actions'
			}
		: firstOpenPrepSlot
			? {
					kind: 'prep' as const,
					title: `${firstOpenPrepSlot.slotLabel}: ${firstOpenPrepSlot.item.prompt}`,
					subtitle: `Day ${firstOpenPrepSlot.item.dayNumber} · ${firstOpenPrepSlot.item.theme}`,
					estimatedMinutes: firstOpenPrepSlot.item.estimatedMinutes,
					href: `/preparation?item=${encodeURIComponent(firstOpenPrepSlot.item.stableId)}&from=today`
				}
			: firstOpenFollowUpOrCareer
				? {
						kind: 'career' as const,
						title: firstOpenFollowUpOrCareer.title,
						subtitle: firstOpenFollowUpOrCareer.reason,
						estimatedMinutes: firstOpenFollowUpOrCareer.estimatedMinutes,
						href:
							firstOpenFollowUpOrCareer.linkedEntityType === 'job' &&
							firstOpenFollowUpOrCareer.linkedEntityId
								? `/opportunities/${firstOpenFollowUpOrCareer.linkedEntityId}`
								: firstOpenFollowUpOrCareer.linkedEntityType === 'application' &&
									  firstOpenFollowUpOrCareer.linkedEntityId
									? `/applications/${firstOpenFollowUpOrCareer.linkedEntityId}`
									: '/today#career-actions'
					}
				: null;

	// Build authentic, strictly record-backed dated milestones (no fabricated praise)
	const milestones: TodayMilestone[] = [];
	for (const rec of recentPrepAttempts) {
		milestones.push({
			id: `prep-${rec.attempt.id}`,
			date: rec.attempt.practiceDate,
			kind: 'practice',
			title: `Reviewed ${rec.stableId} (${rec.category})`,
			detail: rec.theme,
			href: `/preparation?item=${encodeURIComponent(rec.stableId)}&from=today`
		});
	}
	for (const app of submittedApps
		.filter((a) => Boolean(a.appliedDate))
		.sort((a, b) => (b.appliedDate ?? '').localeCompare(a.appliedDate ?? ''))
		.slice(0, 3)) {
		milestones.push({
			id: `app-${app.id}`,
			date: app.appliedDate!,
			kind: 'application',
			title: `Applied: ${app.companyNameSnapshot}`,
			detail: app.roleTitleSnapshot,
			href: `/applications/${app.id}`
		});
	}
	for (const iv of nextInterviews.slice(0, 2)) {
		milestones.push({
			id: `iv-${iv.interview.id}`,
			date: formatDateInZone(iv.interview.scheduledAtUtc, timezone),
			kind: 'interview',
			title: `Interview scheduled: ${iv.companyName}`,
			detail: `${iv.interview.roundLabel} · ${iv.roleTitle}`,
			href: `/applications/${iv.interview.applicationId}`
		});
	}
	for (const dt of doneRecentTasks.slice(0, 2)) {
		milestones.push({
			id: `task-${dt.id}`,
			date: dt.updatedAt.slice(0, 10),
			kind: 'task',
			title: dt.title,
			detail: `Completed (${dt.estimatedMinutes} min est.)`,
			href: '/today#career-actions'
		});
	}
	milestones.sort((a, b) => b.date.localeCompare(a.date));

	const upcomingInterviewsTotal = Number(upcomingInterviewTotalRow[0]?.total ?? 0);

	return {
		asOf: nowIso,
		todayDate,
		timezone,
		ownerName,
		offerTargetDate,
		dailyActionMinutes,
		weekBounds: { weekStart, weekEnd },
		metrics: {
			weeklyApplications: weeklyApplicationsCount,
			weeklyTarget,
			savedDrafts: allApps.length - submittedApps.length,
			followUpsDue: followUpsDueCount,
			urgentFollowUpsDue: urgentFollowUpsCount,
			upcomingInterviews: upcomingInterviewsTotal
		},
		budgetBreakdown: {
			prepPlannedMinutes,
			prepCompletedMinutes,
			careerPlannedMinutes,
			careerCompletedMinutes,
			completedActionsCount,
			plannedActionsCount: combinedTodayTasks.length,
			totalPlannedMinutes: prepPlannedMinutes + careerPlannedMinutes,
			totalCompletedMinutes: prepCompletedMinutes + careerCompletedMinutes
		},
		nextAction,
		dailyPlan: plan,
		todayTasks: combinedTodayTasks,
		overdueBacklogCount,
		olderBacklogTasks,
		preparation,
		nextInterview: nextInterviews[0] ?? null,
		upcomingInterviews: nextInterviews,
		weeklyTrend,
		readyOpportunities: readyRoles.map((row) => ({
			...row.job,
			companyName: row.companyName
		})),
		verifyFirstCount: Number(verifyFirstTotalRow[0]?.total ?? 0),
		verifyFirstOpportunities: verifyFirstRoles.map((row) => ({
			...row.job,
			companyName: row.companyName
		})),
		topOpportunities: [...readyRoles, ...verifyFirstRoles].slice(0, 5).map((row) => ({
			...row.job,
			companyName: row.companyName
		})),
		milestones: milestones.slice(0, 6),
		recentActivity: recentAudits,
		lastSync: latestSync[0] ?? null
	};
}

export async function globalSearchWorkspace(db: DbClient, userId: string, query: string) {
	const clean = query.trim();
	if (!clean) {
		return { jobs: [], applications: [], contacts: [], companies: [] };
	}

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
					or(
						containsLike(jobs.title, clean),
						containsLike(companies.name, clean),
						containsLike(jobs.technicalFitText, clean)
					)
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
						containsLike(applications.companyNameSnapshot, clean),
						containsLike(applications.roleTitleSnapshot, clean)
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
					or(containsLike(contacts.name, clean), containsLike(contacts.roleTitle, clean))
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
			.where(and(eq(companies.userId, userId), containsLike(companies.name, clean)))
			.limit(6)
	]);

	return {
		jobs: matchedJobs,
		applications: matchedApps,
		contacts: matchedContacts,
		companies: matchedCompanies
	};
}
