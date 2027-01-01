import { json } from '@sveltejs/kit';
import { desc, eq } from 'drizzle-orm';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { syncRuns } from '#lib/server/db/schema';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'audit:read');
		const limit = Math.min(
			100,
			Math.max(1, Number(event.url.searchParams.get('limit') ?? '25') || 25)
		);
		const items = await db
			.select()
			.from(syncRuns)
			.where(eq(syncRuns.userId, actor.userId))
			.orderBy(desc(syncRuns.startedAt))
			.limit(limit);
		return json({ items });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
