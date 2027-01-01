import {
	apiErrorResponse,
	readJsonBody,
	requireApiAuth,
	runWithIdempotency
} from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { commitJobUpsertBatch } from '#lib/server/domain/jobs';
import { jobUpsertCommitSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'jobs:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = jobUpsertCommitSchema.parse(raw);

		return runWithIdempotency(
			event,
			actor.userId,
			'POST:/api/v1/jobs/upsert-batch/commit',
			parsed,
			async () => {
				const result = await commitJobUpsertBatch(
					db,
					{
						userId: actor.userId,
						actorType: actor.actorType,
						actorId: actor.actorId,
						requestId: event.locals.requestId
					},
					parsed
				);
				return { status: 200, body: result };
			}
		);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
