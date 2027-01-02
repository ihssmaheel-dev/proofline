import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { DomainError } from '#lib/server/domain/errors';
import {
	createResume,
	createResumeVersion,
	duplicateResume,
	listResumesMeta,
	type ResumeActor
} from '#lib/server/domain/resumes';
import { importResumesFromJson } from '#lib/resume/migrate';
import {
	createDefaultContent,
	createDefaultStyle,
	ResumeSnapshotSchema,
	type ResumeContent
} from '#lib/resume/schema';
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

const PostResumeBodySchema = z.discriminatedUnion('action', [
	z.object({
		action: z.literal('create'),
		title: z.string().max(180).optional(),
		company: z.string().max(120).optional(),
		tags: z.string().max(240).optional(),
		blank: z.boolean().optional()
	}),
	z.object({
		action: z.literal('duplicate'),
		sourceId: z.string().min(1).max(64),
		title: z.string().max(180).optional(),
		company: z.string().max(120).optional()
	}),
	z.object({
		action: z.literal('import'),
		jsonText: z.string().min(2).max(500_000)
	}),
	z.object({
		action: z.literal('restore-deleted'),
		snapshot: ResumeSnapshotSchema
	})
]);

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'resumes:read');
		const sp = event.url.searchParams;
		const sort = sp.get('sort') === 'alpha' ? 'alpha' : 'recent';
		const result = await listResumesMeta(db, actor.userId, {
			q: sp.get('q') ?? undefined,
			company: sp.get('company') ?? undefined,
			sort,
			page: Number(sp.get('page') ?? '1') || 1,
			limit: Number(sp.get('limit') ?? '24') || 24
		});
		return json(result);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'resumes:write', { isWrite: true });
		const body = PostResumeBodySchema.parse(await readJsonBody(event));
		const resumeActor = actorOf(event);

		if (body.action === 'create') {
			const content: ResumeContent = body.blank
				? {
						name: actor.name || '',
						role: '',
						contact: '',
						contactItems: [],
						summary: '',
						skills: '',
						experience: [],
						projects: [],
						education: [],
						customSections: [],
						sectionTitles: {}
					}
				: createDefaultContent();
			const created = await createResume(db, resumeActor, {
				title: body.title?.trim() || 'Untitled resume',
				company: body.company ?? '',
				tags: body.tags ?? '',
				content,
				style: createDefaultStyle()
			});
			return json({ resume: created }, { status: 201 });
		}

		if (body.action === 'duplicate') {
			const created = await duplicateResume(db, resumeActor, body.sourceId, {
				title: body.title,
				company: body.company
			});
			return json({ resume: created }, { status: 201 });
		}

		if (body.action === 'restore-deleted') {
			const created = await createResume(db, resumeActor, body.snapshot);
			return json({ resume: created }, { status: 201 });
		}

		// import
		let imported;
		try {
			imported = importResumesFromJson(body.jsonText);
		} catch {
			throw new DomainError(
				'VALIDATION',
				'Could not import that file. Check the JSON backup format and try again.'
			);
		}
		const createdList = [];
		for (const snap of imported) {
			const created = await createResume(db, resumeActor, snap);
			await createResumeVersion(db, resumeActor, created.id, 'import', 'Imported from JSON', snap);
			createdList.push(created);
		}
		return json({ resumes: createdList }, { status: 201 });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
