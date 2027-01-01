import {
	apiErrorResponse,
	readJsonBody,
	requireApiAuth,
	runWithIdempotency
} from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { upsertEmailEventsBatch } from '#lib/server/domain/insights';
import { emailEventUpsertBatchSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'email-events:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = emailEventUpsertBatchSchema.parse(raw);

		return runWithIdempotency(
			event,
			actor.userId,
			'POST:/api/v1/email-events/upsert-batch',
			parsed,
			async () => {
				const result = await upsertEmailEventsBatch(
					db,
					{
						userId: actor.userId,
						actorType: actor.actorType,
						actorId: actor.actorId,
						requestId: event.locals.requestId
					},
					parsed.events
				);
				return { status: 200, body: result };
			}
		);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
