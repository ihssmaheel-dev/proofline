import {
	apiErrorResponse,
	readJsonBody,
	requireApiAuth,
	runWithIdempotency
} from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { markJobAsApplied } from '#lib/server/domain/applications';
import { markAppliedSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'applications:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = markAppliedSchema.parse(raw);

		return runWithIdempotency(
			event,
			actor.userId,
			`POST:/api/v1/jobs/${event.params.id}/mark-applied`,
			parsed,
			async () => {
				const result = await markJobAsApplied(
					db,
					{
						userId: actor.userId,
						actorType: actor.actorType,
						actorId: actor.actorId,
						requestId: event.locals.requestId
					},
					event.params.id,
					{
						...parsed,
						idempotencyKey: event.request.headers.get('idempotency-key')?.trim() ?? undefined
					}
				);
				return { status: 200, body: result };
			}
		);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
