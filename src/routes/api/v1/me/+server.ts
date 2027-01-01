import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'overview:read');
		return json({
			actorType: actor.actorType,
			actorId: actor.actorId,
			scopes: actor.scopes,
			requestId: event.locals.requestId
		});
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
