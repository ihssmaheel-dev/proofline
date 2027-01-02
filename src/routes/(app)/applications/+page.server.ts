import { fail } from '@sveltejs/kit';
import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { APPLICATION_STATUSES, applications, type ApplicationStatus } from '#lib/server/db/schema';
import {
	createStandaloneApplication,
	listApplications,
	updateApplicationStatus
} from '#lib/server/domain/applications';
import { formatDateInZone } from '#lib/server/domain/dates';
import { DomainError } from '#lib/server/domain/errors';
import { getUserPreferences } from '#lib/server/domain/insights';
import { listUpcomingCalendarEntries } from '#lib/server/domain/interviews';
import { numField, optStrField, strField } from '#lib/utils/form';
import { applicationCreateSchema, applicationStatusUpdateSchema } from '#lib/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const actor = locals.actor!;
	const statusParam = url.searchParams.get('status') ?? 'all';
	const allowedStatus = new Set<string>(['all', 'active', ...APPLICATION_STATUSES]);
	const status = (allowedStatus.has(statusParam) ? statusParam : 'all') as
		| ApplicationStatus
		| 'all'
		| 'active';
	const viewParam = url.searchParams.get('view') ?? 'table';
	const view = viewParam === 'board' || viewParam === 'calendar' ? viewParam : 'table';
	const q = url.searchParams.get('q') ?? '';
	const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1);
	const monthParam = url.searchParams.get('month');

	const prefs = await getUserPreferences(db, actor.userId);
	const todayIso = formatDateInZone(new Date(), prefs.timezone);
	const activeMonth =
		monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : todayIso.slice(0, 7);

	const [listing, rawCalendar, submittedCalendarRows] = await Promise.all([
		listApplications(db, actor.userId, { status, q, page, limit: view === 'board' ? 120 : 25 }),
		view === 'calendar' ? listUpcomingCalendarEntries(db, actor.userId) : Promise.resolve(null),
		view === 'calendar'
			? db
					.select({
						id: applications.id,
						companyName: applications.companyNameSnapshot,
						roleTitle: applications.roleTitleSnapshot,
						status: applications.status,
						appliedDate: applications.appliedDate
					})
					.from(applications)
					.where(and(eq(applications.userId, actor.userId), isNotNull(applications.appliedDate)))
			: Promise.resolve([])
	]);

	const calendar = rawCalendar
		? {
				...rawCalendar,
				appliedEntries: submittedCalendarRows.filter((a) => Boolean(a.appliedDate))
			}
		: null;

	return {
		listing,
		calendar,
		activeMonth,
		timezone: prefs.timezone,
		todayIso,
		defaultResumeVersion: prefs.defaultResumeVersion,
		filters: { status, view, q, page }
	};
};

export const actions: Actions = {
	createApplication: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();

		const parsed = applicationCreateSchema.safeParse({
			companyName: strField(fd, 'companyName'),
			roleTitle: strField(fd, 'roleTitle'),
			country: optStrField(fd, 'country'),
			location: optStrField(fd, 'location'),
			workMode: strField(fd, 'workMode') || 'unknown',
			status: strField(fd, 'status') || 'applied',
			appliedDate: optStrField(fd, 'appliedDate'),
			applicationUrl: optStrField(fd, 'applicationUrl'),
			sourceName: optStrField(fd, 'sourceName') ?? 'manual',
			resumeVersion: optStrField(fd, 'resumeVersion'),
			notes: optStrField(fd, 'notes')
		});

		if (!parsed.success) {
			return fail(422, {
				error: parsed.error.issues[0]?.message ?? 'Invalid application input.'
			});
		}

		try {
			const created = await createStandaloneApplication(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				parsed.data
			);
			return { success: true, applicationId: created?.application.id };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	moveStage: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const applicationId = strField(fd, 'applicationId');
		if (!applicationId) return fail(400, { error: 'Missing application ID.' });

		const parsed = applicationStatusUpdateSchema.safeParse({
			status: strField(fd, 'status'),
			evidence: optStrField(fd, 'evidence') ?? 'Updated manually in pipeline view',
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
				applicationId,
				parsed.data
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	}
};
