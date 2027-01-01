import { and, asc, desc, eq, inArray, lte } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import {
	companies,
	dailyPlans,
	interviews,
	jobs,
	tasks,
	userPreferences,
	type ActorType,
	type TaskStatus
} from '../db/schema';
import { writeAuditLog } from '../audit/audit';
import { addDaysToIsoDate, formatDateInZone } from './dates';
import { DomainError } from './errors';

export async function listTasks(
	db: DbClient,
	userId: string,
	filters: { status?: TaskStatus | 'all'; dueBefore?: string; limit?: number } = {}
) {
	const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
	const conditions = [eq(tasks.userId, userId)];
	if (filters.status && filters.status !== 'all') {
		conditions.push(eq(tasks.status, filters.status));
	}
	if (filters.dueBefore) {
		conditions.push(lte(tasks.dueDate, filters.dueBefore));
	}

	return db
		.select()
		.from(tasks)
		.where(and(...conditions))
		.orderBy(asc(tasks.status), asc(tasks.priority), asc(tasks.dueDate), desc(tasks.createdAt))
		.limit(limit);
}

export async function createTask(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		title: string;
		kind?: string;
		linkedEntityType?: string | null;
		linkedEntityId?: string | null;
		dueDate?: string | null;
		priority?: number;
		reason: string;
		estimatedMinutes?: number;
		sourceEvidence?: string | null;
		dedupKey?: string | null;
	}
) {
	if (input.dedupKey) {
		const existing = (
			await db
				.select()
				.from(tasks)
				.where(and(eq(tasks.userId, actor.userId), eq(tasks.dedupKey, input.dedupKey)))
				.limit(1)
		)[0];
		if (existing) return existing;
	}

	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	await db.insert(tasks).values({
		id,
		userId: actor.userId,
		title: input.title.trim(),
		kind: input.kind ?? 'custom',
		linkedEntityType: input.linkedEntityType ?? null,
		linkedEntityId: input.linkedEntityId ?? null,
		dueDate: input.dueDate ?? null,
		priority: input.priority ?? 2,
		reason: input.reason.trim(),
		estimatedMinutes: input.estimatedMinutes ?? 15,
		status: 'open',
		generatedBy: actor.actorType,
		sourceEvidence: input.sourceEvidence ?? null,
		dedupKey: input.dedupKey ?? null,
		createdAt: nowIso,
		updatedAt: nowIso
	});

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'task.create',
		entityType: 'task',
		entityId: id,
		requestId: actor.requestId,
		after: { title: input.title, dueDate: input.dueDate ?? null }
	});

	return (await db.select().from(tasks).where(eq(tasks.id, id)).limit(1))[0];
}

export async function updateTask(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	taskId: string,
	patch: {
		status?: TaskStatus;
		snoozedUntilDate?: string | null;
		dueDate?: string | null;
		title?: string;
		reason?: string;
		estimatedMinutes?: number;
		expectedVersion?: number;
	}
) {
	const existing = (
		await db
			.select()
			.from(tasks)
			.where(and(eq(tasks.id, taskId), eq(tasks.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!existing) throw new DomainError('NOT_FOUND', 'Task not found.');
	if (patch.expectedVersion !== undefined && patch.expectedVersion !== existing.version) {
		throw new DomainError('CONFLICT', 'Task version conflict.');
	}

	// Only owner or confirmed event may complete a task
	if (patch.status === 'done' && actor.actorType === 'tris') {
		throw new DomainError(
			'FORBIDDEN',
			'Assistant integrations cannot mark tasks complete without owner action.'
		);
	}

	const nowIso = new Date().toISOString();
	const nextStatus = patch.status ?? existing.status;
	const nextDueDate =
		nextStatus === 'snoozed' && patch.snoozedUntilDate
			? patch.snoozedUntilDate
			: (patch.dueDate ?? existing.dueDate);

	await db
		.update(tasks)
		.set({
			status: nextStatus,
			completedAt: nextStatus === 'done' ? (existing.completedAt ?? nowIso) : null,
			snoozedUntilDate:
				nextStatus === 'snoozed' ? (patch.snoozedUntilDate ?? existing.snoozedUntilDate) : null,
			dueDate: nextDueDate,
			title: patch.title?.trim() ?? existing.title,
			reason: patch.reason?.trim() ?? existing.reason,
			estimatedMinutes: patch.estimatedMinutes ?? existing.estimatedMinutes,
			version: existing.version + 1,
			updatedAt: nowIso
		})
		.where(and(eq(tasks.id, taskId), eq(tasks.userId, actor.userId)));

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'task.update',
		entityType: 'task',
		entityId: taskId,
		requestId: actor.requestId,
		before: { status: existing.status, version: existing.version },
		after: { status: nextStatus, version: existing.version + 1 }
	});

	return (await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1))[0];
}

export async function upsertDailyPlan(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		planDate: string;
		objective: string;
		taskIds: string[];
		rationale: string;
		reflectionNotes?: string | null;
	}
) {
	const existing = (
		await db
			.select()
			.from(dailyPlans)
			.where(and(eq(dailyPlans.userId, actor.userId), eq(dailyPlans.planDate, input.planDate)))
			.limit(1)
	)[0];

	const nowIso = new Date().toISOString();
	if (existing) {
		await db
			.update(dailyPlans)
			.set({
				objective: input.objective.trim(),
				taskIdsJson: JSON.stringify(input.taskIds),
				rationale: input.rationale.trim(),
				authoredBy: actor.actorType,
				reflectionNotes:
					input.reflectionNotes !== undefined ? input.reflectionNotes : existing.reflectionNotes,
				version: existing.version + 1,
				updatedAt: nowIso
			})
			.where(and(eq(dailyPlans.id, existing.id), eq(dailyPlans.userId, actor.userId)));

		await writeAuditLog(db, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'daily_plan.upsert',
			entityType: 'daily_plan',
			entityId: existing.id,
			requestId: actor.requestId,
			after: { planDate: input.planDate, taskCount: input.taskIds.length }
		});
		return (await db.select().from(dailyPlans).where(eq(dailyPlans.id, existing.id)).limit(1))[0];
	}

	const id = crypto.randomUUID();
	await db.insert(dailyPlans).values({
		id,
		userId: actor.userId,
		planDate: input.planDate,
		objective: input.objective.trim(),
		taskIdsJson: JSON.stringify(input.taskIds),
		rationale: input.rationale.trim(),
		authoredBy: actor.actorType,
		reflectionNotes: input.reflectionNotes ?? null,
		createdAt: nowIso,
		updatedAt: nowIso
	});

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'daily_plan.create',
		entityType: 'daily_plan',
		entityId: id,
		requestId: actor.requestId,
		after: { planDate: input.planDate, taskCount: input.taskIds.length }
	});
	return (await db.select().from(dailyPlans).where(eq(dailyPlans.id, id)).limit(1))[0];
}

/**
 * Generates or retrieves today's focused 2-3 action plan grounded in live database state:
 * upcoming interviews -> due follow-ups -> top ready opportunities -> configured practice.
 */
export async function ensureDeterministicDailyPlan(db: DbClient, userId: string) {
	const prefs = (
		await db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1)
	)[0];
	const tz = prefs?.timezone ?? 'Asia/Kolkata';
	const today = formatDateInZone(new Date(), tz);
	const tomorrow = addDaysToIsoDate(today, 1);

	const existingPlan = (
		await db
			.select()
			.from(dailyPlans)
			.where(and(eq(dailyPlans.userId, userId), eq(dailyPlans.planDate, today)))
			.limit(1)
	)[0];

	if (existingPlan) {
		const taskIds = JSON.parse(existingPlan.taskIdsJson) as string[];
		const planTasks = taskIds.length
			? await db
					.select()
					.from(tasks)
					.where(and(eq(tasks.userId, userId), inArray(tasks.id, taskIds)))
			: [];
		return { plan: existingPlan, tasks: planTasks };
	}

	const systemActor = {
		userId,
		actorType: 'system' as const,
		actorId: 'daily_planner',
		requestId: crypto.randomUUID()
	};

	const chosenTaskIds: string[] = [];
	const [dueFollowUps, upcomingInterviews, topReadyRoles] = await Promise.all([
		db
			.select()
			.from(tasks)
			.where(and(eq(tasks.userId, userId), eq(tasks.status, 'open'), lte(tasks.dueDate, today)))
			.orderBy(asc(tasks.priority), asc(tasks.dueDate))
			.limit(2),
		db
			.select()
			.from(interviews)
			.where(and(eq(interviews.userId, userId), eq(interviews.status, 'scheduled')))
			.orderBy(asc(interviews.scheduledAtUtc))
			.limit(1),
		db
			.select({
				job: jobs,
				companyName: companies.name
			})
			.from(jobs)
			.innerJoin(companies, eq(jobs.companyId, companies.id))
			.where(
				and(
					eq(jobs.userId, userId),
					eq(jobs.opportunityStage, 'ready'),
					inArray(jobs.recommendation, ['apply_first', 'apply_next'])
				)
			)
			.orderBy(desc(jobs.priorityScore))
			.limit(2)
	]);

	for (const t of dueFollowUps) {
		chosenTaskIds.push(t.id);
	}

	if (upcomingInterviews[0] && chosenTaskIds.length < 3) {
		const prepTask = (
			await db
				.select()
				.from(tasks)
				.where(
					and(
						eq(tasks.userId, userId),
						eq(tasks.linkedEntityType, 'interview'),
						eq(tasks.linkedEntityId, upcomingInterviews[0].id),
						eq(tasks.status, 'open')
					)
				)
				.limit(1)
		)[0];
		if (prepTask && !chosenTaskIds.includes(prepTask.id)) {
			chosenTaskIds.unshift(prepTask.id);
		}
	}

	for (const role of topReadyRoles) {
		if (chosenTaskIds.length >= 3) break;
		const created = await createTask(db, systemActor, {
			title: `Apply: ${role.companyName} — ${role.job.title}`,
			kind: 'apply',
			linkedEntityType: 'job',
			linkedEntityId: role.job.id,
			dueDate: today,
			priority: 1,
			reason: `Score ${role.job.priorityScore}/100 (${role.job.recommendation.replace(/_/g, ' ')}) in ${role.job.country}.`,
			estimatedMinutes: 20,
			sourceEvidence: role.job.officialUrl,
			dedupKey: `apply:${role.job.id}:${today}`
		});
		if (created && !chosenTaskIds.includes(created.id)) {
			chosenTaskIds.push(created.id);
		}
	}

	if (chosenTaskIds.length < 3) {
		const practice = await createTask(db, systemActor, {
			title: 'Practice: TypeScript API & PostgreSQL query tuning',
			kind: 'practice',
			dueDate: today,
			priority: 2,
			reason: 'Focused 20-minute systems drill to sharpen international backend interviews.',
			estimatedMinutes: 20,
			dedupKey: `practice:${today}`
		});
		if (practice && !chosenTaskIds.includes(practice.id)) {
			chosenTaskIds.push(practice.id);
		}
	}

	const finalIds = chosenTaskIds.slice(0, 3);
	const planTasks = finalIds.length
		? await db
				.select()
				.from(tasks)
				.where(and(eq(tasks.userId, userId), inArray(tasks.id, finalIds)))
		: [];

	const objective =
		finalIds.length > 0
			? `${finalIds.length} focused move${finalIds.length === 1 ? '' : 's'} queued for ${today} (~${planTasks.reduce((s, t) => s + t.estimatedMinutes, 0)} min).`
			: `No urgent actions due before ${tomorrow}. Add or verify new leads in Opportunities.`;

	const plan = await upsertDailyPlan(db, systemActor, {
		planDate: today,
		objective,
		taskIds: finalIds,
		rationale:
			'Derived deterministically from open follow-ups, scheduled interviews, and highest-scoring Ready opportunities.'
	});

	return { plan, tasks: planTasks };
}
