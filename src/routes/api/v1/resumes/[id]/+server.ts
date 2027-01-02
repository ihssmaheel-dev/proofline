import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { DomainError } from '#lib/server/domain/errors';
import {
	deleteResume,
	getResume,
	updateResume,
	type ResumeActor
} from '#lib/server/domain/resumes';
import { ResumeContentSchema, ResumeStyleSchema } from '#lib/resume/schema';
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

const PatchResumeSchema = z.object({
	title: z.string().min(1).max(180).optional(),
	company: z.string().max(120).optional(),
	tags: z.string().max(240).optional(),
	content: ResumeContentSchema.optional(),
	style: ResumeStyleSchema.optional(),
	expectedVersion: z.number().int().min(1).optional()
});

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'resumes:read');
		const resume = await getResume(db, actor.userId, event.params.id);
		if (!resume) throw new DomainError('NOT_FOUND', 'Resume not found.');
		return json({ resume });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};

export const PATCH: RequestHandler = async (event) => {
	try {
		await requireApiAuth(event, 'resumes:write', { isWrite: true });
		const body = PatchResumeSchema.parse(await readJsonBody(event));
		const result = await updateResume(db, actorOf(event), event.params.id, body);
		return json({
			changed: result.changed,
			contentHash: result.contentHash,
			version: result.version,
			snapshot: result.snapshot
		});
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};

export const DELETE: RequestHandler = async (event) => {
	try {
		await requireApiAuth(event, 'resumes:write', { isWrite: true });
		const deletedSnapshot = await deleteResume(db, actorOf(event), event.params.id);
		return json({ ok: true, id: event.params.id, deletedSnapshot });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
