import { json } from '@sveltejs/kit';
import {
	apiErrorResponse,
	readJsonBody,
	requireApiAuth,
	runWithIdempotency
} from '#lib/server/api/http';
import { db } from '#lib/server/db';
import type { TaskStatus } from '#lib/server/db/schema';
import { createTask, listTasks } from '#lib/server/domain/tasks';
import { taskCreateSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'tasks:read');
		const sp = event.url.searchParams;
		const status = (sp.get('status') ?? 'all') as TaskStatus | 'all';
		const items = await listTasks(db, actor.userId, {
			status,
			dueBefore: sp.get('dueBefore') ?? undefined,
			limit: Number(sp.get('limit') ?? '50') || 50
		});
		return json({ items });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'tasks:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = taskCreateSchema.parse(raw);
		return await runWithIdempotency(event, actor.userId, 'api:tasks:create', parsed, async () => {
			const created = await createTask(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: event.locals.requestId
				},
				parsed
			);
			return { status: 201, body: created };
		});
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
