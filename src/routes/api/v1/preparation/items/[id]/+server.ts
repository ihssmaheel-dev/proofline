import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { DomainError } from '#lib/server/domain/errors';
import { getPreparationItemDetail } from '#lib/server/domain/preparation';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'prep:read');
		const detail = await getPreparationItemDetail(db, actor.userId, event.params.id);
		if (!detail) {
			throw new DomainError('NOT_FOUND', 'Preparation item not found.');
		}
		return json(detail);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
