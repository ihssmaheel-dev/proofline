import crypto from 'node:crypto';
import { json } from '@sveltejs/kit';
import { db } from '#lib/server/db';
import { checkRateLimit } from '#lib/server/audit/rate-limit';
import { apiErrorResponse, readJsonBody, runWithIdempotency } from '#lib/server/api/http';
import { DomainError } from '#lib/server/domain/errors';
import {
	commitPreparationImport,
	getPracticeSummary,
	previewPreparationImport
} from '#lib/server/domain/preparation';
import { prepImportCommitSchema, prepImportPreviewSchema } from '#lib/validation';
import type { RequestHandler } from './$types';

function requireOwnerSession(
	locals: App.Locals
): NonNullable<App.Locals['actor']> & { requestId: string } {
	if (!locals.actor || locals.actor.actorType !== 'owner') {
		throw new DomainError('FORBIDDEN', 'Owner session required for preparation bank imports.');
	}
	return {
		...locals.actor,
		requestId: locals.requestId
	};
}

export const GET: RequestHandler = async ({ locals }) => {
	try {
		const actor = requireOwnerSession(locals);
		const summary = await getPracticeSummary(db, actor.userId, 'all');
		return json({ summary, requestId: locals.requestId });
	} catch (err) {
		return apiErrorResponse(err, locals.requestId);
	}
};

export const POST: RequestHandler = async (event) => {
	const { locals, request } = event;
	try {
		const actor = requireOwnerSession(locals);
		const rate = await checkRateLimit(db, `ui:prep_import:${actor.userId}`, 30, 60);
		if (!rate.allowed) {
			throw new DomainError('RATE_LIMITED', 'Rate limit exceeded. Retry shortly.');
		}
		const contentType = request.headers.get('content-type') ?? '';

		if (contentType.includes('multipart/form-data')) {
			const formData = await request.formData();
			const file = formData.get('file');
			if (!(file instanceof File) || file.size === 0) {
				throw new DomainError('VALIDATION', 'Please select a preparation bank .json file.');
			}
			if (file.size > 2 * 1024 * 1024) {
				throw new DomainError('VALIDATION', 'Preparation bank JSON exceeds 2 MiB limit.');
			}
			let parsedBank: unknown;
			try {
				parsedBank = JSON.parse(await file.text()) as unknown;
			} catch {
				throw new DomainError('VALIDATION', 'Invalid JSON syntax in uploaded bank file.');
			}

			const body = prepImportPreviewSchema.parse({
				sourceName: file.name,
				bank: parsedBank
			});
			const preview = await previewPreparationImport(db, actor, body);
			return json({ intent: 'preview', preview, requestId: locals.requestId });
		}

		const raw = (await readJsonBody(event)) as Record<string, unknown>;
		if (raw?.intent === 'commit') {
			const parsed = prepImportCommitSchema.parse(raw);
			return await runWithIdempotency(
				event,
				actor.userId,
				'ui:prep_import_commit',
				parsed,
				async () => {
					const result = await commitPreparationImport(db, actor, parsed);
					const summary = await getPracticeSummary(db, actor.userId, 'all');
					return {
						status: 200,
						body: { intent: 'commit', result, summary, requestId: locals.requestId }
					};
				}
			);
		}

		const parsed = prepImportPreviewSchema.parse({
			sourceName: typeof raw?.sourceName === 'string' ? raw.sourceName : 'prep-bank.json',
			bank: raw?.bank ?? raw
		});
		const preview = await previewPreparationImport(db, actor, {
			...parsed,
			sourceName: parsed.sourceName || `prep-bank-${crypto.randomUUID().slice(0, 8)}.json`
		});
		return json({ intent: 'preview', preview, requestId: locals.requestId });
	} catch (err) {
		return apiErrorResponse(err, locals.requestId);
	}
};
