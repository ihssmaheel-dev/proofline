import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { getTodayOverview } from '#lib/server/domain/overview';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'overview:read');
		const overview = await getTodayOverview(db, actor.userId);
		return json(overview);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
