import { json } from '@sveltejs/kit';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { upsertDailyPlan } from '#lib/server/domain/tasks';
import { dailyPlanUpsertSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'tasks:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = dailyPlanUpsertSchema.parse(raw);
		const plan = await upsertDailyPlan(
			db,
			{
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				requestId: event.locals.requestId
			},
			parsed
		);
		return json(plan);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
