import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { listCompanies } from '#lib/server/domain/companies';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'contacts:read');
		const sp = event.url.searchParams;
		const items = await listCompanies(db, actor.userId, {
			q: sp.get('q') ?? undefined,
			status: sp.get('status') ?? undefined,
			limit: Number(sp.get('limit') ?? '100') || 100
		});
		return json({ items });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
