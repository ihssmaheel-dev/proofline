import { json } from '@sveltejs/kit';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { upsertCompany } from '#lib/server/domain/companies';
import { companyUpsertSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'contacts:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = companyUpsertSchema.parse(raw);
		const result = await upsertCompany(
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
