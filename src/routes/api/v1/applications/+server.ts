import { json } from '@sveltejs/kit';
import {
	apiErrorResponse,
	readJsonBody,
	requireApiAuth,
	runWithIdempotency
} from '#lib/server/api/http';
import { db } from '#lib/server/db';
import type { ApplicationStatus } from '#lib/server/db/schema';
import { createStandaloneApplication, listApplications } from '#lib/server/domain/applications';
import { DomainError } from '#lib/server/domain/errors';
import { listUpcomingCalendarEntries } from '#lib/server/domain/interviews';
import { applicationCreateSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'applications:read');
		const sp = event.url.searchParams;
		if (sp.get('view') === 'calendar') {
			const calendar = await listUpcomingCalendarEntries(db, actor.userId);
			return json(calendar);
		}

		const status = (sp.get('status') ?? 'all') as ApplicationStatus | 'all' | 'active';
		const result = await listApplications(db, actor.userId, {
			status,
			q: sp.get('q') ?? undefined,
			page: Number(sp.get('page') ?? '1') || 1,
			limit: Number(sp.get('limit') ?? '25') || 25
		});
		return json(result);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'applications:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = applicationCreateSchema.parse(raw);

		if (parsed.status !== 'saved' && parsed.actuallySubmitted !== true) {
			throw new DomainError(
				'VALIDATION',
				'Explicit confirmation actuallySubmitted=true is required to record a submitted application.'
			);
		}

		return runWithIdempotency(
			event,
			actor.userId,
			'POST:/api/v1/applications',
			parsed,
			async () => {
				const created = await createStandaloneApplication(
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
			}
		);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
