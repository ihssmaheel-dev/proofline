import { fail } from '@sveltejs/kit';
import { db } from '#lib/server/db';
import { addDaysToIsoDate, formatDateInZone } from '#lib/server/domain/dates';
import { DomainError } from '#lib/server/domain/errors';
import { getUserPreferences } from '#lib/server/domain/insights';
import { getTodayOverview } from '#lib/server/domain/overview';
import { togglePrepItemRead } from '#lib/server/domain/preparation';
import { createTask, ensureDeterministicDailyPlan, updateTask } from '#lib/server/domain/tasks';
import { numField, optStrField, strField } from '#lib/utils/form';
import { taskCreateSchema } from '#lib/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const actor = locals.actor!;
	const prefs = await getUserPreferences(db, actor.userId);
	const planData =
		actor.actorType === 'owner'
			? await ensureDeterministicDailyPlan(db, actor.userId, {
					knownTimezone: prefs.timezone,
					budgetMinutes: prefs.dailyActionMinutes
				})
			: undefined;
	const overview = await getTodayOverview(db, actor.userId, { prefs, planData });
	return { overview };
};

export const actions: Actions = {
	toggleTask: async ({ request, locals }) => {
		const actor = locals.actor!;
		const formData = await request.formData();
		const taskId = strField(formData, 'taskId');
		const currentStatus = strField(formData, 'currentStatus') || 'open';
		const expectedVersion = numField(formData, 'version') ?? undefined;

		if (!taskId) return fail(400, { error: 'Missing task ID.' });

		try {
			await updateTask(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				taskId,
				{
					status: currentStatus === 'done' ? 'open' : 'done',
					expectedVersion
				}
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) {
				return fail(err.status, { error: err.message });
			}
			throw err;
		}
	},

	snoozeTask: async ({ request, locals }) => {
		const actor = locals.actor!;
		const formData = await request.formData();
		const taskId = strField(formData, 'taskId');
		const days = numField(formData, 'days') ?? 2;
		const expectedVersion = numField(formData, 'version') ?? undefined;

		if (!taskId) return fail(400, { error: 'Missing task ID.' });

		const prefs = await getUserPreferences(db, actor.userId);
		const today = formatDateInZone(new Date(), prefs.timezone);
		const snoozeTarget = addDaysToIsoDate(today, days > 0 ? days : 2);

		try {
			await updateTask(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				taskId,
				{
					status: 'snoozed',
					snoozedUntilDate: snoozeTarget,
					expectedVersion
				}
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) {
				return fail(err.status, { error: err.message });
			}
			throw err;
		}
	},

	addTask: async ({ request, locals }) => {
		const actor = locals.actor!;
		const formData = await request.formData();
		const prefs = await getUserPreferences(db, actor.userId);
		const parsed = taskCreateSchema.safeParse({
			title: strField(formData, 'title'),
			kind: strField(formData, 'kind') || 'custom',
			dueDate: optStrField(formData, 'dueDate') ?? formatDateInZone(new Date(), prefs.timezone),
			priority: numField(formData, 'priority') ?? 2,
			reason: strField(formData, 'reason'),
			estimatedMinutes: numField(formData, 'estimatedMinutes') ?? 15
		});

		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid task input.' });
		}

		await createTask(
			db,
			{
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				requestId: locals.requestId
			},
			parsed.data
		);
		return { success: true };
	},

	togglePrepRead: async ({ request, locals }) => {
		const actor = locals.actor!;
		if (actor.actorType !== 'owner') {
			return fail(403, { error: 'Only the workspace owner may update preparation progress.' });
		}
		const formData = await request.formData();
		const prepItemId = strField(formData, 'prepItemId');
		const prepAssignmentId = optStrField(formData, 'prepAssignmentId');
		const read = strField(formData, 'read') === 'true';
		if (!prepItemId) return fail(400, { error: 'Missing preparation item ID.' });

		try {
			await togglePrepItemRead(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				{ prepItemId, prepAssignmentId, read }
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) {
				return fail(err.status, { error: err.message });
			}
			throw err;
		}
	}
};
