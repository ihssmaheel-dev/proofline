import crypto from 'node:crypto';
import { fail } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { careerEvidence, prepAssignments } from '#lib/server/db/schema';
import { formatDateInZone } from '#lib/server/domain/dates';
import { DomainError } from '#lib/server/domain/errors';
import { getUserPreferences } from '#lib/server/domain/insights';
import {
	createPrepCategory,
	createPrepItem,
	getPracticeSummary,
	getPreparationItemDetail,
	getPreparationToday,
	listPrepCategories,
	listPreparationItems,
	recordPrepAttempt,
	setPrepItemArchived,
	togglePrepItemRead,
	upsertPreparationAssignments
} from '#lib/server/domain/preparation';
import { numField, optStrField, strField } from '#lib/utils/form';
import {
	prepAttemptCreateSchema,
	prepCategoryCreateSchema,
	prepCategorySchema,
	prepItemArchiveSchema,
	prepItemCreateSchema
} from '#lib/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const actor = locals.actor!;
	const rawCat = url.searchParams.get('category')?.trim() ?? 'all';
	const parsedCat = rawCat === 'all' ? null : prepCategorySchema.safeParse(rawCat);
	const category = parsedCat?.success ? parsedCat.data : 'all';

	const viewStatus = url.searchParams.get('status') ?? 'all';
	const needsReview = viewStatus === 'review' || url.searchParams.get('needsReview') === 'true';
	const archived = viewStatus === 'archived' || url.searchParams.get('archived') === 'true';
	const readFilter = viewStatus === 'unread' ? 'unread' : viewStatus === 'read' ? 'read' : 'all';

	const rawDay = Number(url.searchParams.get('day') ?? '');
	const dayNumber = Number.isInteger(rawDay) && rawDay >= 1 && rawDay <= 365 ? rawDay : null;
	const q = url.searchParams.get('q')?.trim() ?? '';
	const cursor = url.searchParams.get('cursor')?.trim() || null;
	const from = url.searchParams.get('from') === 'today' ? 'today' : null;

	let itemKey = url.searchParams.get('item')?.trim() || null;
	const assignmentId = url.searchParams.get('assignment')?.trim() || null;

	if (!itemKey && assignmentId) {
		const row = (
			await db
				.select({ prepItemId: prepAssignments.prepItemId })
				.from(prepAssignments)
				.where(and(eq(prepAssignments.id, assignmentId), eq(prepAssignments.userId, actor.userId)))
				.limit(1)
		)[0];
		itemKey = row?.prepItemId ?? null;
	}

	const [prefs, categories] = await Promise.all([
		getUserPreferences(db, actor.userId),
		listPrepCategories(db, actor.userId)
	]);
	const todayDate = formatDateInZone(new Date(), prefs.timezone);

	const [itemsPage, todayPrep, summary, selectedDetail, evidenceList] = await Promise.all([
		listPreparationItems(db, actor.userId, {
			category: category === 'all' ? undefined : category,
			needsReview: needsReview ? true : undefined,
			dayNumber: dayNumber ?? undefined,
			includeArchived: archived,
			q: q || undefined,
			limit: 30,
			cursor: cursor ?? undefined
		}),
		getPreparationToday(db, actor.userId, todayDate, prefs.timezone, { categories }),
		getPracticeSummary(db, actor.userId, '30d', prefs.timezone, { categories }),
		itemKey ? getPreparationItemDetail(db, actor.userId, itemKey) : Promise.resolve(null),
		db
			.select()
			.from(careerEvidence)
			.where(eq(careerEvidence.userId, actor.userId))
			.orderBy(desc(careerEvidence.updatedAt))
			.limit(20)
	]);

	const filteredItems = itemsPage.items.filter((item) => {
		if (readFilter === 'unread') return !item.lastAttemptedAt;
		if (readFilter === 'read') return Boolean(item.lastAttemptedAt) && !item.needsReview;
		return true;
	});

	return {
		categories,
		itemsPage: {
			...itemsPage,
			items: filteredItems
		},
		todayPrep,
		summary,
		selectedDetail,
		availableEvidence: evidenceList,
		filters: {
			category,
			status: archived
				? 'archived'
				: needsReview
					? 'review'
					: readFilter !== 'all'
						? readFilter
						: 'all',
			needsReview,
			archived,
			dayNumber,
			q,
			cursor,
			from
		}
	};
};

export const actions: Actions = {
	toggleRead: async ({ request, locals }) => {
		const actor = locals.actor!;
		if (actor.actorType !== 'owner') {
			return fail(403, { error: 'Only the workspace owner may update preparation items.' });
		}
		const fd = await request.formData();
		const prepItemId = strField(fd, 'prepItemId');
		const prepAssignmentId = optStrField(fd, 'prepAssignmentId');
		const read = strField(fd, 'read') === 'true';

		if (!prepItemId) {
			return fail(400, { error: 'Missing preparation item ID.' });
		}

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
			return { actionOk: true, message: read ? 'Marked as read.' : 'Marked unread.' };
		} catch (err) {
			if (err instanceof DomainError) {
				return fail(err.status, { error: err.message });
			}
			throw err;
		}
	},

	submitAttempt: async ({ request, locals }) => {
		const actor = locals.actor!;
		if (actor.actorType !== 'owner') {
			return fail(403, { error: 'Only the workspace owner may log preparation notes.' });
		}

		const fd = await request.formData();
		const parsed = prepAttemptCreateSchema.safeParse({
			prepItemId: strField(fd, 'prepItemId'),
			prepAssignmentId: optStrField(fd, 'prepAssignmentId'),
			responseText: optStrField(fd, 'responseText'),
			revealedAnswer: strField(fd, 'revealedAnswer') !== 'false',
			followUpNotes: optStrField(fd, 'followUpNotes'),
			resultStatus: strField(fd, 'resultStatus') || 'completed',
			confidence: numField(fd, 'confidence') ?? 4,
			evidenceId: optStrField(fd, 'evidenceId'),
			evidenceNote: optStrField(fd, 'evidenceNote'),
			minutesSpent: numField(fd, 'minutesSpent'),
			markTaskDone: fd.get('markTaskDone') !== 'false'
		});

		if (!parsed.success) {
			return fail(422, {
				error: parsed.error.issues[0]?.message ?? 'Invalid preparation note.'
			});
		}

		try {
			const attempt = await recordPrepAttempt(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				parsed.data
			);
			return {
				attemptSaved: true,
				attemptId: attempt.id,
				resultStatus: attempt.resultStatus,
				message:
					attempt.resultStatus === 'needs_review'
						? 'Saved and flagged for review in 2 days.'
						: 'Saved and marked as read.'
			};
		} catch (err) {
			if (err instanceof DomainError) {
				return fail(err.status, { error: err.message });
			}
			throw err;
		}
	},

	addItem: async ({ request, locals }) => {
		const actor = locals.actor!;
		if (actor.actorType !== 'owner') {
			return fail(403, { error: 'Only the workspace owner may add questions.' });
		}
		const fd = await request.formData();
		const parsed = prepItemCreateSchema.safeParse({
			category: strField(fd, 'category'),
			dayNumber: numField(fd, 'dayNumber') ?? 1,
			theme: optStrField(fd, 'theme') ?? undefined,
			prompt: strField(fd, 'prompt'),
			suggestedAnswer: optStrField(fd, 'suggestedAnswer'),
			followUp: optStrField(fd, 'followUp'),
			estimatedMinutes: numField(fd, 'estimatedMinutes') ?? 10,
			assignToday: fd.get('assignToday') === 'true'
		});

		if (!parsed.success) {
			return fail(422, {
				error: parsed.error.issues[0]?.message ?? 'Please enter a category and question.'
			});
		}

		try {
			const item = await createPrepItem(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				parsed.data
			);
			return {
				itemCreated: true,
				createdStableId: item.stableId,
				message: `Added ${item.stableId}.`
			};
		} catch (err) {
			if (err instanceof DomainError) {
				return fail(err.status, { error: err.message });
			}
			throw err;
		}
	},

	addCategory: async ({ request, locals }) => {
		const actor = locals.actor!;
		if (actor.actorType !== 'owner') {
			return fail(403, { error: 'Only the workspace owner may add categories.' });
		}
		const fd = await request.formData();
		const parsed = prepCategoryCreateSchema.safeParse({
			label: strField(fd, 'label'),
			defaultMinutes: numField(fd, 'defaultMinutes') ?? 10,
			includeInDaily: fd.get('includeInDaily') !== 'false'
		});

		if (!parsed.success) {
			return fail(422, {
				error: parsed.error.issues[0]?.message ?? 'Please enter a valid category name.'
			});
		}

		try {
			const cat = await createPrepCategory(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				parsed.data
			);
			return {
				categoryCreated: true,
				createdSlug: cat.slug,
				message: `Added category "${cat.label}".`
			};
		} catch (err) {
			if (err instanceof DomainError) {
				return fail(err.status, { error: err.message });
			}
			throw err;
		}
	},

	toggleArchive: async ({ request, locals }) => {
		const actor = locals.actor!;
		if (actor.actorType !== 'owner') {
			return fail(403, { error: 'Only the workspace owner may archive preparation items.' });
		}
		const fd = await request.formData();
		const itemId = strField(fd, 'prepItemId');
		const parsed = prepItemArchiveSchema.safeParse({
			archived: strField(fd, 'archived') === 'true',
			expectedVersion: numField(fd, 'expectedVersion') ?? undefined
		});
		if (!itemId || !parsed.success) {
			return fail(422, { error: 'Invalid archive request.' });
		}

		try {
			await setPrepItemArchived(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				itemId,
				parsed.data.archived,
				parsed.data.expectedVersion
			);
			return {
				archiveUpdated: true,
				message: parsed.data.archived ? 'Archived item (history preserved).' : 'Restored item.'
			};
		} catch (err) {
			if (err instanceof DomainError) {
				return fail(err.status, { error: err.message });
			}
			throw err;
		}
	},

	assignToday: async ({ request, locals }) => {
		const actor = locals.actor!;
		if (actor.actorType !== 'owner') {
			return fail(403, { error: 'Only the workspace owner may update assignments here.' });
		}
		const fd = await request.formData();
		const stableId = strField(fd, 'stableId').trim().toUpperCase();
		const category = strField(fd, 'category').trim().toLowerCase();
		if (!stableId || !category) {
			return fail(400, { error: 'Missing stableId or category.' });
		}

		try {
			const todayPrep = await getPreparationToday(db, actor.userId);

			const slotIds = todayPrep.slots
				.filter((s) => s.slot !== category && s.assignment)
				.map((s) => s.assignment!.item.stableId);
			slotIds.push(stableId);

			await upsertPreparationAssignments(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				{
					date: todayPrep.planDate,
					stableIds: slotIds,
					operationId: `ui-assign-${todayPrep.planDate}-${stableId}-${crypto.randomUUID().slice(0, 6)}`,
					expectedVersion: todayPrep.dailyPlan?.version
				}
			);
			return { assignedToday: true, message: `Queued ${stableId} in Today's Preparation.` };
		} catch (err) {
			if (err instanceof DomainError) {
				return fail(err.status, { error: err.message });
			}
			throw err;
		}
	}
};
