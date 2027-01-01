import { and, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import {
	APPLICATION_STATUSES,
	TERMINAL_APPLICATION_STATUSES,
	applicationEvents,
	applications,
	companies,
	contacts,
	interviews,
	jobs,
	offers,
	tasks,
	userPreferences,
	type ActorType,
	type ApplicationStatus
} from '../db/schema';
import { listAuditEntries, writeAuditLog } from '../audit/audit';
import { addDaysToIsoDate, formatDateInZone } from './dates';
import { DomainError } from './errors';

const ALLOWED_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
	saved: ['applied', 'withdrawn', 'closed'],
	applied: ['screening', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn', 'closed'],
	screening: ['assessment', 'interview', 'offer', 'rejected', 'withdrawn', 'closed'],
	assessment: ['interview', 'offer', 'rejected', 'withdrawn', 'closed'],
	interview: ['offer', 'rejected', 'withdrawn', 'closed'],
	offer: ['accepted', 'rejected', 'withdrawn', 'closed'],
	accepted: ['closed'],
	rejected: ['screening', 'interview'], // Only if employer re-opens explicitly with evidence
	withdrawn: [],
	closed: []
};

export interface MarkAppliedInput {
	actuallySubmitted: true;
	appliedDate?: string | null;
	appliedDateUnknown?: boolean;
	applicationUrl?: string | null;
	resumeVersion?: string | null;
	sourceName?: string;
	notes?: string | null;
	followUpDays?: number;
	createNewAttempt?: boolean;
	attemptReason?: string | null;
	expectedVersion?: number;
	idempotencyKey?: string;
}

/**
 * Records that the owner explicitly applied to a role on its official portal.
 * Never auto-submits externally. Atomic transaction handles dedup, version check,
 * event creation, job stage update, follow-up task creation, and audit entry.
 */
export async function markJobAsApplied(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	jobId: string,
	input: MarkAppliedInput
) {
	if (input.actuallySubmitted !== true) {
		throw new DomainError(
			'VALIDATION',
			'Explicit owner confirmation actuallySubmitted=true is required.'
		);
	}

	const prefsRow = (
		await db.select().from(userPreferences).where(eq(userPreferences.userId, actor.userId)).limit(1)
	)[0];
	const tz = prefsRow?.timezone ?? 'Asia/Kolkata';
	const defaultFollowUpDays = input.followUpDays ?? prefsRow?.followUpDays ?? 5;
	const defaultResume = prefsRow?.defaultResumeVersion ?? 'v2026-fullstack-intl';

	const todayLocal = formatDateInZone(new Date(), tz);
	const resolvedAppliedDate = input.appliedDateUnknown ? null : (input.appliedDate ?? todayLocal);

	return db.transaction(async (tx) => {
		const jobRows = await tx
			.select({
				job: jobs,
				companyName: companies.name
			})
			.from(jobs)
			.innerJoin(companies, eq(jobs.companyId, companies.id))
			.where(and(eq(jobs.id, jobId), eq(jobs.userId, actor.userId)))
			.limit(1);

		const hit = jobRows[0];
		if (!hit) {
			throw new DomainError('NOT_FOUND', 'Opportunity not found.');
		}
		if (input.expectedVersion !== undefined && input.expectedVersion !== hit.job.version) {
			throw new DomainError(
				'CONFLICT',
				`Opportunity version conflict: expected ${input.expectedVersion}, actual ${hit.job.version}`
			);
		}

		const existingAttempts = await tx
			.select()
			.from(applications)
			.where(and(eq(applications.userId, actor.userId), eq(applications.jobId, jobId)))
			.orderBy(desc(applications.attemptNumber));

		const currentAttempt = existingAttempts.find((a) => a.isCurrentAttempt);

		if (currentAttempt && !input.createNewAttempt) {
			const existingTask = (
				await tx
					.select()
					.from(tasks)
					.where(
						and(
							eq(tasks.userId, actor.userId),
							eq(tasks.dedupKey, `follow_up:${currentAttempt.id}`)
						)
					)
					.limit(1)
			)[0];

			return {
				alreadyApplied: true,
				jobId,
				applicationId: currentAttempt.id,
				eventId: null as string | null,
				taskId: existingTask?.id ?? null,
				application: currentAttempt
			};
		}

		if (currentAttempt && input.createNewAttempt) {
			if (!input.attemptReason?.trim()) {
				throw new DomainError(
					'VALIDATION',
					'A reason is required when recording a new reapplication attempt.'
				);
			}
			await tx
				.update(applications)
				.set({ isCurrentAttempt: false, updatedAt: new Date().toISOString() })
				.where(eq(applications.id, currentAttempt.id));
		}

		const nowIso = new Date().toISOString();
		const attemptNumber = (existingAttempts[0]?.attemptNumber ?? 0) + 1;
		const applicationId = crypto.randomUUID();
		const eventId = crypto.randomUUID();
		const taskId = crypto.randomUUID();

		await tx.insert(applications).values({
			id: applicationId,
			userId: actor.userId,
			jobId,
			attemptNumber,
			isCurrentAttempt: true,
			attemptReason: input.attemptReason ?? null,
			companyNameSnapshot: hit.companyName,
			roleTitleSnapshot: hit.job.title,
			countrySnapshot: hit.job.country,
			locationSnapshot: hit.job.city,
			workMode: hit.job.workMode,
			jobType: hit.job.employmentType,
			visaSponsorshipText: hit.job.visaEvidence ?? hit.job.visaCategory,
			priorityTier: hit.job.priorityTier,
			status: 'applied',
			sourceName: input.sourceName ?? hit.job.sourceName,
			applicationUrl: input.applicationUrl ?? hit.job.officialUrl,
			appliedDate: resolvedAppliedDate,
			lastContactAt: nowIso,
			resumeVersion: input.resumeVersion ?? defaultResume,
			notes: input.notes ?? null,
			createdAt: nowIso,
			updatedAt: nowIso
		});

		await tx
			.update(jobs)
			.set({
				opportunityStage: 'applied',
				recommendation: 'applied_linked',
				version: hit.job.version + 1,
				updatedAt: nowIso
			})
			.where(and(eq(jobs.id, jobId), eq(jobs.userId, actor.userId)));

		await tx.insert(applicationEvents).values({
			id: eventId,
			userId: actor.userId,
			applicationId,
			eventType: 'submitted',
			happenedAt: resolvedAppliedDate ? `${resolvedAppliedDate}T00:00:00.000Z` : nowIso,
			sourceType: actor.actorType === 'tris' ? 'tris' : 'manual',
			actor: actor.actorType,
			priorStatus: currentAttempt?.status ?? 'saved',
			newStatus: 'applied',
			note:
				input.notes ?? `Recorded confirmed submission for ${hit.companyName} — ${hit.job.title}.`,
			idempotencyKey: input.idempotencyKey ?? null,
			createdAt: nowIso
		});

		const baseDate = resolvedAppliedDate ?? todayLocal;
		const followUpDueDate = addDaysToIsoDate(baseDate, defaultFollowUpDays);
		await tx
			.insert(tasks)
			.values({
				id: taskId,
				userId: actor.userId,
				title: `Follow up: ${hit.companyName} (${hit.job.title})`,
				kind: 'follow_up',
				linkedEntityType: 'application',
				linkedEntityId: applicationId,
				dueDate: followUpDueDate,
				priority: hit.job.priorityTier === 'high' ? 1 : 2,
				reason: `Check response status ${defaultFollowUpDays} days after applying.`,
				estimatedMinutes: 10,
				status: 'open',
				generatedBy: actor.actorType === 'tris' ? 'tris' : 'system',
				sourceEvidence: `Application ${applicationId} recorded on ${baseDate}`,
				dedupKey: `follow_up:${applicationId}`,
				createdAt: nowIso,
				updatedAt: nowIso
			})
			.onConflictDoNothing();

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'job.mark_applied',
			entityType: 'application',
			entityId: applicationId,
			requestId: actor.requestId,
			after: {
				jobId,
				applicationId,
				attemptNumber,
				appliedDate: resolvedAppliedDate,
				followUpDueDate
			}
		});

		const createdApp = (
			await tx.select().from(applications).where(eq(applications.id, applicationId)).limit(1)
		)[0];

		return {
			alreadyApplied: false,
			jobId,
			applicationId,
			eventId,
			taskId,
			application: createdApp
		};
	});
}

export async function createStandaloneApplication(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		companyName: string;
		roleTitle: string;
		country?: string | null;
		location?: string | null;
		workMode?: string;
		status?: ApplicationStatus;
		appliedDate?: string | null;
		applicationUrl?: string | null;
		sourceName?: string;
		resumeVersion?: string | null;
		notes?: string | null;
		legacyId?: string | null;
	}
) {
	const nowIso = new Date().toISOString();
	const id = crypto.randomUUID();
	const status = input.status ?? 'applied';
	await db.transaction(async (tx) => {
		await tx.insert(applications).values({
			id,
			userId: actor.userId,
			jobId: null,
			legacyId: input.legacyId ?? null,
			companyNameSnapshot: input.companyName.trim(),
			roleTitleSnapshot: input.roleTitle.trim(),
			countrySnapshot: input.country ?? null,
			locationSnapshot: input.location ?? null,
			workMode: input.workMode ?? 'unknown',
			status,
			sourceName: input.sourceName ?? 'manual',
			applicationUrl: input.applicationUrl ?? null,
			appliedDate: input.appliedDate ?? null,
			resumeVersion: input.resumeVersion ?? null,
			notes: input.notes ?? null,
			createdAt: nowIso,
			updatedAt: nowIso
		});

		await tx.insert(applicationEvents).values({
			userId: actor.userId,
			applicationId: id,
			eventType: status === 'saved' ? 'saved' : 'submitted',
			happenedAt: input.appliedDate ? `${input.appliedDate}T00:00:00.000Z` : nowIso,
			sourceType: actor.actorType === 'tris' ? 'tris' : 'manual',
			actor: actor.actorType,
			newStatus: status,
			note: input.notes ?? `Recorded ${status} application for ${input.companyName}.`,
			createdAt: nowIso
		});

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'application.create',
			entityType: 'application',
			entityId: id,
			requestId: actor.requestId,
			after: { company: input.companyName, role: input.roleTitle, status }
		});
	});

	return getApplicationDetail(db, actor.userId, id);
}

export async function listApplications(
	db: DbClient,
	userId: string,
	filters: {
		status?: ApplicationStatus | 'all' | 'active';
		q?: string;
		page?: number;
		limit?: number;
	} = {}
) {
	const limit = Math.min(100, Math.max(1, filters.limit ?? 25));
	const page = Math.max(1, filters.page ?? 1);
	const offset = (page - 1) * limit;

	const baseConditions = [eq(applications.userId, userId)];
	if (filters.q && filters.q.trim()) {
		const term = `%${filters.q.trim()}%`;
		baseConditions.push(
			or(
				like(applications.companyNameSnapshot, term),
				like(applications.roleTitleSnapshot, term),
				like(applications.locationSnapshot, term),
				like(applications.notes, term)
			)!
		);
	}

	const countRows = await db
		.select({
			status: applications.status,
			count: sql<number>`count(*)`
		})
		.from(applications)
		.where(and(...baseConditions))
		.groupBy(applications.status);

	const stageCounts: Record<string, number> = { all: 0, active: 0 };
	for (const st of APPLICATION_STATUSES) stageCounts[st] = 0;
	for (const row of countRows) {
		const count = Number(row.count);
		stageCounts[row.status] = count;
		stageCounts.all += count;
		if (
			!TERMINAL_APPLICATION_STATUSES.has(row.status as ApplicationStatus) &&
			row.status !== 'saved'
		) {
			stageCounts.active += count;
		}
	}

	const listConditions = [...baseConditions];
	if (filters.status === 'active') {
		listConditions.push(
			inArray(applications.status, ['applied', 'screening', 'assessment', 'interview', 'offer'])
		);
	} else if (filters.status && filters.status !== 'all') {
		listConditions.push(eq(applications.status, filters.status));
	}

	const rows = await db
		.select()
		.from(applications)
		.where(and(...listConditions))
		.orderBy(desc(applications.appliedDate), desc(applications.updatedAt))
		.limit(limit)
		.offset(offset);

	const appIds = rows.map((r) => r.id);
	const openTasks = appIds.length
		? await db
				.select()
				.from(tasks)
				.where(
					and(
						eq(tasks.userId, userId),
						eq(tasks.linkedEntityType, 'application'),
						inArray(tasks.linkedEntityId, appIds),
						eq(tasks.status, 'open')
					)
				)
		: [];

	const nextTaskByApp = new Map<string, (typeof openTasks)[number]>();
	for (const task of openTasks) {
		if (task.linkedEntityId && !nextTaskByApp.has(task.linkedEntityId)) {
			nextTaskByApp.set(task.linkedEntityId, task);
		}
	}

	const total =
		filters.status === 'active'
			? stageCounts.active
			: filters.status && filters.status !== 'all'
				? (stageCounts[filters.status] ?? 0)
				: stageCounts.all;

	return {
		items: rows.map((r) => ({
			...r,
			nextTask: nextTaskByApp.get(r.id) ?? null
		})),
		pagination: {
			page,
			limit,
			total,
			totalPages: Math.max(1, Math.ceil(total / limit))
		},
		stageCounts
	};
}

export async function getApplicationDetail(db: DbClient, userId: string, applicationId: string) {
	const rows = await db
		.select()
		.from(applications)
		.where(and(eq(applications.id, applicationId), eq(applications.userId, userId)))
		.limit(1);
	const app = rows[0];
	if (!app) return null;

	const [events, appInterviews, appOffers, appTasks, linkedJob, auditEntries] = await Promise.all([
		db
			.select()
			.from(applicationEvents)
			.where(
				and(
					eq(applicationEvents.userId, userId),
					eq(applicationEvents.applicationId, applicationId)
				)
			)
			.orderBy(desc(applicationEvents.happenedAt), desc(applicationEvents.createdAt)),
		db
			.select()
			.from(interviews)
			.where(and(eq(interviews.userId, userId), eq(interviews.applicationId, applicationId)))
			.orderBy(desc(interviews.scheduledAtUtc)),
		db
			.select()
			.from(offers)
			.where(and(eq(offers.userId, userId), eq(offers.applicationId, applicationId)))
			.orderBy(desc(offers.offerDate)),
		db
			.select()
			.from(tasks)
			.where(
				and(
					eq(tasks.userId, userId),
					eq(tasks.linkedEntityType, 'application'),
					eq(tasks.linkedEntityId, applicationId)
				)
			)
			.orderBy(desc(tasks.dueDate)),
		app.jobId
			? db
					.select({
						job: jobs,
						company: companies
					})
					.from(jobs)
					.innerJoin(companies, eq(jobs.companyId, companies.id))
					.where(and(eq(jobs.id, app.jobId), eq(jobs.userId, userId)))
					.limit(1)
			: Promise.resolve([]),
		listAuditEntries(db, userId, { entityType: 'application', entityId: applicationId, limit: 25 })
	]);

	const companyId = linkedJob[0]?.company.id;
	const appContacts = companyId
		? await db
				.select()
				.from(contacts)
				.where(and(eq(contacts.userId, userId), eq(contacts.companyId, companyId)))
		: [];

	return {
		application: app,
		job: linkedJob[0]?.job ?? null,
		company: linkedJob[0]?.company ?? null,
		events,
		interviews: appInterviews,
		offers: appOffers,
		tasks: appTasks,
		contacts: appContacts,
		auditEntries
	};
}

export async function updateApplicationStatus(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	applicationId: string,
	input: {
		status: ApplicationStatus;
		observedAt?: string;
		evidence: string;
		note?: string | null;
		sourceMessageId?: string | null;
		expectedVersion?: number;
	}
) {
	const existing = (
		await db
			.select()
			.from(applications)
			.where(and(eq(applications.id, applicationId), eq(applications.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!existing) throw new DomainError('NOT_FOUND', 'Application not found.');
	if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
		throw new DomainError(
			'CONFLICT',
			`Application version conflict: expected ${input.expectedVersion}, actual ${existing.version}`
		);
	}

	const currentStatus = existing.status as ApplicationStatus;
	if (currentStatus !== input.status) {
		const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];
		if (!allowed.includes(input.status)) {
			throw new DomainError(
				'VALIDATION',
				`Invalid status transition from "${currentStatus}" to "${input.status}".`
			);
		}
	}

	const nowIso = new Date().toISOString();
	const observedIso = input.observedAt || nowIso;

	// Meaningful employer response stages (excludes saved, applied, receipt acknowledgment)
	const meaningfulResponseStatuses = new Set<ApplicationStatus>([
		'screening',
		'assessment',
		'interview',
		'offer',
		'accepted',
		'rejected'
	]);
	const nextFirstResponse =
		!existing.firstResponseAt && meaningfulResponseStatuses.has(input.status)
			? observedIso
			: existing.firstResponseAt;

	await db.transaction(async (tx) => {
		await tx
			.update(applications)
			.set({
				status: input.status,
				firstResponseAt: nextFirstResponse,
				lastContactAt: observedIso,
				version: existing.version + 1,
				updatedAt: nowIso
			})
			.where(and(eq(applications.id, applicationId), eq(applications.userId, actor.userId)));

		await tx
			.insert(applicationEvents)
			.values({
				userId: actor.userId,
				applicationId,
				eventType: `status_${input.status}`,
				happenedAt: observedIso,
				sourceMessageId: input.sourceMessageId ?? null,
				sourceType: input.sourceMessageId
					? 'email'
					: actor.actorType === 'tris'
						? 'tris'
						: 'manual',
				actor: actor.actorType,
				priorStatus: currentStatus,
				newStatus: input.status,
				note: input.note ?? input.evidence,
				metadataJson: JSON.stringify({ evidence: input.evidence }),
				createdAt: nowIso
			})
			.onConflictDoNothing();

		// Reaching a terminal stage automatically suppresses open follow-up tasks without deleting history
		if (TERMINAL_APPLICATION_STATUSES.has(input.status)) {
			await tx
				.update(tasks)
				.set({
					status: 'dismissed',
					version: sql`${tasks.version} + 1`,
					updatedAt: nowIso
				})
				.where(
					and(
						eq(tasks.userId, actor.userId),
						eq(tasks.linkedEntityType, 'application'),
						eq(tasks.linkedEntityId, applicationId),
						eq(tasks.kind, 'follow_up'),
						inArray(tasks.status, ['open', 'snoozed'])
					)
				);
		}

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'application.status_update',
			entityType: 'application',
			entityId: applicationId,
			requestId: actor.requestId,
			before: { status: currentStatus, version: existing.version },
			after: { status: input.status, version: existing.version + 1, evidence: input.evidence }
		});
	});

	return getApplicationDetail(db, actor.userId, applicationId);
}

export async function addApplicationEvent(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	applicationId: string,
	input: {
		eventType: string;
		happenedAt?: string;
		sourceType?: 'manual' | 'email' | 'tris' | 'import';
		sourceMessageId?: string | null;
		note: string;
		metadata?: Record<string, unknown>;
	}
) {
	const existing = (
		await db
			.select()
			.from(applications)
			.where(and(eq(applications.id, applicationId), eq(applications.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!existing) throw new DomainError('NOT_FOUND', 'Application not found.');

	const nowIso = new Date().toISOString();
	const happenedAt = input.happenedAt || nowIso;

	if (input.sourceMessageId) {
		const dup = await db
			.select()
			.from(applicationEvents)
			.where(
				and(
					eq(applicationEvents.userId, actor.userId),
					eq(applicationEvents.sourceMessageId, input.sourceMessageId)
				)
			)
			.limit(1);
		if (dup[0]) return dup[0];
	}

	const eventId = crypto.randomUUID();
	await db.transaction(async (tx) => {
		await tx.insert(applicationEvents).values({
			id: eventId,
			userId: actor.userId,
			applicationId,
			eventType: input.eventType,
			happenedAt,
			sourceMessageId: input.sourceMessageId ?? null,
			sourceType: input.sourceType ?? 'manual',
			actor: actor.actorType,
			note: input.note,
			metadataJson: JSON.stringify(input.metadata ?? {}),
			createdAt: nowIso
		});

		await tx
			.update(applications)
			.set({
				lastContactAt: happenedAt,
				updatedAt: nowIso
			})
			.where(and(eq(applications.id, applicationId), eq(applications.userId, actor.userId)));

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'application.event_add',
			entityType: 'application',
			entityId: applicationId,
			requestId: actor.requestId,
			after: { eventType: input.eventType, eventId }
		});
	});

	const created = await db
		.select()
		.from(applicationEvents)
		.where(eq(applicationEvents.id, eventId))
		.limit(1);
	return created[0];
}

export async function updateApplicationNotes(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	applicationId: string,
	input: { notes: string | null; expectedVersion?: number }
) {
	const existing = (
		await db
			.select()
			.from(applications)
			.where(and(eq(applications.id, applicationId), eq(applications.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!existing) throw new DomainError('NOT_FOUND', 'Application not found.');
	if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
		throw new DomainError(
			'CONFLICT',
			`Application version conflict: expected ${input.expectedVersion}, actual ${existing.version}`
		);
	}

	const nowIso = new Date().toISOString();
	await db.transaction(async (tx) => {
		await tx
			.update(applications)
			.set({
				notes: input.notes,
				version: existing.version + 1,
				updatedAt: nowIso
			})
			.where(and(eq(applications.id, applicationId), eq(applications.userId, actor.userId)));

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'application.notes_update',
			entityType: 'application',
			entityId: applicationId,
			requestId: actor.requestId,
			before: { version: existing.version },
			after: { version: existing.version + 1 }
		});
	});

	return getApplicationDetail(db, actor.userId, applicationId);
}
