import { and, count, desc, eq, isNotNull } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import {
	applicationEvents,
	applications,
	careerEvidence,
	emailEvents,
	jobs,
	researchRuns,
	reviewQueue,
	searchStrategy,
	syncRuns,
	userPreferences,
	type ActorType
} from '../db/schema';
import { writeAuditLog } from '../audit/audit';
import { addDaysToIsoDate, formatDateInZone, getIsoWeekBounds } from './dates';
import { DomainError } from './errors';

export async function getUserPreferences(db: DbClient, userId: string) {
	const rows = await db
		.select()
		.from(userPreferences)
		.where(eq(userPreferences.userId, userId))
		.limit(1);
	if (rows[0]) return rows[0];
	await db.insert(userPreferences).values({ userId }).onConflictDoNothing();
	return (
		await db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1)
	)[0];
}

export async function updateUserPreferences(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		timezone: string;
		weeklyTarget: number;
		followUpDays: number;
		secondFollowUpDays: number;
		dailyActionMinutes: number;
		offerTargetDate?: string | null;
		theme: string;
		density: string;
		defaultResumeVersion: string;
		sourcePolicyNote: string;
	}
) {
	const nowIso = new Date().toISOString();
	await db
		.insert(userPreferences)
		.values({
			userId: actor.userId,
			...input,
			updatedAt: nowIso
		})
		.onConflictDoUpdate({
			target: userPreferences.userId,
			set: {
				...input,
				updatedAt: nowIso
			}
		});

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'preferences.update',
		entityType: 'user_preferences',
		entityId: actor.userId,
		requestId: actor.requestId,
		after: input
	});

	return getUserPreferences(db, actor.userId);
}

export type InsightsRange = '30d' | '60d' | '90d' | 'all';

export async function getInsightsDashboard(
	db: DbClient,
	userId: string,
	range: InsightsRange = '30d',
	preloadedPrefs?: typeof userPreferences.$inferSelect
) {
	const prefs = preloadedPrefs ?? (await getUserPreferences(db, userId));
	const tz = prefs.timezone;
	const today = formatDateInZone(new Date(), tz);
	const nowIso = new Date().toISOString();
	const { weekStart } = getIsoWeekBounds(today);

	const windowDays = range === '30d' ? 30 : range === '60d' ? 60 : range === '90d' ? 90 : null;
	const rangeStart = windowDays ? addDaysToIsoDate(today, -(windowDays - 1)) : null;
	const priorEnd = rangeStart ? addDaysToIsoDate(rangeStart, -1) : null;
	const priorStart = windowDays && priorEnd ? addDaysToIsoDate(priorEnd, -(windowDays - 1)) : null;

	const [
		allApps,
		allJobs,
		evidenceItems,
		research,
		syncs,
		reviews,
		strategies,
		transitionEventsRes
	] = await Promise.all([
		db
			.select({
				id: applications.id,
				status: applications.status,
				appliedDate: applications.appliedDate,
				firstResponseAt: applications.firstResponseAt,
				countrySnapshot: applications.countrySnapshot
			})
			.from(applications)
			.where(eq(applications.userId, userId)),
		db
			.select({
				id: jobs.id,
				country: jobs.country,
				opportunityStage: jobs.opportunityStage,
				visaCategory: jobs.visaCategory
			})
			.from(jobs)
			.where(eq(jobs.userId, userId)),
		db
			.select()
			.from(careerEvidence)
			.where(eq(careerEvidence.userId, userId))
			.orderBy(desc(careerEvidence.updatedAt)),
		db
			.select()
			.from(researchRuns)
			.where(eq(researchRuns.userId, userId))
			.orderBy(desc(researchRuns.startedAt))
			.limit(20),
		db
			.select()
			.from(syncRuns)
			.where(eq(syncRuns.userId, userId))
			.orderBy(desc(syncRuns.startedAt))
			.limit(20),
		db
			.select()
			.from(reviewQueue)
			.where(and(eq(reviewQueue.userId, userId), eq(reviewQueue.status, 'pending')))
			.orderBy(desc(reviewQueue.createdAt))
			.limit(25),
		db.select().from(searchStrategy).where(eq(searchStrategy.userId, userId)),
		db
			.select({ total: count() })
			.from(applicationEvents)
			.where(
				and(
					eq(applicationEvents.userId, userId),
					isNotNull(applicationEvents.priorStatus),
					isNotNull(applicationEvents.newStatus)
				)
			)
	]);

	// Exclude `saved` drafts and guard against future applied dates
	const allSubmitted = allApps.filter((a) => a.status !== 'saved');
	const validDatedSubmitted = allSubmitted.filter(
		(a) => Boolean(a.appliedDate) && a.appliedDate! <= today
	);
	const submittedInCohort = rangeStart
		? validDatedSubmitted.filter((a) => a.appliedDate! >= rangeStart)
		: allSubmitted.filter((a) => !a.appliedDate || a.appliedDate <= today);

	const submittedCount = submittedInCohort.length;
	const missingAppliedDateCount = allSubmitted.filter((a) => !a.appliedDate).length;
	const futureAppliedDateCount = allSubmitted.filter(
		(a) => Boolean(a.appliedDate) && a.appliedDate! > today
	).length;

	const progressedStatuses = new Set(['screening', 'assessment', 'interview', 'offer', 'accepted']);
	const isReply = (a: (typeof allSubmitted)[number]) =>
		Boolean(a.firstResponseAt) || progressedStatuses.has(a.status) || a.status === 'rejected';
	const isInterview = (a: (typeof allSubmitted)[number]) =>
		['interview', 'offer', 'accepted'].includes(a.status);
	const isOffer = (a: (typeof allSubmitted)[number]) => ['offer', 'accepted'].includes(a.status);

	const meaningfulReplyCount = submittedInCohort.filter(isReply).length;
	const interviewPlusCount = submittedInCohort.filter(isInterview).length;
	const offerCount = submittedInCohort.filter(isOffer).length;

	// Period comparison ONLY when range is a closed symmetric window (30d / 60d / 90d)
	const periodComparison =
		rangeStart && priorStart && priorEnd
			? (() => {
					const priorCohort = validDatedSubmitted.filter(
						(a) => a.appliedDate! >= priorStart && a.appliedDate! <= priorEnd
					);
					return {
						currentStart: rangeStart,
						currentEnd: today,
						priorStart,
						priorEnd,
						submittedCurrent: submittedCount,
						submittedPrior: priorCohort.length,
						repliesCurrent: meaningfulReplyCount,
						repliesPrior: priorCohort.filter(isReply).length,
						interviewsCurrent: interviewPlusCount,
						interviewsPrior: priorCohort.filter(isInterview).length,
						offersCurrent: offerCount,
						offersPrior: priorCohort.filter(isOffer).length
					};
				})()
			: null;

	// Strictly submitted-application funnel (opportunities live outside funnel)
	const funnel = [
		{ stage: 'Submitted Applications', count: submittedCount },
		{ stage: 'Meaningful Response', count: meaningfulReplyCount },
		{ stage: 'Interview Stage', count: interviewPlusCount },
		{ stage: 'Offer / Accepted', count: offerCount }
	];

	const statusChangeCount = Number(transitionEventsRes[0]?.total ?? 0);
	const isSnapshotFunnel = statusChangeCount < meaningfulReplyCount;

	// Weekly trend spanning the selected range cleanly (explicit partial current week)
	const weekCount = range === '30d' ? 6 : range === '60d' ? 9 : range === '90d' ? 13 : 12;
	const weeklyTrend: Array<{
		weekStart: string;
		weekEnd: string;
		count: number;
		isCurrentWeek: boolean;
		isPartialWeek: boolean;
	}> = [];
	for (let w = weekCount - 1; w >= 0; w -= 1) {
		const wStart = addDaysToIsoDate(weekStart, -w * 7);
		const wEnd = addDaysToIsoDate(wStart, 6);
		weeklyTrend.push({
			weekStart: wStart,
			weekEnd: wEnd,
			count: validDatedSubmitted.filter((a) => a.appliedDate! >= wStart && a.appliedDate! <= wEnd)
				.length,
			isCurrentWeek: w === 0,
			isPartialWeek: wEnd > today
		});
	}

	// Geography breakdown explicitly separating active vs archived opportunities
	const activeJobs = allJobs.filter((j) => j.opportunityStage !== 'archived');
	const archivedJobs = allJobs.filter((j) => j.opportunityStage === 'archived');

	const byCountryMap = new Map<
		string,
		{
			country: string;
			jobs: number;
			activeJobs: number;
			archivedJobs: number;
			apps: number;
			explicitSponsor: number;
			employerPossible: number;
		}
	>();
	const ensureCountry = (rawCountry: string | null) => {
		const key = rawCountry || 'UNKNOWN';
		let entry = byCountryMap.get(key);
		if (!entry) {
			entry = {
				country: key,
				jobs: 0,
				activeJobs: 0,
				archivedJobs: 0,
				apps: 0,
				explicitSponsor: 0,
				employerPossible: 0
			};
			byCountryMap.set(key, entry);
		}
		return entry;
	};

	for (const j of activeJobs) {
		const entry = ensureCountry(j.country);
		entry.jobs += 1;
		entry.activeJobs += 1;
		if (j.visaCategory === 'explicit_role_sponsor') entry.explicitSponsor += 1;
		if (j.visaCategory === 'employer_possible') entry.employerPossible += 1;
	}
	for (const j of archivedJobs) {
		const entry = ensureCountry(j.country);
		entry.jobs += 1;
		entry.archivedJobs += 1;
	}
	for (const a of submittedInCohort) {
		const entry = ensureCountry(a.countrySnapshot);
		entry.apps += 1;
	}

	const sponsorshipBreakdown = {
		explicitSponsor: activeJobs.filter((j) => j.visaCategory === 'explicit_role_sponsor').length,
		employerPossible: activeJobs.filter((j) => j.visaCategory === 'employer_possible').length,
		relocationOnly: activeJobs.filter((j) => j.visaCategory === 'relocation_only').length,
		unknown: activeJobs.filter((j) => j.visaCategory === 'unknown').length,
		notOffered: activeJobs.filter((j) => j.visaCategory === 'not_offered').length,
		notNeeded: activeJobs.filter((j) => j.visaCategory === 'not_needed').length,
		totalActive: activeJobs.length
	};

	return {
		range,
		asOf: nowIso,
		today,
		timezone: tz,
		activeOpportunitiesCount: activeJobs.length,
		archivedOpportunitiesCount: archivedJobs.length,
		cohortSummary: {
			submittedCount,
			allSubmittedCount: allSubmitted.length,
			savedExcludedCount: allApps.length - allSubmitted.length,
			missingAppliedDateCount,
			futureAppliedDateCount,
			meaningfulReplyCount,
			interviewPlusCount,
			offerCount,
			responseRatePct:
				submittedCount > 0 ? Math.round((meaningfulReplyCount / submittedCount) * 1000) / 10 : 0,
			interviewRatePct:
				submittedCount > 0 ? Math.round((interviewPlusCount / submittedCount) * 1000) / 10 : 0
		},
		periodComparison,
		isSnapshotFunnel,
		funnel,
		weeklyTrend,
		countryBreakdown: [...byCountryMap.values()].sort(
			(a, b) => b.activeJobs + b.apps - (a.activeJobs + a.apps)
		),
		sponsorshipBreakdown,
		careerEvidence: {
			production: evidenceItems.filter((e) => e.category === 'production'),
			personal: evidenceItems.filter((e) => e.category === 'personal'),
			other: evidenceItems.filter((e) => e.category !== 'production' && e.category !== 'personal')
		},
		researchRuns: research,
		syncRuns: syncs,
		reviewQueue: reviews,
		searchStrategy: strategies
	};
}

export async function upsertEmailEventsBatch(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	events: Array<{
		provider: string;
		accountKey: string;
		messageId: string;
		threadId?: string | null;
		happenedAt: string;
		senderMinimized: string;
		subjectMinimized: string;
		classification: string;
		sourceUrl?: string | null;
		linkedApplicationId?: string | null;
	}>
) {
	let inserted = 0;
	let deduplicated = 0;
	let queuedForReview = 0;

	await db.transaction(async (tx) => {
		for (const ev of events) {
			const existing = (
				await tx
					.select({ id: emailEvents.id })
					.from(emailEvents)
					.where(
						and(
							eq(emailEvents.userId, actor.userId),
							eq(emailEvents.provider, ev.provider),
							eq(emailEvents.accountKey, ev.accountKey),
							eq(emailEvents.messageId, ev.messageId)
						)
					)
					.limit(1)
			)[0];

			if (existing) {
				deduplicated += 1;
				continue;
			}

			let linkedAppId: string | null = null;
			if (ev.linkedApplicationId) {
				const appHit = (
					await tx
						.select({ id: applications.id })
						.from(applications)
						.where(
							and(
								eq(applications.id, ev.linkedApplicationId),
								eq(applications.userId, actor.userId)
							)
						)
						.limit(1)
				)[0];
				if (appHit) linkedAppId = appHit.id;
			}

			const reviewOutcome = ev.classification === 'ambiguous' || !linkedAppId ? 'review' : 'linked';

			const eventId = crypto.randomUUID();
			await tx.insert(emailEvents).values({
				id: eventId,
				userId: actor.userId,
				provider: ev.provider,
				accountKey: ev.accountKey,
				messageId: ev.messageId,
				threadId: ev.threadId ?? null,
				happenedAt: ev.happenedAt,
				senderMinimized: ev.senderMinimized,
				subjectMinimized: ev.subjectMinimized,
				classification: ev.classification,
				sourceUrl: ev.sourceUrl ?? null,
				linkedApplicationId: linkedAppId,
				reviewOutcome,
				createdAt: new Date().toISOString()
			});

			if (reviewOutcome === 'review') {
				queuedForReview += 1;
				await tx.insert(reviewQueue).values({
					userId: actor.userId,
					itemType: 'email_event',
					entityId: eventId,
					payloadJson: JSON.stringify({
						messageId: ev.messageId,
						classification: ev.classification,
						subjectMinimized: ev.subjectMinimized
					}),
					reason: linkedAppId
						? 'Email event classification is ambiguous.'
						: 'Email event lacks exact linked application match.',
					status: 'pending'
				});
			}

			inserted += 1;
		}

		await writeAuditLog(tx, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'email_events.upsert_batch',
			entityType: 'email_event',
			entityId: 'batch',
			requestId: actor.requestId,
			after: { total: events.length, inserted, deduplicated, queuedForReview }
		});
	});

	return { total: events.length, inserted, deduplicated, queuedForReview };
}

export async function startSyncRun(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: { source: string; checkpointCursor?: string | null }
) {
	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	await db.insert(syncRuns).values({
		id,
		userId: actor.userId,
		source: input.source,
		status: 'running',
		startedAt: nowIso,
		checkpointCursor: input.checkpointCursor ?? null,
		createdAt: nowIso
	});

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'sync_run.start',
		entityType: 'sync_run',
		entityId: id,
		requestId: actor.requestId,
		after: { source: input.source }
	});

	return (await db.select().from(syncRuns).where(eq(syncRuns.id, id)).limit(1))[0];
}

export async function finishSyncRun(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	syncRunId: string,
	input: {
		status: 'completed' | 'partial' | 'failed';
		recordsRead: number;
		createdCount: number;
		updatedCount: number;
		skippedCount: number;
		reviewCount: number;
		errorCount: number;
		checkpointCursor?: string | null;
		summary?: Record<string, unknown>;
	}
) {
	const existing = (
		await db
			.select()
			.from(syncRuns)
			.where(and(eq(syncRuns.id, syncRunId), eq(syncRuns.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!existing) throw new DomainError('NOT_FOUND', 'Sync run not found.');

	const nowIso = new Date().toISOString();
	await db
		.update(syncRuns)
		.set({
			status: input.status,
			finishedAt: nowIso,
			recordsRead: input.recordsRead,
			createdCount: input.createdCount,
			updatedCount: input.updatedCount,
			skippedCount: input.skippedCount,
			reviewCount: input.reviewCount,
			errorCount: input.errorCount,
			checkpointCursor: input.checkpointCursor ?? existing.checkpointCursor,
			summaryJson: JSON.stringify(input.summary ?? {})
		})
		.where(and(eq(syncRuns.id, syncRunId), eq(syncRuns.userId, actor.userId)));

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'sync_run.finish',
		entityType: 'sync_run',
		entityId: syncRunId,
		requestId: actor.requestId,
		after: { status: input.status, recordsRead: input.recordsRead }
	});

	return (await db.select().from(syncRuns).where(eq(syncRuns.id, syncRunId)).limit(1))[0];
}
