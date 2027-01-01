import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { DomainError } from '#lib/server/domain/errors';
import { getPreparationToday } from '#lib/server/domain/preparation';
import { isoDateSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'prep:read');
		const rawDate = event.url.searchParams.get('date');
		let targetDate: string | undefined;
		if (rawDate) {
			const parsed = isoDateSchema.safeParse(rawDate);
			if (!parsed.success) {
				throw new DomainError('VALIDATION', 'Invalid date query parameter (expected YYYY-MM-DD).');
			}
			targetDate = parsed.data;
		}
		const snapshot = await getPreparationToday(db, actor.userId, targetDate);
		return json(snapshot);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
