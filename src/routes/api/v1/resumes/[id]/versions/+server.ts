import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { DomainError } from '#lib/server/domain/errors';
import {
	createResumeVersion,
	listResumeVersionsMeta,
	restoreResumeVersion,
	resumeExists,
	type ResumeActor
} from '#lib/server/domain/resumes';
import { ResumeSnapshotSchema } from '#lib/resume/schema';
import type { RequestHandler } from './$types';

function actorOf(event: Parameters<RequestHandler>[0]): ResumeActor {
	const actor = event.locals.actor!;
	return {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		requestId: event.locals.requestId
	};
}

const PostVersionSchema = z.union([
	z.object({
		action: z.literal('restore'),
		versionId: z.string().min(1).max(64)
	}),
	z.object({
		action: z.literal('create').optional(),
		source: z.enum(['manual', 'restore', 'import']).default('manual'),
		label: z.string().min(1).max(120),
		snapshot: ResumeSnapshotSchema
	})
]);

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'resumes:read');
		if (!(await resumeExists(db, actor.userId, event.params.id))) {
			throw new DomainError('NOT_FOUND', 'Resume not found.');
		}
		const versions = await listResumeVersionsMeta(db, actor.userId, event.params.id);
		return json({ versions });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};

export const POST: RequestHandler = async (event) => {
	try {
		await requireApiAuth(event, 'resumes:write', { isWrite: true });
		const body = PostVersionSchema.parse(await readJsonBody(event));
		const resumeActor = actorOf(event);

		if ('action' in body && body.action === 'restore') {
			const result = await restoreResumeVersion(db, resumeActor, event.params.id, body.versionId);
			return json(result);
		}

		const created = await createResumeVersion(
			db,
			resumeActor,
			event.params.id,
			body.source,
			body.label,
			body.snapshot
		);
		return json({ version: created }, { status: 201 });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
