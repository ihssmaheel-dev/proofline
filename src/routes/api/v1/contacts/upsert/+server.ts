import { json } from '@sveltejs/kit';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { upsertContact } from '#lib/server/domain/contacts';
import { contactUpsertSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'contacts:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = contactUpsertSchema.parse(raw);
		const result = await upsertContact(
			db,
			{
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				requestId: event.locals.requestId
			},
			parsed
		);
		return json(result);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
