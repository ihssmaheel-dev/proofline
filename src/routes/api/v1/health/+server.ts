import { json } from '@sveltejs/kit';
import { db } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	try {
		await db.$client.execute('SELECT 1');
		return json({
			status: 'ok',
			timestamp: new Date().toISOString(),
			requestId: locals.requestId
		});
	} catch {
		return json(
			{
				status: 'degraded',
				timestamp: new Date().toISOString(),
				requestId: locals.requestId
			},
			{ status: 503 }
		);
	}
};
