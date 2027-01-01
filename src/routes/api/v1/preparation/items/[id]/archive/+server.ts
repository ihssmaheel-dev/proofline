import { json } from '@sveltejs/kit';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { setPrepItemArchived } from '#lib/server/domain/preparation';
import { prepItemArchiveSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'prep:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = prepItemArchiveSchema.parse(raw);
		const updated = await setPrepItemArchived(
			db,
			{
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				requestId: event.locals.requestId
			},
			event.params.id,
			parsed.archived,
			parsed.expectedVersion
		);
		return json(updated);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
