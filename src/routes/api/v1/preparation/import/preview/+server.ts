import { json } from '@sveltejs/kit';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { previewPreparationImport } from '#lib/server/domain/preparation';
import { prepImportPreviewSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'prep:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = prepImportPreviewSchema.parse(raw);
		const preview = await previewPreparationImport(
			db,
			{
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				requestId: event.locals.requestId
			},
			parsed
		);
		return json(preview);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
