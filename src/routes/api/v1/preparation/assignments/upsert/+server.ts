import {
	apiErrorResponse,
	readJsonBody,
	requireApiAuth,
	runWithIdempotency
} from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { upsertPreparationAssignments } from '#lib/server/domain/preparation';
import { prepAssignmentUpsertSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'prep:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = prepAssignmentUpsertSchema.parse(raw);
		return await runWithIdempotency(
			event,
			actor.userId,
			'POST:/api/v1/preparation/assignments/upsert',
			parsed,
			async () => {
				const snapshot = await upsertPreparationAssignments(
					db,
					{
						userId: actor.userId,
						actorType: actor.actorType,
						actorId: actor.actorId,
						requestId: event.locals.requestId
					},
					parsed
				);
				return { status: 200, body: snapshot };
			}
		);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
