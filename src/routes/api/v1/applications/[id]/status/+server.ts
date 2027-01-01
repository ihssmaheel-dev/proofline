import { json } from '@sveltejs/kit';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { updateApplicationStatus } from '#lib/server/domain/applications';
import { applicationStatusUpdateSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'applications:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = applicationStatusUpdateSchema.parse(raw);
		const updated = await updateApplicationStatus(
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
