import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { globalSearchWorkspace } from '#lib/server/domain/overview';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'overview:read');
		const q = event.url.searchParams.get('q') ?? '';
		const results = await globalSearchWorkspace(db, actor.userId, q);
		return json(results);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
