import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { listPreparationItems } from '#lib/server/domain/preparation';
import { prepItemsQuerySchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'prep:read');
		const sp = event.url.searchParams;
		const parsed = prepItemsQuerySchema.parse({
			category: sp.get('category') ?? 'all',
			needsReview: sp.get('needsReview') === null ? undefined : sp.get('needsReview') === 'true',
			dayNumber: sp.get('dayNumber') ? Number(sp.get('dayNumber')) : undefined,
			includeArchived: sp.get('includeArchived') === 'true',
			q: sp.get('q') ?? undefined,
			limit: sp.get('limit') ? Number(sp.get('limit')) : 20,
			cursor: sp.get('cursor') ?? undefined
		});

		const result = await listPreparationItems(db, actor.userId, {
			category: parsed.category === 'all' ? undefined : parsed.category,
			needsReview: parsed.needsReview,
			dayNumber: parsed.dayNumber,
			includeArchived: parsed.includeArchived,
			q: parsed.q,
			limit: parsed.limit,
			cursor: parsed.cursor
		});

		return json(result);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
