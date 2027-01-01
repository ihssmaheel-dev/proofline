import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { listAuditEntries } from '#lib/server/audit/audit';
import { db } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'audit:read');
		const sp = event.url.searchParams;
		const items = await listAuditEntries(db, actor.userId, {
			entityType: sp.get('entityType') ?? undefined,
			entityId: sp.get('entityId') ?? undefined,
			limit: Number(sp.get('limit') ?? '50') || 50
		});
		return json({ items });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
