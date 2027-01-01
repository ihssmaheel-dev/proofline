import { json } from '@sveltejs/kit';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { DomainError } from '#lib/server/domain/errors';
import { recordPrepAttempt } from '#lib/server/domain/preparation';
import { prepAttemptCreateSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'prep:write', { isWrite: true });
		if (actor.actorType !== 'owner') {
			throw new DomainError(
				'FORBIDDEN',
				'Only the workspace owner can record and complete preparation practice attempts.'
			);
		}
		const raw = (await readJsonBody(event)) as Record<string, unknown>;
		const parsed = prepAttemptCreateSchema.parse({
			...raw,
			prepItemId: event.params.id
		});
		const attempt = await recordPrepAttempt(
			db,
			{
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				requestId: event.locals.requestId
			},
			parsed
		);
		return json(attempt, { status: 201 });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
