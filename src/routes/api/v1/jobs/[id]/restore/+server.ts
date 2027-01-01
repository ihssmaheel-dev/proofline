import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { restoreJob } from '#lib/server/domain/jobs';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'jobs:write', { isWrite: true });
		const updated = await restoreJob(
			db,
			{
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				requestId: event.locals.requestId
			},
			event.params.id
		);
		return json(updated);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
