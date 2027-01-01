import { and, asc, eq, gte } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import {
	applicationEvents,
	applications,
	interviews,
	tasks,
	userPreferences,
	type ActorType
} from '../db/schema';
import { writeAuditLog } from '../audit/audit';
import { DEFAULT_TIMEZONE, formatDateInZone, localDateTimeToUtcIso } from './dates';
import { DomainError } from './errors';

export async function createInterview(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	applicationId: string,
	input: {
		roundLabel: string;
		scheduledDate: string;
		scheduledTime: string;
		originalTimezone: string;
		durationMinutes?: number;
		format?: 'video' | 'phone' | 'onsite' | 'take_home' | 'async';
		interviewerName?: string | null;
		interviewerRole?: string | null;
		meetingUrl?: string | null;
		prepNotes?: string | null;
	}
) {
	const app = (
		await db
			.select()
			.from(applications)
			.where(and(eq(applications.id, applicationId), eq(applications.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!app) throw new DomainError('NOT_FOUND', 'Application not found.');

	let scheduledAtUtc: string;
	try {
		scheduledAtUtc = localDateTimeToUtcIso(
			input.scheduledDate,
			input.scheduledTime,
			input.originalTimezone
		);
	} catch (err) {
		throw new DomainError(
			'VALIDATION',
			err instanceof Error ? err.message : 'Invalid interview date/time or timezone.'
		);
	}

	const prefsRow = (
		await db.select().from(userPreferences).where(eq(userPreferences.userId, actor.userId)).limit(1)
	)[0];
	const userTimezone = prefsRow?.timezone ?? DEFAULT_TIMEZONE;

	const durationMs = (input.durationMinutes ?? 45) * 60_000;
	const endAtUtc = new Date(new Date(scheduledAtUtc).getTime() + durationMs).toISOString();
	const nowIso = new Date().toISOString();
	const interviewId = crypto.randomUUID();

	await db.transaction(async (tx) => {
		await tx.insert(interviews).values({
			id: interviewId,
			userId: actor.userId,
			applicationId,
			roundLabel: input.roundLabel.trim(),
			scheduledAtUtc,
			endAtUtc,
			originalTimezone: input.originalTimezone,
			originalDateTimeText: `${input.scheduledDate} ${input.scheduledTime} ${input.originalTimezone}`,
			format: input.format ?? 'video',
			status: 'scheduled',
			interviewerName: input.interviewerName ?? null,
			interviewerRole: input.interviewerRole ?? null,
			meetingUrl: input.meetingUrl ?? null,
			prepNotes: input.prepNotes ?? null,
			createdAt: nowIso,
			updatedAt: nowIso
		});

		// Advance application to interview stage if earlier in pipeline
		const advanceable = new Set(['saved', 'applied', 'screening', 'assessment']);
		const nextStatus = advanceable.has(app.status) ? 'interview' : app.status;
		await tx
			.update(applications)
			.set({
				status: nextStatus,
				firstResponseAt: app.firstResponseAt ?? nowIso,
				lastContactAt: nowIso,
				version: app.version + 1,
				updatedAt: nowIso
			})
			.where(and(eq(applications.id, applicationId), eq(applications.userId, actor.userId)));

		await tx.insert(applicationEvents).values({
			userId: actor.userId,
			applicationId,
			eventType: 'interview_scheduled',
			happenedAt: nowIso,
			sourceType: actor.actorType === 'tris' ? 'tris' : 'manual',
			actor: actor.actorType,
			priorStatus: app.status,
			newStatus: nextStatus,
			note: `Scheduled ${input.roundLabel} (${input.scheduledDate} ${input.scheduledTime} ${input.originalTimezone}).`,
			createdAt: nowIso
		});

		const prepDueDate = formatDateInZone(scheduledAtUtc, userTimezone);
		await tx
			.insert(tasks)
			.values({
				userId: actor.userId,
				title: `Prepare: ${app.companyNameSnapshot} — ${input.roundLabel}`,
				kind: 'interview_prep',
				linkedEntityType: 'interview',
				linkedEntityId: interviewId,
				dueDate: prepDueDate,
				dueAtUtc: scheduledAtUtc,
				priority: 1,
				reason: `Upcoming ${input.roundLabel} for ${app.roleTitleSnapshot}.`,
				estimatedMinutes: 30,
				status: 'open',
				generatedBy: 'system',
				dedupKey: `interview_prep:${interviewId}`,
				createdAt: nowIso,
				updatedAt: nowIso
			})
			.onConflictDoNothing();

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'interview.create',
			entityType: 'interview',
			entityId: interviewId,
			requestId: actor.requestId,
			after: { applicationId, roundLabel: input.roundLabel, scheduledAtUtc }
		});
	});

	const created = await db.select().from(interviews).where(eq(interviews.id, interviewId)).limit(1);
	return created[0];
}

export async function updateInterview(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	interviewId: string,
	patch: {
		status?: 'scheduled' | 'completed' | 'cancelled' | 'rescheduled' | 'no_show';
		feedbackNotes?: string | null;
		resultDate?: string | null;
		nextStep?: string | null;
		prepNotes?: string | null;
		expectedVersion?: number;
	}
) {
	const existing = (
		await db
			.select()
			.from(interviews)
			.where(and(eq(interviews.id, interviewId), eq(interviews.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!existing) throw new DomainError('NOT_FOUND', 'Interview not found.');
	if (patch.expectedVersion !== undefined && patch.expectedVersion !== existing.version) {
		throw new DomainError('CONFLICT', 'Interview version conflict.');
	}

	const nowIso = new Date().toISOString();
	await db.transaction(async (tx) => {
		await tx
			.update(interviews)
			.set({
				status: patch.status ?? existing.status,
				feedbackNotes:
					patch.feedbackNotes !== undefined ? patch.feedbackNotes : existing.feedbackNotes,
				resultDate: patch.resultDate !== undefined ? patch.resultDate : existing.resultDate,
				nextStep: patch.nextStep !== undefined ? patch.nextStep : existing.nextStep,
				prepNotes: patch.prepNotes !== undefined ? patch.prepNotes : existing.prepNotes,
				version: existing.version + 1,
				updatedAt: nowIso
			})
			.where(and(eq(interviews.id, interviewId), eq(interviews.userId, actor.userId)));

		if (patch.status === 'completed' || patch.status === 'cancelled') {
			await tx
				.update(tasks)
				.set({ status: patch.status === 'completed' ? 'done' : 'dismissed', updatedAt: nowIso })
				.where(
					and(
						eq(tasks.userId, actor.userId),
						eq(tasks.linkedEntityType, 'interview'),
						eq(tasks.linkedEntityId, interviewId),
						eq(tasks.status, 'open')
					)
				);
		}

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'interview.update',
			entityType: 'interview',
			entityId: interviewId,
			requestId: actor.requestId,
			before: { status: existing.status, version: existing.version },
			after: { status: patch.status ?? existing.status, version: existing.version + 1 }
		});
	});

	const updated = await db.select().from(interviews).where(eq(interviews.id, interviewId)).limit(1);
	return updated[0];
}

export async function listUpcomingCalendarEntries(db: DbClient, userId: string) {
	const [interviewRows, taskRows] = await Promise.all([
		db
			.select({
				interview: interviews,
				application: applications
			})
			.from(interviews)
			.innerJoin(applications, eq(interviews.applicationId, applications.id))
			.where(eq(interviews.userId, userId))
			.orderBy(asc(interviews.scheduledAtUtc)),
		db
			.select()
			.from(tasks)
			.where(
				and(eq(tasks.userId, userId), eq(tasks.status, 'open'), gte(tasks.dueDate, '1970-01-01'))
			)
			.orderBy(asc(tasks.dueDate))
	]);

	return {
		interviews: interviewRows.map((r) => ({
			...r.interview,
			companyName: r.application.companyNameSnapshot,
			roleTitle: r.application.roleTitleSnapshot
		})),
		tasks: taskRows
	};
}
