import { json } from '@sveltejs/kit';
import { apiErrorResponse, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { DomainError } from '#lib/server/domain/errors';
import { buildWorkspaceJsonBackup, exportEntityCsv } from '#lib/server/imports/exporter';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'overview:read');
		if (actor.actorType !== 'owner') {
			throw new DomainError(
				'FORBIDDEN',
				'Full workspace export requires an authenticated owner browser session.'
			);
		}
		const format = event.url.searchParams.get('format') ?? 'json';
		const entity = (event.url.searchParams.get('entity') ?? 'applications') as
			| 'applications'
			| 'jobs'
			| 'contacts'
			| 'companies';

		if (format === 'csv') {
			const safeEntity = ['applications', 'jobs', 'contacts', 'companies'].includes(entity)
				? entity
				: 'applications';
			const result = await exportEntityCsv(db, actor.userId, safeEntity);
			return new Response(result.csv, {
				status: 200,
				headers: {
					'content-type': 'text/csv; charset=utf-8',
					'content-disposition': `attachment; filename="${result.filename}"`
				}
			});
		}

		const backup = await buildWorkspaceJsonBackup(db, actor.userId);
		return json(backup, {
			headers: {
				'content-disposition': `attachment; filename="proofline-backup-${new Date().toISOString().slice(0, 10)}.json"`
			}
		});
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
