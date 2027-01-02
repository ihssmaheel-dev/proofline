import { and, asc, desc, eq, inArray, lte } from 'drizzle-orm';
import type { DbClient, DbExecutor } from '../db/client';
import {
	applications,
	companies,
	contacts,
	dailyPlans,
	interviews,
	jobs,
	prepAssignments,
	prepItems,
	tasks,
	userPreferences,
	type ActorType,
	type TaskStatus
} from '../db/schema';
import {
	findIdempotencyRecord,
	hashRequestPayload,
	saveIdempotencyRecord,
	writeAuditLog
} from '../audit/audit';
import { addDaysToIsoDate, formatDateInZone } from './dates';
import { DomainError } from './errors';

type DbLike = DbExecutor;

async function verifyLinkedEntityOwnership(
	db: DbLike,
	userId: string,
	linkedEntityType: string | null | undefined,
	linkedEntityId: string | null | undefined
): Promise<void> {
	if (!linkedEntityType && !linkedEntityId) return;
	if (!linkedEntityType || !linkedEntityId) {
		throw new DomainError(
			'VALIDATION',
			'Both linkedEntityType and linkedEntityId must be supplied together.'
		);
	}

	let found = false;
	if (linkedEntityType === 'job') {
		found = Boolean(
			(
				await db
					.select({ id: jobs.id })
					.from(jobs)
					.where(and(eq(jobs.id, linkedEntityId), eq(jobs.userId, userId)))
					.limit(1)
			)[0]
		);
	} else if (linkedEntityType === 'application') {
		found = Boolean(
			(
				await db
					.select({ id: applications.id })
					.from(applications)
					.where(and(eq(applications.id, linkedEntityId), eq(applications.userId, userId)))
					.limit(1)
			)[0]
		);
	} else if (linkedEntityType === 'contact') {
		found = Boolean(
			(
				await db
					.select({ id: contacts.id })
					.from(contacts)
					.where(and(eq(contacts.id, linkedEntityId), eq(contacts.userId, userId)))
					.limit(1)
			)[0]
		);
	} else if (linkedEntityType === 'interview') {
		found = Boolean(
			(
				await db
					.select({ id: interviews.id })
					.from(interviews)
					.where(and(eq(interviews.id, linkedEntityId), eq(interviews.userId, userId)))
					.limit(1)
			)[0]
		);
	} else if (linkedEntityType === 'prep_item') {
		found = Boolean(
			(
				await db
					.select({ id: prepItems.id })
					.from(prepItems)
					.where(and(eq(prepItems.id, linkedEntityId), eq(prepItems.userId, userId)))
					.limit(1)
			)[0]
		);
	} else if (linkedEntityType === 'prep_assignment') {
		found = Boolean(
			(
				await db
					.select({ id: prepAssignments.id })
					.from(prepAssignments)
					.where(and(eq(prepAssignments.id, linkedEntityId), eq(prepAssignments.userId, userId)))
					.limit(1)
			)[0]
		);
	}

	if (!found) {
		throw new DomainError(
			'NOT_FOUND',
			`Linked ${linkedEntityType} record not found for this workspace owner.`
		);
	}
}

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
		operationId?: string;
	}
) {
	const requestHash = input.operationId
		? hashRequestPayload({
				title: input.title.trim(),
				kind: input.kind ?? 'custom',
				linkedEntityType: input.linkedEntityType ?? null,
				linkedEntityId: input.linkedEntityId ?? null,
				dueDate: input.dueDate ?? null,
				priority: input.priority ?? 2,
				reason: input.reason.trim(),
				estimatedMinutes: input.estimatedMinutes ?? 15,
				dedupKey: input.dedupKey ?? null
			})
		: null;

	if (input.operationId && requestHash) {
		const existingOp = await findIdempotencyRecord(
			db,
			actor.userId,
			'task:create',
			input.operationId
		);
		if (existingOp) {
			if (existingOp.requestHash !== requestHash) {
				throw new DomainError('CONFLICT', 'operationId reused with a different task payload.');
			}
			return JSON.parse(existingOp.responseBodyJson) as typeof tasks.$inferSelect;
		}
	}

	await verifyLinkedEntityOwnership(db, actor.userId, input.linkedEntityType, input.linkedEntityId);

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
	const inserted = await db
		.insert(tasks)
		.values({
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
		})
		.onConflictDoNothing()
		.returning();

	const created = inserted[0];
	if (!created) {
		if (input.dedupKey) {
			const winner = (
				await db
					.select()
					.from(tasks)
					.where(and(eq(tasks.userId, actor.userId), eq(tasks.dedupKey, input.dedupKey)))
					.limit(1)
			)[0];
			if (winner) return winner;
		}
		throw new DomainError('CONFLICT', 'Task could not be created due to a uniqueness conflict.');
	}

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'task.create',
		entityType: 'task',
		entityId: created.id,
		requestId: actor.requestId,
		after: { title: created.title, dueDate: created.dueDate }
	});

	if (input.operationId && requestHash) {
		await saveIdempotencyRecord(db, {
			userId: actor.userId,
			routeKey: 'task:create',
			idempotencyKey: input.operationId,
			requestHash,
			responseStatus: 201,
			responseBody: created
		});
	}

	return created;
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
		expectedVersion?: number;
		operationId?: string;
	}
) {
	const requestHash = input.operationId
		? hashRequestPayload({
				planDate: input.planDate,
				objective: input.objective.trim(),
				taskIds: [...new Set(input.taskIds)],
				rationale: input.rationale.trim(),
				reflectionNotes: input.reflectionNotes,
				expectedVersion: input.expectedVersion
			})
		: null;

	if (input.operationId && requestHash) {
		const existingOp = await findIdempotencyRecord(
			db,
			actor.userId,
			'daily_plan:upsert',
			input.operationId
		);
		if (existingOp) {
			if (existingOp.requestHash !== requestHash) {
				throw new DomainError(
					'CONFLICT',
					'operationId reused with a different daily plan payload.'
				);
			}
			return JSON.parse(existingOp.responseBodyJson) as typeof dailyPlans.$inferSelect;
		}
	}

	// Validate every referenced task ID belongs to the authenticated workspace owner
	const requestedIds = [...new Set(input.taskIds)];
	if (requestedIds.length > 0) {
		const ownedTasks = await db
			.select({ id: tasks.id })
			.from(tasks)
			.where(and(eq(tasks.userId, actor.userId), inArray(tasks.id, requestedIds)));
		if (ownedTasks.length !== requestedIds.length) {
			throw new DomainError(
				'FORBIDDEN',
				'One or more referenced task IDs do not exist or do not belong to the workspace owner.'
			);
		}
	}

	const existing = (
		await db
			.select()
			.from(dailyPlans)
			.where(and(eq(dailyPlans.userId, actor.userId), eq(dailyPlans.planDate, input.planDate)))
			.limit(1)
	)[0];

	const nowIso = new Date().toISOString();
	if (existing) {
		if (input.expectedVersion === undefined || input.expectedVersion !== existing.version) {
			throw new DomainError(
				'CONFLICT',
				`Daily plan version conflict (expected ${existing.version}).`
			);
		}

		// Preserve existing completed tasks and owner-authored tasks already on this plan
		const existingTaskIds = (JSON.parse(existing.taskIdsJson) as string[]) ?? [];
		const mergedIds = [...requestedIds];
		if (existingTaskIds.length > 0) {
			const priorTasks = await db
				.select()
				.from(tasks)
				.where(and(eq(tasks.userId, actor.userId), inArray(tasks.id, existingTaskIds)));
			const priorMap = new Map(priorTasks.map((t) => [t.id, t]));
			for (const oldId of existingTaskIds) {
				const t = priorMap.get(oldId);
				if (!t) continue;
				const mustPreserve =
					t.status === 'done' || (actor.actorType === 'tris' && t.generatedBy === 'owner');
				if (mustPreserve && !mergedIds.includes(oldId)) {
					mergedIds.push(oldId);
				}
			}
		}

		const preservedReflectionNotes =
			input.reflectionNotes === undefined
				? existing.reflectionNotes
				: actor.actorType === 'tris' && input.reflectionNotes === null && existing.reflectionNotes
					? existing.reflectionNotes
					: input.reflectionNotes;

		const updatedRows = await db
			.update(dailyPlans)
			.set({
				objective: input.objective.trim(),
				taskIdsJson: JSON.stringify(mergedIds),
				rationale: input.rationale.trim(),
				authoredBy: actor.actorType,
				reflectionNotes: preservedReflectionNotes,
				version: existing.version + 1,
				updatedAt: nowIso
			})
			.where(
				and(
					eq(dailyPlans.id, existing.id),
					eq(dailyPlans.userId, actor.userId),
					eq(dailyPlans.version, existing.version)
				)
			)
			.returning();

		const updated = updatedRows[0];
		if (!updated) {
			throw new DomainError('CONFLICT', 'Daily plan concurrent modification conflict.');
		}

		await writeAuditLog(db, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'daily_plan.upsert',
			entityType: 'daily_plan',
			entityId: existing.id,
			requestId: actor.requestId,
			before: { version: existing.version, taskCount: existingTaskIds.length },
			after: {
				planDate: input.planDate,
				version: updated.version,
				taskCount: mergedIds.length
			}
		});

		if (input.operationId && requestHash) {
			await saveIdempotencyRecord(db, {
				userId: actor.userId,
				routeKey: 'daily_plan:upsert',
				idempotencyKey: input.operationId,
				requestHash,
				responseStatus: 200,
				responseBody: updated
			});
		}

		return updated;
	}

	if (input.expectedVersion !== undefined) {
		throw new DomainError(
			'CONFLICT',
			'Daily plan does not exist yet for the provided expectedVersion.'
		);
	}

	const id = crypto.randomUUID();
	const inserted = await db
		.insert(dailyPlans)
		.values({
			id,
			userId: actor.userId,
			planDate: input.planDate,
			objective: input.objective.trim(),
			taskIdsJson: JSON.stringify(requestedIds),
			rationale: input.rationale.trim(),
			authoredBy: actor.actorType,
			reflectionNotes: input.reflectionNotes ?? null,
			createdAt: nowIso,
			updatedAt: nowIso
		})
		.onConflictDoNothing()
		.returning();

	const created = inserted[0];
	if (!created) {
		throw new DomainError(
			'CONFLICT',
			'Daily plan already created concurrently; fetch current version and retry.'
		);
	}

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'daily_plan.create',
		entityType: 'daily_plan',
		entityId: created.id,
		requestId: actor.requestId,
		after: { planDate: input.planDate, version: created.version, taskCount: requestedIds.length }
	});

	if (input.operationId && requestHash) {
		await saveIdempotencyRecord(db, {
			userId: actor.userId,
			routeKey: 'daily_plan:upsert',
			idempotencyKey: input.operationId,
			requestHash,
			responseStatus: 200,
			responseBody: created
		});
	}

	return created;
}

/**
 * Pure read-only retrieval of a persisted daily plan and its tasks. Never mutates state.
 */
export async function getPersistedDailyPlan(
	db: DbClient,
	userId: string,
	targetDate?: string,
	knownTimezone?: string
): Promise<{
	plan: typeof dailyPlans.$inferSelect | null;
	tasks: Array<typeof tasks.$inferSelect>;
	planDate: string;
}> {
	let tz = knownTimezone;
	if (!tz) {
		const prefs = (
			await db
				.select({ timezone: userPreferences.timezone })
				.from(userPreferences)
				.where(eq(userPreferences.userId, userId))
				.limit(1)
		)[0];
		tz = prefs?.timezone ?? 'Asia/Kolkata';
	}
	const planDate = targetDate ?? formatDateInZone(new Date(), tz);

	const existingPlan = (
		await db
			.select()
			.from(dailyPlans)
			.where(and(eq(dailyPlans.userId, userId), eq(dailyPlans.planDate, planDate)))
			.limit(1)
	)[0];

	if (!existingPlan) {
		return { plan: null, tasks: [], planDate };
	}

	const rawTaskIds = (JSON.parse(existingPlan.taskIdsJson) as string[]) ?? [];
	const taskIds = [...new Set(rawTaskIds)];
	const rawTasks = taskIds.length
		? await db
				.select()
				.from(tasks)
				.where(and(eq(tasks.userId, userId), inArray(tasks.id, taskIds)))
		: [];
	const byId = new Map(rawTasks.map((t) => [t.id, t]));
	const orderedTasks = taskIds
		.map((tid) => byId.get(tid))
		.filter((t): t is NonNullable<typeof t> => Boolean(t));

	return { plan: existingPlan, tasks: orderedTasks, planDate };
}

/**
 * Generates or retrieves today's focused daily action plan under a shared focus budget:
 * due scheduled interviews -> 4 daily prep slots (when bank exists) -> recent due follow-ups ->
 * at most 1 high-fit Ready opportunity if budget permits -> single practice fallback only if no bank exists.
 */
export async function ensureDeterministicDailyPlan(
	db: DbClient,
	userId: string,
	options: { knownTimezone?: string; budgetMinutes?: number } = {}
) {
	const existing = await getPersistedDailyPlan(db, userId, undefined, options.knownTimezone);
	const today = existing.planDate;

	const { selectDailyPreparationCandidates, ensurePrepTaskForSlot, linkPrepAssignmentToPlan } =
		await import('./preparation');

	if (existing.plan) {
		if (existing.plan.authoredBy !== 'system') {
			return { plan: existing.plan, tasks: existing.tasks, planDate: today };
		}

		const existingPrepAssignments = await db
			.select({ id: prepAssignments.id })
			.from(prepAssignments)
			.where(and(eq(prepAssignments.userId, userId), eq(prepAssignments.planDate, today)))
			.limit(1);

		if (existingPrepAssignments.length > 0) {
			return { plan: existing.plan, tasks: existing.tasks, planDate: today };
		}

		const prepCandidates = await selectDailyPreparationCandidates(db, userId, today);
		if (prepCandidates.length > 0) {
			const backfillActor = {
				userId,
				actorType: 'system' as const,
				actorId: 'daily_planner',
				requestId: crypto.randomUUID()
			};
			await db
				.update(tasks)
				.set({ status: 'dismissed', updatedAt: new Date().toISOString() })
				.where(
					and(
						eq(tasks.userId, userId),
						eq(tasks.dedupKey, `practice:${today}`),
						eq(tasks.status, 'open')
					)
				);

			const prepTaskRecords = [];
			for (const item of prepCandidates) {
				prepTaskRecords.push(
					await ensurePrepTaskForSlot(db, backfillActor, { planDate: today, item })
				);
			}

			const keptCareerTasks = existing.tasks.filter(
				(t) => t.dedupKey !== `practice:${today}` || t.status === 'done'
			);
			const mergedIds = [
				...new Set([...prepTaskRecords.map((t) => t.id), ...keptCareerTasks.map((t) => t.id)])
			];

			try {
				const updatedPlan = await upsertDailyPlan(db, backfillActor, {
					planDate: today,
					objective: `${mergedIds.length} focused move${mergedIds.length === 1 ? '' : 's'} queued for ${today} (includes ${prepTaskRecords.length} daily prep slots).`,
					taskIds: mergedIds,
					rationale: existing.plan.rationale,
					expectedVersion: existing.plan.version
				});
				for (let idx = 0; idx < prepCandidates.length; idx += 1) {
					await linkPrepAssignmentToPlan(db, backfillActor, {
						plan: updatedPlan,
						item: prepCandidates[idx],
						taskRecord: prepTaskRecords[idx]
					});
				}
				const refreshed = await getPersistedDailyPlan(db, userId, today, options.knownTimezone);
				return { plan: refreshed.plan ?? updatedPlan, tasks: refreshed.tasks, planDate: today };
			} catch (err) {
				if (err instanceof DomainError && err.code === 'CONFLICT') {
					const winner = await getPersistedDailyPlan(db, userId, today, options.knownTimezone);
					if (winner.plan) return { plan: winner.plan, tasks: winner.tasks, planDate: today };
				}
				throw err;
			}
		}

		return { plan: existing.plan, tasks: existing.tasks, planDate: today };
	}

	const tomorrow = addDaysToIsoDate(today, 1);
	const recentCutoff = addDaysToIsoDate(today, -7);

	const systemActor = {
		userId,
		actorType: 'system' as const,
		actorId: 'daily_planner',
		requestId: crypto.randomUUID()
	};

	const [prefs, prepCandidates, upcomingInterviews, dueCareerTasks, topReadyRoles] =
		await Promise.all([
			options.budgetMinutes !== undefined
				? Promise.resolve([{ dailyActionMinutes: options.budgetMinutes }])
				: db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1),
			selectDailyPreparationCandidates(db, userId, today),
			db
				.select()
				.from(interviews)
				.where(and(eq(interviews.userId, userId), eq(interviews.status, 'scheduled')))
				.orderBy(asc(interviews.scheduledAtUtc))
				.limit(2),
			db
				.select()
				.from(tasks)
				.where(and(eq(tasks.userId, userId), eq(tasks.status, 'open'), lte(tasks.dueDate, today)))
				.orderBy(asc(tasks.priority), desc(tasks.dueDate))
				.limit(10),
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

	const budgetMinutes = prefs[0]?.dailyActionMinutes ?? 45;
	const hasPrepBank = prepCandidates.length > 0;
	const reservedPrepMinutes = prepCandidates.reduce((s, p) => s + p.estimatedMinutes, 0);

	const careerIds: string[] = [];
	const seenIds = new Set<string>();
	let careerMinutes = 0;

	for (const iv of upcomingInterviews) {
		const prepTask = (
			await db
				.select()
				.from(tasks)
				.where(
					and(
						eq(tasks.userId, userId),
						eq(tasks.linkedEntityType, 'interview'),
						eq(tasks.linkedEntityId, iv.id),
						eq(tasks.status, 'open')
					)
				)
				.limit(1)
		)[0];
		if (prepTask && !seenIds.has(prepTask.id)) {
			seenIds.add(prepTask.id);
			careerIds.push(prepTask.id);
			careerMinutes += prepTask.estimatedMinutes;
		}
	}

	const maxCareerSlots = hasPrepBank ? 2 : 3;
	for (const t of dueCareerTasks) {
		if (careerIds.length >= maxCareerSlots) break;
		if (seenIds.has(t.id)) continue;
		if (t.kind === 'practice') continue;
		const isUrgentOrRecent =
			t.priority <= 1 ||
			(t.dueDate !== null && t.dueDate >= recentCutoff) ||
			t.generatedBy === 'owner';
		if (!isUrgentOrRecent) continue;
		if (
			careerMinutes + reservedPrepMinutes + t.estimatedMinutes > budgetMinutes &&
			careerIds.length > 0
		) {
			continue;
		}
		seenIds.add(t.id);
		careerIds.push(t.id);
		careerMinutes += t.estimatedMinutes;
	}

	const applyMinutes = hasPrepBank ? 12 : 20;
	for (const role of topReadyRoles) {
		if (hasPrepBank) {
			if (careerMinutes + reservedPrepMinutes + applyMinutes > budgetMinutes) break;
			if (careerIds.length >= 2) break;
		} else if (careerIds.length >= 3) {
			break;
		}
		const created = await createTask(db, systemActor, {
			title: `Apply: ${role.companyName} — ${role.job.title}`,
			kind: 'apply',
			linkedEntityType: 'job',
			linkedEntityId: role.job.id,
			dueDate: today,
			priority: 1,
			reason: `Score ${role.job.priorityScore}/100 (${role.job.recommendation.replace(/_/g, ' ')}) in ${role.job.country}.`,
			estimatedMinutes: applyMinutes,
			sourceEvidence: role.job.officialUrl,
			dedupKey: `apply:${role.job.id}:${today}`
		});
		if (created && !seenIds.has(created.id)) {
			seenIds.add(created.id);
			careerIds.push(created.id);
			careerMinutes += created.estimatedMinutes;
		}
		if (hasPrepBank) break;
	}

	const prepTaskRecords = [];
	if (hasPrepBank) {
		for (const item of prepCandidates) {
			const slotTask = await ensurePrepTaskForSlot(db, systemActor, { planDate: today, item });
			if (slotTask && !seenIds.has(slotTask.id)) {
				seenIds.add(slotTask.id);
				prepTaskRecords.push({ item, task: slotTask });
			}
		}
	} else if (careerIds.length < 3) {
		const practice = await createTask(db, systemActor, {
			title: 'Practice: TypeScript API & PostgreSQL query tuning',
			kind: 'practice',
			dueDate: today,
			priority: 2,
			reason: 'Focused 20-minute systems drill to sharpen international backend interviews.',
			estimatedMinutes: 20,
			dedupKey: `practice:${today}`
		});
		if (practice && !seenIds.has(practice.id)) {
			seenIds.add(practice.id);
			careerIds.push(practice.id);
		}
	}

	const finalIds = [...new Set([...prepTaskRecords.map((p) => p.task.id), ...careerIds])];
	const planTasks = finalIds.length
		? await db
				.select()
				.from(tasks)
				.where(and(eq(tasks.userId, userId), inArray(tasks.id, finalIds)))
		: [];
	const byId = new Map(planTasks.map((t) => [t.id, t]));
	const orderedTasks = finalIds
		.map((id) => byId.get(id))
		.filter((t): t is NonNullable<typeof t> => Boolean(t));

	const totalMinutes = orderedTasks.reduce((s, t) => s + t.estimatedMinutes, 0);
	const objective =
		finalIds.length > 0
			? hasPrepBank
				? `${prepTaskRecords.length} daily prep slots and ${careerIds.length} career move${careerIds.length === 1 ? '' : 's'} queued for ${today} (~${totalMinutes} min).`
				: `${finalIds.length} focused move${finalIds.length === 1 ? '' : 's'} queued for ${today} (~${totalMinutes} min).`
			: `No urgent actions due before ${tomorrow}. Add or verify new leads in Opportunities.`;

	try {
		const plan = await upsertDailyPlan(db, systemActor, {
			planDate: today,
			objective,
			taskIds: finalIds,
			rationale: hasPrepBank
				? 'Derived deterministically from daily interview & coding preparation slots, scheduled interviews, due follow-ups, and bounded high-fit Ready leads.'
				: 'Derived deterministically from open follow-ups, scheduled interviews, and highest-scoring Ready opportunities.'
		});
		for (const entry of prepTaskRecords) {
			await linkPrepAssignmentToPlan(db, systemActor, {
				plan,
				item: entry.item,
				taskRecord: entry.task
			});
		}
		return { plan, tasks: orderedTasks, planDate: today };
	} catch (err) {
		if (err instanceof DomainError && err.code === 'CONFLICT') {
			const winner = await getPersistedDailyPlan(db, userId, today, options.knownTimezone);
			if (winner.plan) {
				return { plan: winner.plan, tasks: winner.tasks, planDate: today };
			}
		}
		throw err;
	}
}
