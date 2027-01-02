import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { DomainError } from '#lib/server/domain/errors';
import { getResume, snapshotOf } from '#lib/server/domain/resumes';
import { generateResumePdf, pdfContentDisposition } from '#lib/server/resume-pdf';
import { buildResumePdfFilename } from '#lib/resume/format';
import { ResumeSnapshotSchema, type ResumeSnapshot } from '#lib/resume/schema';
import type { RequestHandler } from './$types';

function pdfResponse(bytes: Uint8Array, snapshot: ResumeSnapshot): Response {
	return new Response(new Uint8Array(bytes), {
		headers: {
			'Content-Type': 'application/pdf',
			'Content-Disposition': pdfContentDisposition(
				buildResumePdfFilename({
					name: snapshot.content.name,
					role: snapshot.content.role,
					title: snapshot.title
				})
			),
			'Cache-Control': 'no-store'
		}
	});
}

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'resumes:read');
		const resume = await getResume(db, actor.userId, event.params.id);
		if (!resume) throw new DomainError('NOT_FOUND', 'Resume not found.');
		const snapshot = snapshotOf(resume);
		const bytes = await generateResumePdf(snapshot);
		return pdfResponse(bytes, snapshot);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};

export const POST: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'resumes:write', { isWrite: true });
		const resume = await getResume(db, actor.userId, event.params.id);
		if (!resume) throw new DomainError('NOT_FOUND', 'Resume not found.');

		let snapshot = snapshotOf(resume);
		const raw = (await readJsonBody(event).catch(() => null)) as { snapshot?: unknown } | null;
		if (raw?.snapshot) {
			snapshot = ResumeSnapshotSchema.parse(raw.snapshot);
		}
		const bytes = await generateResumePdf(snapshot);
		return pdfResponse(bytes, snapshot);
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
