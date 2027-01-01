import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { listContacts } from '#lib/server/domain/contacts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'contacts:read');
		const sp = event.url.searchParams;
		const items = await listContacts(db, actor.userId, {
			q: sp.get('q') ?? undefined,
			verifiedOnly: sp.get('verifiedOnly') === '1',
			limit: Number(sp.get('limit') ?? '100') || 100
		});
		return json({ items });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
