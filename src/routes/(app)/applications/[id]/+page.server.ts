import { error, fail } from '@sveltejs/kit';
import { db } from '#lib/server/db';
import {
	addApplicationEvent,
	getApplicationDetail,
	updateApplicationNotes,
	updateApplicationStatus
} from '#lib/server/domain/applications';
import { formatDateInZone } from '#lib/server/domain/dates';
import { DomainError } from '#lib/server/domain/errors';
import { getUserPreferences } from '#lib/server/domain/insights';
import { createInterview, updateInterview } from '#lib/server/domain/interviews';
import { createOffer, updateOffer } from '#lib/server/domain/offers';
import { createTask, updateTask } from '#lib/server/domain/tasks';
import { numField, optStrField, strField } from '#lib/utils/form';
import {
	applicationEventCreateSchema,
	applicationNotesPatchSchema,
	applicationStatusUpdateSchema,
	interviewCreateSchema,
	interviewPatchSchema,
	offerCreateSchema,
	offerPatchSchema,
	taskCreateSchema
} from '#lib/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const actor = locals.actor!;
	const [detail, prefs] = await Promise.all([
		getApplicationDetail(db, actor.userId, params.id),
		getUserPreferences(db, actor.userId)
	]);

	if (!detail) {
		error(404, 'Application not found.');
	}

	return {
		detail,
		timezone: prefs.timezone,
		todayIso: formatDateInZone(new Date(), prefs.timezone)
	};
};

export const actions: Actions = {
	updateStatus: async ({ request, locals, params }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const parsed = applicationStatusUpdateSchema.safeParse({
			status: strField(fd, 'status'),
			observedAt: optStrField(fd, 'observedAt'),
			evidence: strField(fd, 'evidence'),
			note: optStrField(fd, 'note'),
			expectedVersion: numField(fd, 'version') ?? undefined
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid status update.' });
		}

		try {
			await updateApplicationStatus(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				params.id,
				parsed.data
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	addEvent: async ({ request, locals, params }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const parsed = applicationEventCreateSchema.safeParse({
			eventType: strField(fd, 'eventType') || 'note',
			note: strField(fd, 'note')
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Event note is required.' });
		}

		try {
			await addApplicationEvent(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				params.id,
				parsed.data
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	addInterview: async ({ request, locals, params }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const parsed = interviewCreateSchema.safeParse({
			roundLabel: strField(fd, 'roundLabel'),
			scheduledDate: strField(fd, 'scheduledDate'),
			scheduledTime: strField(fd, 'scheduledTime'),
			originalTimezone: strField(fd, 'originalTimezone') || 'Asia/Kolkata',
			durationMinutes: numField(fd, 'durationMinutes') ?? 45,
			format: strField(fd, 'format') || 'video',
			interviewerName: optStrField(fd, 'interviewerName'),
			interviewerRole: optStrField(fd, 'interviewerRole'),
			meetingUrl: optStrField(fd, 'meetingUrl'),
			prepNotes: optStrField(fd, 'prepNotes')
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid interview input.' });
		}

		try {
			await createInterview(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				params.id,
				parsed.data
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	updateInterview: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const interviewId = strField(fd, 'interviewId');
		if (!interviewId) return fail(400, { error: 'Missing interview ID.' });

		const parsed = interviewPatchSchema.safeParse({
			status: optStrField(fd, 'status') ?? undefined,
			feedbackNotes: optStrField(fd, 'feedbackNotes'),
			nextStep: optStrField(fd, 'nextStep'),
			expectedVersion: numField(fd, 'version') ?? undefined
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid interview update.' });
		}

		try {
			await updateInterview(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				interviewId,
				parsed.data
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	addOffer: async ({ request, locals, params }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const parsed = offerCreateSchema.safeParse({
			offerDate: strField(fd, 'offerDate'),
			decisionDeadline: optStrField(fd, 'decisionDeadline'),
			currency: strField(fd, 'currency') || 'USD',
			annualBase: numField(fd, 'annualBase'),
			annualBonus: numField(fd, 'annualBonus'),
			otherCash: numField(fd, 'otherCash'),
			equityText: optStrField(fd, 'equityText'),
			benefitsText: optStrField(fd, 'benefitsText'),
			relocationSupport: optStrField(fd, 'relocationSupport'),
			visaSupport: optStrField(fd, 'visaSupport'),
			status: strField(fd, 'status') || 'pending',
			notes: optStrField(fd, 'notes')
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid offer details.' });
		}

		try {
			await createOffer(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				params.id,
				parsed.data
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	updateOfferStatus: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const offerId = strField(fd, 'offerId');
		if (!offerId) return fail(400, { error: 'Missing offer ID.' });

		const parsed = offerPatchSchema.safeParse({
			status: strField(fd, 'status'),
			expectedVersion: numField(fd, 'version') ?? undefined
		});
		if (!parsed.success || !parsed.data.status) {
			return fail(422, { error: 'Valid offer status is required.' });
		}

		try {
			await updateOffer(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				offerId,
				parsed.data
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	updateNotes: async ({ request, locals, params }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const parsed = applicationNotesPatchSchema.safeParse({
			notes: optStrField(fd, 'notes'),
			expectedVersion: numField(fd, 'version') ?? undefined
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid notes payload.' });
		}

		try {
			await updateApplicationNotes(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				params.id,
				parsed.data
			);
			return { savedNotes: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	addFollowUp: async ({ request, locals, params }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const parsed = taskCreateSchema.safeParse({
			title: strField(fd, 'title'),
			kind: 'follow_up',
			linkedEntityType: 'application',
			linkedEntityId: params.id,
			dueDate: optStrField(fd, 'dueDate'),
			priority: 1,
			reason: strField(fd, 'reason'),
			estimatedMinutes: 10
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid follow-up input.' });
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

	toggleFollowUp: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const taskId = strField(fd, 'taskId');
		const currentStatus = strField(fd, 'currentStatus');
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
					expectedVersion: numField(fd, 'version') ?? undefined
				}
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	}
};
