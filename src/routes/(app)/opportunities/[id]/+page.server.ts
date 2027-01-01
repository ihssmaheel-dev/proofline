import { error, fail } from '@sveltejs/kit';
import { db } from '#lib/server/db';
import type { OpportunityStage } from '#lib/server/db/schema';
import { markJobAsApplied } from '#lib/server/domain/applications';
import { formatDateInZone } from '#lib/server/domain/dates';
import { DomainError } from '#lib/server/domain/errors';
import { getUserPreferences } from '#lib/server/domain/insights';
import { archiveJob, getJobDetail, restoreJob, updateJob } from '#lib/server/domain/jobs';
import { numField, optStrField, strField } from '#lib/utils/form';
import { archiveJobSchema, jobPatchSchema, markAppliedSchema } from '#lib/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const actor = locals.actor!;
	const [detail, prefs] = await Promise.all([
		getJobDetail(db, actor.userId, params.id),
		getUserPreferences(db, actor.userId)
	]);
	if (!detail) {
		error(404, 'Opportunity not found.');
	}
	return {
		detail,
		todayIso: formatDateInZone(new Date(), prefs.timezone),
		defaultResumeVersion: prefs.defaultResumeVersion
	};
};

export const actions: Actions = {
	markApplied: async ({ request, locals, params }) => {
		const actor = locals.actor!;
		const fd = await request.formData();

		const parsed = markAppliedSchema.safeParse({
			actuallySubmitted: fd.get('actuallySubmitted') === 'true',
			appliedDateUnknown: fd.get('appliedDateUnknown') === 'true',
			appliedDate: fd.get('appliedDateUnknown') === 'true' ? null : optStrField(fd, 'appliedDate'),
			resumeVersion: optStrField(fd, 'resumeVersion'),
			notes: optStrField(fd, 'notes'),
			followUpDays: numField(fd, 'followUpDays') ?? undefined,
			expectedVersion: numField(fd, 'version') ?? undefined
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid input.' });
		}

		try {
			const res = await markJobAsApplied(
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
			return { success: true, applicationId: res.applicationId };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	archive: async ({ request, locals, params }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const parsed = archiveJobSchema.safeParse({
			reason: strField(fd, 'reason'),
			expectedVersion: numField(fd, 'version') ?? undefined
		});
		if (!parsed.success) return fail(422, { error: 'Archive reason is required.' });

		try {
			await archiveJob(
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

	restore: async ({ locals, params }) => {
		const actor = locals.actor!;
		try {
			await restoreJob(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				params.id
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	setStage: async ({ request, locals, params }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const stage = strField(fd, 'stage') as OpportunityStage;
		try {
			await updateJob(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				params.id,
				{
					opportunityStage: stage,
					expectedVersion: numField(fd, 'version') ?? undefined
				}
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
		const manualNotes = strField(fd, 'manualNotes');
		try {
			await updateJob(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				params.id,
				{
					manualNotes,
					expectedVersion: numField(fd, 'version') ?? undefined
				}
			);
			return { savedNotes: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	updateDetails: async ({ request, locals, params }) => {
		const actor = locals.actor!;
		const fd = await request.formData();

		const parsed = jobPatchSchema.safeParse({
			title: optStrField(fd, 'title') ?? undefined,
			country: optStrField(fd, 'country') ?? undefined,
			city: optStrField(fd, 'city'),
			workMode: optStrField(fd, 'workMode') ?? undefined,
			officialUrl: optStrField(fd, 'officialUrl'),
			visaCategory: optStrField(fd, 'visaCategory') ?? undefined,
			visaEvidence: optStrField(fd, 'visaEvidence'),
			verificationTier: optStrField(fd, 'verificationTier') ?? undefined,
			postedAt: optStrField(fd, 'postedAt'),
			technicalFitText: optStrField(fd, 'technicalFitText'),
			whyItFits: optStrField(fd, 'whyItFits'),
			gapsToConfirm: optStrField(fd, 'gapsToConfirm'),
			expectedVersion: numField(fd, 'version') ?? undefined
		});

		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid role details.' });
		}

		try {
			await updateJob(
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
			return { savedDetails: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	}
};
