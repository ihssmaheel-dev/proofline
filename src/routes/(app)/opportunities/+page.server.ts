import { fail } from '@sveltejs/kit';
import { db } from '#lib/server/db';
import type { OpportunityStage, VisaCategory } from '#lib/server/db/schema';
import { markJobAsApplied } from '#lib/server/domain/applications';
import { formatDateInZone } from '#lib/server/domain/dates';
import { DomainError } from '#lib/server/domain/errors';
import { getUserPreferences } from '#lib/server/domain/insights';
import {
	archiveJob,
	bulkUpdateJobStage,
	createJob,
	getJobDetail,
	listJobs,
	restoreJob,
	updateJob
} from '#lib/server/domain/jobs';
import { numField, optStrField, strField } from '#lib/utils/form';
import {
	archiveJobSchema,
	jobCreateSchema,
	jobPatchSchema,
	markAppliedSchema
} from '#lib/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const actor = locals.actor!;
	const stageParam = url.searchParams.get('stage') ?? 'ready';
	const stage = (
		['all', 'ready', 'verify_first', 'saved', 'applied', 'archived'].includes(stageParam)
			? stageParam
			: 'ready'
	) as OpportunityStage | 'all';

	const q = url.searchParams.get('q') ?? '';
	const country = url.searchParams.get('country') ?? 'all';
	const visa = (url.searchParams.get('visa') ?? 'all') as VisaCategory | 'all';
	const freshness = (url.searchParams.get('freshness') ?? 'all') as
		| '14d'
		| '30d'
		| 'stale'
		| 'unknown'
		| 'all';
	const priority = url.searchParams.get('priority') ?? 'all';
	const sort = (url.searchParams.get('sort') ?? 'score_desc') as
		| 'score_desc'
		| 'checked_desc'
		| 'posted_desc'
		| 'company_asc'
		| 'updated_desc';
	const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1);
	const selectedId = url.searchParams.get('selected');

	const [listing, prefs, selectedDetail] = await Promise.all([
		listJobs(db, actor.userId, {
			stage,
			q,
			country,
			visa,
			freshness,
			priority,
			sort,
			page,
			limit: 25
		}),
		getUserPreferences(db, actor.userId),
		selectedId ? getJobDetail(db, actor.userId, selectedId) : Promise.resolve(null)
	]);

	return {
		listing,
		selectedDetail,
		todayIso: formatDateInZone(new Date(), prefs.timezone),
		defaultResumeVersion: prefs.defaultResumeVersion,
		filters: {
			stage,
			q,
			country,
			visa,
			freshness,
			priority,
			sort,
			page
		}
	};
};

export const actions: Actions = {
	createJob: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();

		const parsed = jobCreateSchema.safeParse({
			companyName: strField(fd, 'companyName'),
			title: strField(fd, 'title'),
			country: strField(fd, 'country'),
			city: optStrField(fd, 'city'),
			workMode: strField(fd, 'workMode') || 'unknown',
			officialUrl: optStrField(fd, 'officialUrl'),
			visaCategory: strField(fd, 'visaCategory') || 'unknown',
			visaEvidence: optStrField(fd, 'visaEvidence'),
			experienceMinYears: numField(fd, 'experienceMinYears'),
			experienceMaxYears: numField(fd, 'experienceMaxYears'),
			salaryText: optStrField(fd, 'salaryText'),
			postedAt: optStrField(fd, 'postedAt'),
			technicalFitText: optStrField(fd, 'technicalFitText'),
			whyItFits: optStrField(fd, 'whyItFits'),
			verificationTier: strField(fd, 'verificationTier') || 'unverified',
			sourceName: optStrField(fd, 'sourceName') ?? 'manual'
		});

		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid opportunity input.' });
		}

		try {
			const created = await createJob(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				parsed.data
			);
			return { success: true, createdId: created?.job.id };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	markApplied: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const jobId = strField(fd, 'jobId');
		if (!jobId) return fail(400, { error: 'Missing job ID.' });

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
			return fail(422, {
				error: parsed.error.issues[0]?.message ?? 'Invalid submission confirmation.'
			});
		}

		try {
			const result = await markJobAsApplied(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				jobId,
				parsed.data
			);
			return { success: true, applicationId: result.applicationId };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	archive: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const jobId = strField(fd, 'jobId');
		if (!jobId) return fail(400, { error: 'Missing job ID.' });

		const parsed = archiveJobSchema.safeParse({
			reason: strField(fd, 'reason'),
			expectedVersion: numField(fd, 'version') ?? undefined
		});
		if (!parsed.success) {
			return fail(422, { error: 'Archive reason is required.' });
		}

		try {
			await archiveJob(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				jobId,
				parsed.data
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	restore: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const jobId = strField(fd, 'jobId');
		if (!jobId) return fail(400, { error: 'Missing job ID.' });

		try {
			await restoreJob(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				jobId
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	setStage: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const jobId = strField(fd, 'jobId');
		const stage = strField(fd, 'stage') as OpportunityStage;
		if (!jobId || !stage) return fail(400, { error: 'Missing job ID or stage.' });

		try {
			await updateJob(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				jobId,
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

	updateNotes: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const jobId = strField(fd, 'jobId');
		const manualNotes = strField(fd, 'manualNotes');
		if (!jobId) return fail(400, { error: 'Missing job ID.' });

		try {
			await updateJob(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				jobId,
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

	updateDetails: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const jobId = strField(fd, 'jobId');
		if (!jobId) return fail(400, { error: 'Missing job ID.' });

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
				jobId,
				parsed.data
			);
			return { savedDetails: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	bulkStage: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const jobIds = fd
			.getAll('jobIds')
			.filter((v): v is string => typeof v === 'string' && v.length > 0);
		const targetStage = strField(fd, 'targetStage');
		if (jobIds.length === 0 || (targetStage !== 'saved' && targetStage !== 'archived')) {
			return fail(400, { error: 'Select rows and a valid bulk action.' });
		}

		await bulkUpdateJobStage(
			db,
			{
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				requestId: locals.requestId
			},
			jobIds,
			targetStage,
			targetStage === 'archived' ? 'Bulk archived from Opportunities list' : undefined
		);
		return { success: true };
	}
};
