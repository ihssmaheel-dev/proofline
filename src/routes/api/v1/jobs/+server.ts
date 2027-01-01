import { json } from '@sveltejs/kit';
import {
	apiErrorResponse,
	readJsonBody,
	requireApiAuth,
	runWithIdempotency
} from '#lib/server/api/http';
import { db } from '#lib/server/db';
import type { OpportunityStage, VisaCategory } from '#lib/server/db/schema';
import { createJob, listJobs } from '#lib/server/domain/jobs';
import { jobCreateSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'jobs:read');
		const sp = event.url.searchParams;
		const stage = (sp.get('stage') ?? 'all') as OpportunityStage | 'all';
		const result = await listJobs(db, actor.userId, {
			stage,
			q: sp.get('q') ?? undefined,
			country: sp.get('country') ?? undefined,
			visa: (sp.get('visa') ?? 'all') as VisaCategory | 'all',
			sort: (sp.get('sort') ?? 'score_desc') as
				| 'score_desc'
				| 'checked_desc'
				| 'posted_desc'
				| 'company_asc',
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
		const actor = await requireApiAuth(event, 'jobs:write', { isWrite: true });
		const raw = await readJsonBody(event);
		const parsed = jobCreateSchema.parse(raw);

		return runWithIdempotency(event, actor.userId, 'POST:/api/v1/jobs', parsed, async () => {
			const created = await createJob(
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
