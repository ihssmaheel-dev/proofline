import { json } from '@sveltejs/kit';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { finishSyncRun } from '#lib/server/domain/insights';
import { syncRunFinishSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'sync-runs:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = syncRunFinishSchema.parse(raw);
		const run = await finishSyncRun(
			db,
			{
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				requestId: event.locals.requestId
			},
			event.params.id,
			parsed
		);
		return json(run);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
