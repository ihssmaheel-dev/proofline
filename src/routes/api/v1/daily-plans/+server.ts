import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { ensureDeterministicDailyPlan } from '#lib/server/domain/tasks';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'tasks:read');
		const data = await ensureDeterministicDailyPlan(db, actor.userId);
		return json(data);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
