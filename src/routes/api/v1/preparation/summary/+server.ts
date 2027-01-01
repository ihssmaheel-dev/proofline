import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { getPracticeSummary } from '#lib/server/domain/preparation';
import { prepSummaryQuerySchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'prep:read');
		const parsed = prepSummaryQuerySchema.parse({
			range: event.url.searchParams.get('range') ?? '30d'
		});
		const summary = await getPracticeSummary(db, actor.userId, parsed.range);
		return json(summary);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
