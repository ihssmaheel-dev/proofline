import {
	apiErrorResponse,
	readJsonBody,
	requireApiAuth,
	runWithIdempotency
} from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { commitPreparationImport } from '#lib/server/domain/preparation';
import { prepImportCommitSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'prep:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = prepImportCommitSchema.parse(raw);
		return await runWithIdempotency(
			event,
			actor.userId,
			'POST:/api/v1/preparation/import/commit',
			parsed,
			async () => {
				const result = await commitPreparationImport(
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
