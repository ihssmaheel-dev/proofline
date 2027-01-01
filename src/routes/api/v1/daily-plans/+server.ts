import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { DomainError } from '#lib/server/domain/errors';
import { isValidIsoDate } from '#lib/server/domain/dates';
import { getPersistedDailyPlan } from '#lib/server/domain/tasks';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'tasks:read');
		const dateParam = event.url.searchParams.get('date') ?? undefined;
		if (dateParam && !isValidIsoDate(dateParam)) {
			throw new DomainError('VALIDATION', 'date must be an ISO YYYY-MM-DD string.');
		}
		const data = await getPersistedDailyPlan(db, actor.userId, dateParam);
		return json(data);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
