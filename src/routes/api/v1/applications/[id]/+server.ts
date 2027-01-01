import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { getApplicationDetail } from '#lib/server/domain/applications';
import { DomainError } from '#lib/server/domain/errors';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'applications:read');
		const detail = await getApplicationDetail(db, actor.userId, event.params.id);
		if (!detail) throw new DomainError('NOT_FOUND', 'Application not found.');
		return json(detail, {
			headers: { etag: `"v${detail.application.version}"` }
		});
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
