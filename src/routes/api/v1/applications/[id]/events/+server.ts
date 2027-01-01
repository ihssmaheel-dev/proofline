import { json } from '@sveltejs/kit';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { addApplicationEvent } from '#lib/server/domain/applications';
import { applicationEventCreateSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'applications:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = applicationEventCreateSchema.parse(raw);
		const created = await addApplicationEvent(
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
		return json(created, { status: 201 });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
