import { json } from '@sveltejs/kit';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { DomainError } from '#lib/server/domain/errors';
import { getJobDetail, updateJob } from '#lib/server/domain/jobs';
import { jobPatchSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'jobs:read');
		const detail = await getJobDetail(db, actor.userId, event.params.id);
		if (!detail) throw new DomainError('NOT_FOUND', 'Opportunity not found.');
		return json(detail, {
			headers: { etag: `"v${detail.job.version}"` }
		});
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};

export const PATCH: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'jobs:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = jobPatchSchema.parse(raw);
		const updated = await updateJob(
			db,
			{
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				requestId: event.locals.requestId
			},
			event.params.id,
			parsed
		);
		return json(updated);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
