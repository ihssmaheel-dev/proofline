import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { DomainError } from '#lib/server/domain/errors';
import { getResumeVersion } from '#lib/server/domain/resumes';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'resumes:read');
		const snapshot = await getResumeVersion(db, actor.userId, event.params.id, event.params.vid);
		if (!snapshot) throw new DomainError('NOT_FOUND', 'Version not found.');
		return json({ snapshot });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
