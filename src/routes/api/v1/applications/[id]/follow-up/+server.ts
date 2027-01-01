import { json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { applications } from '#lib/server/db/schema';
import { DomainError } from '#lib/server/domain/errors';
import { createTask } from '#lib/server/domain/tasks';
import { taskCreateSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'tasks:write', { isWrite: true });
		const app = (
			await db
				.select({ id: applications.id, companyName: applications.companyNameSnapshot })
				.from(applications)
				.where(and(eq(applications.id, event.params.id), eq(applications.userId, actor.userId)))
				.limit(1)
		)[0];
		if (!app) throw new DomainError('NOT_FOUND', 'Application not found.');

		const raw = (await readJsonBody(event)) as Record<string, unknown>;
		const parsed = taskCreateSchema.parse({
			title: raw.title ?? `Follow up: ${app.companyName}`,
			kind: 'follow_up',
			linkedEntityType: 'application',
			linkedEntityId: app.id,
			dueDate: raw.dueDate,
			priority: raw.priority ?? 1,
			reason: raw.reason ?? 'Scheduled follow-up check-in',
			estimatedMinutes: raw.estimatedMinutes ?? 10
		});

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
		return json(created, { status: 201 });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
