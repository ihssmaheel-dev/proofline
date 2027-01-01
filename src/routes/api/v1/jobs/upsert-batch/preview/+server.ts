import {
	apiErrorResponse,
	readJsonBody,
	requireApiAuth,
	runWithIdempotency
} from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { previewJobUpsertBatch } from '#lib/server/domain/jobs';
import { jobUpsertPreviewSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'jobs:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = jobUpsertPreviewSchema.parse(raw);

		return runWithIdempotency(
			event,
			actor.userId,
			'POST:/api/v1/jobs/upsert-batch/preview',
			parsed,
			async () => {
				const preview = await previewJobUpsertBatch(db, actor.userId, parsed.items);
				return { status: 200, body: preview };
			}
		);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
