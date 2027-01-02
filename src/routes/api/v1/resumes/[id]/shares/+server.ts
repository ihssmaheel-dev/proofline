import { APP_BASE_URL } from '$app/env/private';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { apiErrorResponse, readJsonBody, requireApiAuth } from '#lib/server/api/http';
import { db } from '#lib/server/db';
import { hashPasscode } from '#lib/server/auth/crypto';
import { DomainError } from '#lib/server/domain/errors';
import {
	createShareLink,
	listShareLinks,
	resumeExists,
	setShareRevoked,
	type ResumeActor
} from '#lib/server/domain/resumes';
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

const CreateShareSchema = z.object({
	label: z.string().trim().min(1).max(80).default('Public link'),
	expiryDays: z.union([z.literal(0), z.literal(7), z.literal(30), z.literal(90)]).default(7),
	passcode: z.string().trim().max(64).optional()
});

const PatchShareSchema = z.object({
	shareId: z.string().min(1).max(64),
	revoked: z.boolean()
});

export const GET: RequestHandler = async (event) => {
	try {
		const actor = await requireApiAuth(event, 'resumes:read');
		if (!(await resumeExists(db, actor.userId, event.params.id))) {
			throw new DomainError('NOT_FOUND', 'Resume not found.');
		}
		const shares = await listShareLinks(db, actor.userId, event.params.id);
		return json({ shares });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};

export const POST: RequestHandler = async (event) => {
	try {
		await requireApiAuth(event, 'resumes:write', { isWrite: true });
		const body = CreateShareSchema.parse(await readJsonBody(event));

		const passcode = body.passcode?.trim() ?? '';
		if (passcode && passcode.length < 8) {
			throw new DomainError('VALIDATION', 'Passcode must be at least 8 characters.');
		}
		const expiresAt =
			body.expiryDays === 0
				? null
				: new Date(Date.now() + body.expiryDays * 86_400_000).toISOString();

		const { share, rawToken } = await createShareLink(db, actorOf(event), event.params.id, {
			label: body.label,
			expiresAt,
			passwordHash: passcode ? hashPasscode(passcode) : null
		});

		const baseUrl = (APP_BASE_URL ?? event.url.origin).replace(/\/$/, '');
		return json({ share, shareUrl: `${baseUrl}/s/${rawToken}` }, { status: 201 });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};

export const PATCH: RequestHandler = async (event) => {
	try {
		await requireApiAuth(event, 'resumes:write', { isWrite: true });
		const body = PatchShareSchema.parse(await readJsonBody(event));
		const share = await setShareRevoked(
			db,
			actorOf(event),
			event.params.id,
			body.shareId,
			body.revoked
		);
		return json({ share });
	} catch (err) {
		return apiErrorResponse(err, event.locals.requestId);
	}
};
