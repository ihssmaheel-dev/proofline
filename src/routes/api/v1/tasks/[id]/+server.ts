import { json } from '@sveltejs/kit';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { updateTask } from '#lib/server/domain/tasks';
import { taskPatchSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'tasks:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = taskPatchSchema.parse(raw);
		const updated = await updateTask(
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
		return json(updated);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
