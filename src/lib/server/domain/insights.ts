import { and, desc, eq } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import {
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

export async function getInsightsDashboard(db: DbClient, userId: string) {
	const prefs = await getUserPreferences(db, userId);
	const tz = prefs.timezone;
	const today = formatDateInZone(new Date(), tz);
	const { weekStart } = getIsoWeekBounds(today);

	const [allApps, allJobs, evidenceItems, research, syncs, reviews, strategies] = await Promise.all(
		[
			db.select().from(applications).where(eq(applications.userId, userId)),
			db.select().from(jobs).where(eq(jobs.userId, userId)),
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
			db.select().from(searchStrategy).where(eq(searchStrategy.userId, userId))
		]
	);

	// Exclude `saved` from submitted cohort denominator
	const submittedApps = allApps.filter((a) => a.status !== 'saved');
	const submittedCount = submittedApps.length;
	const missingAppliedDateCount = submittedApps.filter((a) => !a.appliedDate).length;

	const progressedStatuses = new Set(['screening', 'assessment', 'interview', 'offer', 'accepted']);
	const meaningfulReplyCount = submittedApps.filter(
		(a) => Boolean(a.firstResponseAt) || progressedStatuses.has(a.status) || a.status === 'rejected'
	).length;
	const interviewPlusCount = submittedApps.filter((a) =>
		['interview', 'offer', 'accepted'].includes(a.status)
	).length;
	const offerCount = submittedApps.filter((a) => ['offer', 'accepted'].includes(a.status)).length;

	const funnel = [
		{
			stage: 'Verified Opportunities',
			count: allJobs.filter((j) => j.opportunityStage !== 'archived').length
		},
		{ stage: 'Submitted Applications', count: submittedCount },
		{ stage: 'Meaningful Response', count: meaningfulReplyCount },
		{ stage: 'Interview Stage', count: interviewPlusCount },
		{ stage: 'Offer / Accepted', count: offerCount }
	];

	// 8-week trend with true ISO week bounds
	const weeklyTrend: Array<{ weekStart: string; count: number }> = [];
	for (let w = 7; w >= 0; w -= 1) {
		const wStart = addDaysToIsoDate(weekStart, -w * 7);
		const wEnd = addDaysToIsoDate(wStart, 6);
		weeklyTrend.push({
			weekStart: wStart,
			count: submittedApps.filter(
				(a) => a.appliedDate && a.appliedDate >= wStart && a.appliedDate <= wEnd
			).length
		});
	}

	const byCountryMap = new Map<
		string,
		{ country: string; jobs: number; apps: number; explicitSponsor: number }
	>();
	for (const j of allJobs) {
		const key = j.country || 'UNKNOWN';
		const entry = byCountryMap.get(key) ?? { country: key, jobs: 0, apps: 0, explicitSponsor: 0 };
		entry.jobs += 1;
		if (j.visaCategory === 'explicit_role_sponsor') entry.explicitSponsor += 1;
		byCountryMap.set(key, entry);
	}
	for (const a of submittedApps) {
		const key = a.countrySnapshot || 'UNKNOWN';
		const entry = byCountryMap.get(key) ?? { country: key, jobs: 0, apps: 0, explicitSponsor: 0 };
		entry.apps += 1;
		byCountryMap.set(key, entry);
	}

	return {
		cohortSummary: {
			submittedCount,
			savedExcludedCount: allApps.length - submittedCount,
			missingAppliedDateCount,
			meaningfulReplyCount,
			responseRatePct:
				submittedCount > 0 ? Math.round((meaningfulReplyCount / submittedCount) * 1000) / 10 : 0,
			interviewRatePct:
				submittedCount > 0 ? Math.round((interviewPlusCount / submittedCount) * 1000) / 10 : 0
		},
		funnel,
		weeklyTrend,
		countryBreakdown: [...byCountryMap.values()].sort(
			(a, b) => b.jobs + b.apps - (a.jobs + a.apps)
		),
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

		await writeAuditLog(tx as unknown as DbClient, {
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
